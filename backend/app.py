import hashlib
import hmac
import html
import io
import json
import os
import re
import secrets
import shutil
import string
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone

from flask import Flask, jsonify, request, send_file, send_from_directory
from flask_cors import CORS
from pytubefix import Playlist, Search, YouTube
from werkzeug.exceptions import HTTPException

import importers
import oauth
from importers import ImportInputError, RemoteError

BASE_DIR = os.path.dirname(os.path.abspath(sys.executable if getattr(sys, "frozen", False) else __file__))
DATA_DIR = os.environ.get("SPOTIFREE_DATA_DIR") or os.path.join(BASE_DIR, "data")
TOKEN = os.environ.get("SPOTIFREE_TOKEN", "")
PORT = int(os.environ.get("SPOTIFREE_PORT", "4444"))

VIDEO_ID_RE = importers.VIDEO_ID_RE
AUDIO_NAME_RE = re.compile(r"^[0-9a-f]{64}\.m4a$")
ICON_NAME_RE = re.compile(r"^[0-9]+-[A-Za-z0-9]+\.(png|jpg|webp|gif)$")
MAX_ICON_BYTES = 5 * 1024 * 1024
SERVICES = ("youtube", "spotify")
MIN_STORAGE_LIMIT = 100 * 1024 * 1024


def load_builtin_config():
    """OAuth app credentials bundled at build time (never logged or returned by the API)."""
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    try:
        with open(os.path.join(base, "builtin_config.json"), encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    return {k: v.strip() for k, v in data.items() if isinstance(v, str)}


BUILTIN = load_builtin_config()

LOCK = threading.RLock()  # guards every read-modify-write of the JSON files
JOBS = {}  # import job id -> status dict
OAUTH_PENDING = {}  # state -> (service, pkce verifier, created_at)

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024  # icons are capped at 5MB; also bounds import bodies
CORS(app, origins=["null", "file://", "http://localhost:5173", "http://127.0.0.1:5173"],
     allow_headers=["X-Spotifree-Token", "Content-Type"], expose_headers=["Content-Disposition"])


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


@app.errorhandler(ApiError)
def _api_error(e):
    return jsonify({"error": str(e)}), e.status


@app.errorhandler(ImportInputError)
def _input_error(e):
    return jsonify({"error": str(e)}), 400


@app.errorhandler(RemoteError)
def _remote_error(e):
    return jsonify({"error": str(e)}), 502


@app.errorhandler(HTTPException)
def _http_error(e):
    return jsonify({"error": e.description}), e.code


# --- Storage -----------------------------------------------------------------

def data_path(*parts):
    return os.path.join(DATA_DIR, *parts)


def load_json(name, default):
    try:
        with open(data_path(name), encoding="utf-8") as f:
            data = json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        data = default
    if isinstance(default, list) and isinstance(data, dict):
        data = [data]
    if not isinstance(data, type(default)):
        data = default
    if name == "playlists.json":
        if not any(p.get("id") == 0 for p in data):
            data.insert(0, {"id": 0, "name": "Liked Songs", "tracks": []})
        for p in data:
            p.setdefault("icon", None)
            p.setdefault("source", None)  # round-1 imports stored no source: they stay null
    return data


def save_json(name, data):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = data_path(f"{name}.{secrets.token_hex(4)}.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=4)
    os.replace(tmp, data_path(name))


def load_playlists():
    return load_json("playlists.json", [])


def load_tracks():
    return load_json("metadata.json", [])


def find_playlist(playlists, playlist_id):
    for p in playlists:
        if p["id"] == playlist_id:
            return p
    raise ApiError(404, f"Playlist {playlist_id} not found")


def next_id(items):
    return max((i["id"] for i in items), default=0) + 1


def find_track(tracks, track_id):
    for t in tracks:
        if t["id"] == track_id:
            return t
    raise ApiError(404, f"Track {track_id} not found")


def now_iso(ts=None):
    dt = datetime.fromtimestamp(ts, timezone.utc) if ts is not None else datetime.now(timezone.utc)
    return dt.isoformat(timespec="seconds").replace("+00:00", "Z")


def audio_dir():
    return load_json("settings.json", {}).get("audio_dir") or data_path("videos")


def track_view(t, folder):
    """Track as returned by the API: stored fields + computed download state."""
    try:
        st = os.stat(os.path.join(folder, t["name"]))
    except OSError:
        st = None
    return {**t, "downloaded": st is not None, "size": st.st_size if st else None,
            "last_played": t.get("last_played"), "added": t.get("added") or (now_iso(st.st_mtime) if st else None)}


def track_views(tracks):
    folder = audio_dir()
    return [track_view(t, folder) for t in tracks]


# --- Input helpers -----------------------------------------------------------

def as_int(value, field):
    if isinstance(value, bool):
        raise ApiError(400, f"'{field}' must be an integer")
    try:
        return int(value)
    except (TypeError, ValueError):
        raise ApiError(400, f"'{field}' must be an integer") from None


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "Expected a JSON object body")
    return data


def playlist_name(value):
    name = value.strip() if isinstance(value, str) else ""
    if not 1 <= len(name) <= 100:
        raise ApiError(400, "Playlist name must be 1 to 100 characters")
    return name


def check_video_id(video_id):
    if not VIDEO_ID_RE.match(video_id):
        raise ApiError(400, "Invalid video id")


# --- YouTube -----------------------------------------------------------------

def hash_json(json_obj):
    return hashlib.sha256(json.dumps(json_obj, sort_keys=True).encode("utf-8")).hexdigest()


def generate_random_id(length=16):
    return "".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(length))


def watch_url(video_id):
    return f"https://www.youtube.com/watch?v={video_id}"


def video_info(video):
    # These 4 fields form the file hash: keep them unchanged or existing files stop matching.
    return {"title": video.title, "length": video.length, "author": video.author, "miniature": video.thumbnail_url}


def download_audio(video_url, output_path, filename):
    video = YouTube(video_url)
    stream = video.streams.filter(only_audio=True, file_extension="mp4").order_by("abr").desc().first()
    if stream is None:
        raise RemoteError("No audio stream available for this video")
    tmp = f"{filename}.{generate_random_id(8)}.part"
    stream.download(output_path=output_path, filename=tmp)
    os.replace(os.path.join(output_path, tmp), os.path.join(output_path, filename))


def download_to(video_id, folder, name):
    try:
        os.makedirs(folder, exist_ok=True)
        download_audio(watch_url(video_id), folder, name)
    except RemoteError:
        raise
    except Exception as e:
        raise RemoteError(f"Could not fetch video {video_id}: {e}") from e


def ensure_track(video_id):
    """Download the video's audio if needed and return its stored Track."""
    try:
        info = video_info(YouTube(watch_url(video_id)))
    except Exception as e:
        raise RemoteError(f"Could not fetch video {video_id}: {e}") from e
    name = hash_json(info) + ".m4a"
    folder = audio_dir()
    downloaded = not os.path.exists(os.path.join(folder, name))
    if downloaded:
        download_to(video_id, folder, name)

    with LOCK:
        tracks = load_tracks()
        track = next((t for t in tracks if t["name"] == name), None)
        if track is None:
            track = {"id": next_id(tracks), "name": name, **info, "added": now_iso()}
            tracks.append(track)
        if track.get("video_id") != video_id:
            track["video_id"] = video_id
            save_json("metadata.json", tracks)
    if downloaded:
        cleanup_storage(name)
    return track


def search_first(query):
    try:
        videos = Search(query).videos
    except Exception as e:
        raise RemoteError(f"YouTube search failed: {e}") from e
    if not videos:
        raise RemoteError(f"No YouTube result for '{query}'")
    return videos[0].video_id


# --- Auth --------------------------------------------------------------------

@app.before_request
def check_token():
    if not TOKEN or request.method == "OPTIONS" or request.endpoint in ("health", "oauth_callback"):
        return None
    given = request.headers.get("X-Spotifree-Token")
    if given is None and request.endpoint in ("audio", "icon_file"):
        given = request.args.get("token")
    if not hmac.compare_digest((given or "").encode(), TOKEN.encode()):
        return jsonify({"error": "Unauthorized"}), 401
    return None


@app.get("/health")
def health():
    return jsonify({"ok": True})


# --- Tracks ------------------------------------------------------------------

@app.get("/tracks")
def get_tracks():
    return jsonify(track_views(load_tracks()))


@app.post("/tracks/<int:track_id>/played")
def track_played(track_id):
    with LOCK:
        tracks = load_tracks()
        find_track(tracks, track_id)["last_played"] = now_iso()
        save_json("metadata.json", tracks)
    return jsonify({"ok": True})


@app.post("/tracks/<int:track_id>/ensure")
def track_ensure(track_id):
    """Re-download a track's audio if it was freed or lost; keeps its id, name and playlists."""
    track = find_track(load_tracks(), track_id)
    folder = audio_dir()
    if not os.path.exists(os.path.join(folder, track["name"])):
        video_id = track.get("video_id") or search_first(importers.query_of(track.get("author"), track["title"]))
        download_to(video_id, folder, track["name"])
        if not track.get("video_id"):
            with LOCK:
                tracks = load_tracks()
                find_track(tracks, track_id)["video_id"] = video_id
                save_json("metadata.json", tracks)
        cleanup_storage(track["name"])
    return jsonify(track_view(find_track(load_tracks(), track_id), folder))


@app.get("/search")
def search_video():
    q = request.args.get("q", "").strip()
    if not q:
        raise ApiError(400, "Missing search query 'q'")
    try:
        videos = Search(q).videos
        found = [(v, hash_json(video_info(v)) + ".m4a") for v in videos]
    except Exception as e:
        raise RemoteError(f"YouTube search failed: {e}") from e
    by_name = {t["name"]: t for t in track_views(load_tracks())}
    liked = set(find_playlist(load_playlists(), 0)["tracks"])
    res = []
    for index, (video, name) in enumerate(found, start=1):
        if name in by_name:
            track = by_name[name]
            res.append({**track, "liked": track["id"] in liked})
        else:
            res.append({"id": -index, "name": name, "url": video.watch_url, "video_id": video.video_id,
                        **video_info(video), "liked": False})
    return jsonify(res)


@app.get("/fetch/video/<video_id>")
def fetch_video(video_id):
    check_video_id(video_id)
    return jsonify(track_views([ensure_track(video_id)])[0])


@app.post("/fetch_dl/video/<video_id>")
def fetch_dl_video(video_id):
    check_video_id(video_id)
    playlist_id = as_int(body().get("playlist_id"), "playlist_id")
    find_playlist(load_playlists(), playlist_id)  # 404 before a pointless download
    track = ensure_track(video_id)
    with LOCK:
        playlists = load_playlists()
        p = find_playlist(playlists, playlist_id)
        if track["id"] in p["tracks"]:
            raise ApiError(409, "Track is already in this playlist")
        p["tracks"].append(track["id"])
        save_json("playlists.json", playlists)
    return jsonify(track_views([track])[0])


@app.get("/audio/<name>")
def audio(name):
    if not AUDIO_NAME_RE.match(name):
        raise ApiError(400, "Invalid audio name")
    return send_from_directory(audio_dir(), name, mimetype="audio/mp4", conditional=True)


# --- Playlists ---------------------------------------------------------------

@app.get("/playlist/list")
def get_playlists():
    return jsonify(load_playlists())


@app.get("/playlist/get/<playlist_id>")
def get_playlist(playlist_id):
    p = find_playlist(load_playlists(), as_int(playlist_id, "playlist_id"))
    by_id = {t["id"]: t for t in track_views(load_tracks())}
    return jsonify({**p, "tracks": [by_id[i] for i in p["tracks"] if i in by_id]})


def create_playlist_named(name, source=None):
    with LOCK:
        playlists = load_playlists()
        p = {"id": next_id(playlists), "name": name, "tracks": [], "icon": None, "source": source}
        playlists.append(p)
        save_json("playlists.json", playlists)
        return p


@app.post("/playlist/create")
def create_playlist():
    return jsonify(create_playlist_named(playlist_name(body().get("name"))))


def edit_playlist_tracks(add):
    data = body()
    track = as_int(data.get("track"), "track")
    playlist_id = as_int(data.get("playlist_id"), "playlist_id")
    with LOCK:
        playlists = load_playlists()
        p = find_playlist(playlists, playlist_id)
        if add:
            if track in p["tracks"]:
                raise ApiError(409, "Track is already in this playlist")
            if not any(t["id"] == track for t in load_tracks()):
                raise ApiError(404, f"Track {track} not found")
            p["tracks"].append(track)
        else:
            if track not in p["tracks"]:
                raise ApiError(404, "Track is not in this playlist")
            p["tracks"].remove(track)
        save_json("playlists.json", playlists)
        return jsonify(p["tracks"])


@app.post("/playlist/update")
def update_playlist():
    return edit_playlist_tracks(add=True)


@app.delete("/playlist/delete")
def delete_track_from_playlist():
    return edit_playlist_tracks(add=False)


def int_list(value, field):
    if not isinstance(value, list) or not all(isinstance(i, int) and not isinstance(i, bool) for i in value):
        raise ApiError(400, f"'{field}' must be a list of integers")
    return value


@app.post("/playlist/reorder")
def reorder_playlist():
    data = body()
    playlist_id = as_int(data.get("playlist_id"), "playlist_id")
    order = int_list(data.get("tracks"), "tracks")
    with LOCK:
        playlists = load_playlists()
        p = find_playlist(playlists, playlist_id)
        if sorted(order) != sorted(p["tracks"]):
            raise ApiError(400, "'tracks' must be a reordering of the playlist's current tracks")
        p["tracks"] = order
        save_json("playlists.json", playlists)
        return jsonify(order)


@app.post("/playlist/rename")
def rename_playlist():
    data = body()
    playlist_id = as_int(data.get("playlist_id"), "playlist_id")
    name = playlist_name(data.get("name"))
    if playlist_id == 0:
        raise ApiError(400, "Liked Songs cannot be renamed")
    with LOCK:
        playlists = load_playlists()
        p = find_playlist(playlists, playlist_id)
        p["name"] = name
        save_json("playlists.json", playlists)
        return jsonify(p)


def remove_icon_file(icon):
    if icon and ICON_NAME_RE.match(icon):
        try:
            os.remove(data_path("icons", icon))
        except FileNotFoundError:
            pass


@app.delete("/playlist/<int:playlist_id>")
def delete_playlist(playlist_id):
    if playlist_id == 0:
        raise ApiError(400, "Liked Songs cannot be deleted")
    with LOCK:
        playlists = load_playlists()
        p = find_playlist(playlists, playlist_id)
        playlists.remove(p)
        save_json("playlists.json", playlists)
    remove_icon_file(p["icon"])
    return jsonify({"ok": True})


def image_ext(head):
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    return None


def set_icon(playlist_id, icon):
    with LOCK:
        playlists = load_playlists()
        p = find_playlist(playlists, playlist_id)
        old, p["icon"] = p["icon"], icon
        save_json("playlists.json", playlists)
    remove_icon_file(old)
    return jsonify(p)


@app.post("/playlist/<int:playlist_id>/icon")
def upload_icon(playlist_id):
    find_playlist(load_playlists(), playlist_id)
    f = request.files.get("file")
    if f is None:
        raise ApiError(400, "Missing file field 'file'")
    content = f.read(MAX_ICON_BYTES + 1)
    if len(content) > MAX_ICON_BYTES:
        raise ApiError(400, "Image is larger than 5 MB")
    ext = image_ext(content[:12])
    if ext is None:
        raise ApiError(400, "Image must be PNG, JPEG, WebP or GIF")
    icon = f"{playlist_id}-{generate_random_id()}.{ext}"
    os.makedirs(data_path("icons"), exist_ok=True)
    with open(data_path("icons", icon), "wb") as out:
        out.write(content)
    return set_icon(playlist_id, icon)


@app.delete("/playlist/<int:playlist_id>/icon")
def delete_icon(playlist_id):
    return set_icon(playlist_id, None)


@app.get("/icons/<file>")
def icon_file(file):
    if not ICON_NAME_RE.match(file):
        raise ApiError(400, "Invalid icon name")
    return send_from_directory(data_path("icons"), file)


# --- Downloads storage -------------------------------------------------------

def storage_view():
    folder = audio_dir()
    try:
        os.makedirs(folder, exist_ok=True)
        total, _, free = shutil.disk_usage(folder)
    except OSError:  # e.g. unplugged drive: still show the page so the user can move the folder
        free = total = 0
    member = {}
    for p in load_playlists():
        for tid in p["tracks"]:
            member.setdefault(tid, []).append(p["id"])
    tracks = [{**v, "playlists": member.get(v["id"], [])}
              for v in (track_view(t, folder) for t in load_tracks()) if v["downloaded"]]
    return jsonify({"used": sum(t["size"] for t in tracks), "free": free, "total": total,
                    "limit": load_json("settings.json", {}).get("storage_limit"), "audio_dir": folder,
                    "tracks": tracks})


def cleanup_storage(just_downloaded=None):
    """Free least recently used audio until under the limit (Liked Songs, last played and new track kept)."""
    with LOCK:
        limit = load_json("settings.json", {}).get("storage_limit")
        if not limit:
            return
        folder = audio_dir()
        tracks = load_tracks()
        liked = set(find_playlist(load_playlists(), 0)["tracks"])
        played = [t for t in tracks if t.get("last_played")]
        last = max(played, key=lambda t: t["last_played"])["id"] if played else None
        views = [v for v in (track_view(t, folder) for t in tracks) if v["downloaded"]]
        used = sum(v["size"] for v in views)
        candidates = sorted((v for v in views if v["id"] not in liked and v["id"] != last
                             and v["name"] != just_downloaded), key=lambda v: v["last_played"] or v["added"] or "")
        for v in candidates:
            if used <= limit:
                break
            try:
                os.remove(os.path.join(folder, v["name"]))
            except OSError:  # e.g. file being played on Windows: try the next one
                continue
            used -= v["size"]


@app.get("/storage")
def get_storage():
    return storage_view()


@app.post("/storage/free")
def storage_free():
    ids = int_list(body().get("track_ids"), "track_ids")
    with LOCK:
        tracks = load_tracks()
        folder = audio_dir()
        for name in [find_track(tracks, i)["name"] for i in ids]:
            try:
                os.remove(os.path.join(folder, name))
            except FileNotFoundError:
                pass
            except OSError as e:
                raise ApiError(409, f"Could not delete a file (is it playing?): {e.strerror}") from e
    return storage_view()


@app.post("/storage/limit")
def storage_limit():
    limit = body().get("limit")
    if limit is not None:
        limit = as_int(limit, "limit")
        if limit < MIN_STORAGE_LIMIT:
            raise ApiError(400, "Storage limit must be at least 100 MB")
    with LOCK:
        s = load_json("settings.json", {})
        s["storage_limit"] = limit
        save_json("settings.json", s)
    cleanup_storage()
    return storage_view()


def is_within(path, parent):
    try:
        return os.path.commonpath([os.path.normcase(path), os.path.normcase(parent)]) == os.path.normcase(parent)
    except ValueError:  # different drives
        return False


@app.post("/storage/move")
def storage_move():
    path = body().get("path")
    if not isinstance(path, str) or not path.strip() or not os.path.isabs(path.strip()):
        raise ApiError(400, "'path' must be an absolute folder path")
    new = os.path.realpath(path.strip())
    with LOCK:
        old = os.path.realpath(audio_dir())
        if is_within(new, old) or is_within(old, new):
            raise ApiError(400, "The new folder must not be inside the current one, or contain it")
        try:
            os.makedirs(new, exist_ok=True)
            with tempfile.TemporaryFile(dir=new):
                pass
        except OSError as e:
            raise ApiError(400, f"Folder is not writable: {e.strerror}") from e
        names = [n for n in os.listdir(old) if AUDIO_NAME_RE.match(n)] if os.path.isdir(old) else []
        moved = []
        try:
            for n in names:
                if os.path.exists(os.path.join(new, n)):  # same name = same audio
                    os.remove(os.path.join(old, n))
                else:
                    shutil.move(os.path.join(old, n), os.path.join(new, n))  # copies across drives
                    moved.append(n)
        except OSError as e:
            for n in moved:  # put things back so the library stays consistent
                try:
                    shutil.move(os.path.join(new, n), os.path.join(old, n))
                except OSError:
                    pass
            raise ApiError(400, f"Could not move the audio files: {e.strerror or e}") from e
        s = load_json("settings.json", {})
        s["audio_dir"] = new
        save_json("settings.json", s)
    return storage_view()


# --- Export ------------------------------------------------------------------

def playlist_tracks(playlist_id):
    p = find_playlist(load_playlists(), playlist_id)
    by_id = {t["id"]: t for t in load_tracks()}
    return p, [by_id[i] for i in p["tracks"] if i in by_id]


@app.get("/playlist/<int:playlist_id>/export")
def export_playlist(playlist_id):
    fmt = request.args.get("format", "json")
    p, tracks = playlist_tracks(playlist_id)
    if fmt == "json":
        doc = {"spotifree": 1, "name": p["name"], "tracks": [
            {k: t.get(k) for k in ("title", "author", "length", "video_id")} for t in tracks]}
        content, mimetype = json.dumps(doc, ensure_ascii=False, indent=2), "application/json"
    elif fmt == "m3u":
        lines = ["#EXTM3U"]
        for t in tracks:
            if t.get("video_id"):  # old entries without video_id cannot be linked
                lines += [f"#EXTINF:{t['length']},{t['author']} - {t['title']}", watch_url(t["video_id"])]
        content, mimetype = "\n".join(lines) + "\n", "audio/x-mpegurl"
    else:
        raise ApiError(400, "format must be json or m3u")
    filename = (re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", p["name"]).strip() or "playlist") + "." + fmt
    return send_file(io.BytesIO(content.encode("utf-8")), mimetype=mimetype, as_attachment=True, download_name=filename)


@app.post("/playlist/<int:playlist_id>/export/youtube")
def export_youtube(playlist_id):
    token = access_token("youtube")
    if not token:
        raise ApiError(400, "Connect YouTube in settings first")
    p, tracks = playlist_tracks(playlist_id)
    auth = {"Authorization": f"Bearer {token}"}
    api = "https://www.googleapis.com/youtube/v3"
    created = importers.fetch(f"{api}/playlists?part=snippet,status", headers=auth, json_body={
        "snippet": {"title": p["name"], "description": "Exported from Spotifree"},
        "status": {"privacyStatus": "private"}})
    added = skipped = 0
    for t in tracks:
        if not t.get("video_id"):
            skipped += 1
            continue
        try:
            importers.fetch(f"{api}/playlistItems?part=snippet", headers=auth, json_body={"snippet": {
                "playlistId": created["id"], "resourceId": {"kind": "youtube#video", "videoId": t["video_id"]}}})
            added += 1
        except RemoteError:
            skipped += 1
    return jsonify({"url": f"https://www.youtube.com/playlist?list={created['id']}", "added": added, "skipped": skipped})


# --- Import ------------------------------------------------------------------

IMPORT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def import_into(job, name, items, source):
    """Append items to the playlist imported from `source` (created if new), skipping songs already in it."""
    job.update(current_name=name, total=len(items), done=0, failed=[])
    with LOCK:
        p = next((p for p in load_playlists() if source and p["source"] == source), None)
        if p is None:
            p = create_playlist_named(name[:100].strip() or "Imported playlist", source)
        by_id = {t["id"]: t for t in load_tracks()}
        have = {by_id[i].get("video_id") for i in p["tracks"] if i in by_id}
        matches = load_json("matches.json", {})  # "<service>:<source track id>" -> matched video_id
    playlist_id = job["playlist_id"] = p["id"]
    if playlist_id not in job["playlist_ids"]:
        job["playlist_ids"].append(playlist_id)
    for item in items:
        label = item.get("video_id") or item.get("query")
        try:
            video_id = item.get("video_id") or matches.get(item.get("key"))
            if not video_id:
                video_id = search_first(item["query"])
            if item.get("key") and matches.get(item["key"]) != video_id:
                matches[item["key"]] = video_id
                with LOCK:
                    saved = load_json("matches.json", {})
                    saved[item["key"]] = video_id
                    save_json("matches.json", saved)
            if video_id not in have:
                track = ensure_track(video_id)
                with LOCK:
                    playlists = load_playlists()
                    p = find_playlist(playlists, playlist_id)
                    if track["id"] not in p["tracks"]:
                        p["tracks"].append(track["id"])
                        save_json("playlists.json", playlists)
                have.add(video_id)
        except ApiError as e:
            if e.status == 404:  # playlist deleted while importing
                raise
            job["failed"].append(label)
            job["songs_failed_all"] += 1
        except RemoteError:
            job["failed"].append(label)
            job["songs_failed_all"] += 1
        job["done"] += 1
        job["songs_done_all"] += 1


def run_import(job, steps):
    """steps: [(label, resolve)] where resolve() -> (name, items, source). Single imports fail the job;
    batch imports record the error for that playlist and go on with the next."""
    for index, (label, resolve) in enumerate(steps, start=1):
        job.update(playlist_index=index, current_name=None, done=0, total=0, failed=[])
        try:
            import_into(job, *resolve())
        except Exception as e:
            if len(steps) == 1:
                job["status"], job["error"] = "error", str(e)
                return
            job["errors"].append({"name": job["current_name"] or label, "error": str(e)})
    job["status"] = "done"


def start_job(steps):
    with LOCK:
        if any(j["status"] == "running" for j in JOBS.values()):
            raise ApiError(409, "An import is already running")
        job_id = generate_random_id()
        JOBS[job_id] = {"status": "running", "done": 0, "total": 0, "failed": [], "playlist_id": None, "error": None,
                        "playlist_index": 1, "playlist_total": len(steps), "current_name": None, "playlist_ids": [],
                        "errors": [], "songs_done_all": 0, "songs_failed_all": 0}
    threading.Thread(target=run_import, args=(JOBS[job_id], steps), daemon=True).start()
    return jsonify({"job_id": job_id})


def source_of(service, pid):
    return {"service": service, "id": pid}


@app.post("/import")
def import_url():
    url = body().get("url")
    if not isinstance(url, str) or not url.strip().startswith(("https://", "http://")):
        raise ApiError(400, "'url' must be an http(s) link")
    url = url.strip()
    service = importers.detect_service(url)
    token = access_token(service) if service in SERVICES else None

    def resolve():
        if service == "youtube":
            pid = importers.youtube_playlist_id(url)
            res = importers.youtube_api(pid, token) if token else importers.youtube_public(url, Playlist)
        elif service == "spotify":
            pid = importers.spotify_playlist_id(url)
            res = importers.spotify_api(pid, token) if token else importers.spotify_public(url)
        else:
            pid = importers.deezer_playlist_id(url)
            res = importers.deezer_public(pid)
        return (*res, source_of(service, pid))

    return start_job([(url, resolve)])


@app.post("/import/file")
def import_file():
    data = body()
    if not isinstance(data.get("content"), str):
        raise ApiError(400, "'content' must be the file text")
    parsed = importers.parse_file(str(data.get("filename") or ""), data["content"])
    return start_job([(parsed[0], lambda: (*parsed, None))])


def batch_resolver(service, pid):
    def resolve():
        token = access_token(service)
        if not token:
            raise RemoteError(f"{service.capitalize()} is no longer connected")
        reader = importers.youtube_api if service == "youtube" else importers.spotify_api
        return (*reader(pid, token), source_of(service, pid))
    return resolve


@app.post("/import/batch")
def import_batch():
    items = body().get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= 50:
        raise ApiError(400, "'items' must be a list of 1 to 50 playlists")
    steps = []
    for item in items:
        if not isinstance(item, dict) or item.get("service") not in SERVICES \
                or not isinstance(item.get("id"), str) or not IMPORT_ID_RE.match(item["id"]):
            raise ApiError(400, "Each item needs a service (youtube or spotify) and a valid playlist id")
        if item["service"] not in load_json("oauth.json", {}):
            raise ApiError(400, f"Connect {item['service'].capitalize()} in settings first")
        name = item.get("name")  # optional display name, used in per-playlist errors
        label = name.strip()[:100] if isinstance(name, str) and name.strip() else item["id"]
        steps.append((label, batch_resolver(item["service"], item["id"])))
    return start_job(steps)


@app.get("/import/<job_id>")
def import_status(job_id):
    if job_id not in JOBS:
        raise ApiError(404, "Unknown import job")
    return jsonify(JOBS[job_id])


@app.get("/me/<service>/playlists")
def my_playlists(service):
    check_service(service)
    token = access_token(service)
    if not token:
        raise ApiError(400, f"Connect {service.capitalize()} in settings first")
    reconnect = needs_reconnect(service, load_json("oauth.json", {}))
    if service == "youtube":
        found = importers.youtube_my_playlists(token)
    else:
        found = importers.spotify_my_playlists(token, with_liked=not reconnect)
    imported = {(p["source"]["service"], p["source"]["id"]): p["id"] for p in load_playlists() if p["source"]}
    return jsonify({"playlists": [{**p, "imported_playlist_id": imported.get((service, p["id"]))} for p in found],
                    "needs_reconnect": reconnect})


# --- Settings & OAuth --------------------------------------------------------

SETTING_KEYS = ("google_client_id", "google_client_secret", "spotify_client_id")


def creds_from(source, service):
    p = oauth.PROVIDERS[service]
    return {k: source.get(k) or "" for k in (p["client_id"], p["client_secret"]) if k}


def oauth_creds(service):
    """The user's own app credentials when they set a client id for the service, else the built-in ones."""
    user = load_json("settings.json", {})
    return creds_from(user if user.get(oauth.PROVIDERS[service]["client_id"]) else BUILTIN, service)


def needs_reconnect(service, tokens):
    """Connected Spotify token granted before the Liked Songs scope (user-library-read) existed."""
    tok = tokens.get(service)
    return bool(tok) and service == "spotify" and "user-library-read" not in (tok.get("scope") or "").split()


def settings_view():
    s, tokens = load_json("settings.json", {}), load_json("oauth.json", {})
    return jsonify({
        "google_client_id": s.get("google_client_id", ""),
        "google_client_secret_set": bool(s.get("google_client_secret")),
        "spotify_client_id": s.get("spotify_client_id", ""),
        "connected": {svc: svc in tokens for svc in SERVICES},
        "accounts": {svc: tokens.get(svc, {}).get("account") for svc in SERVICES},
        "needs_reconnect": {svc: needs_reconnect(svc, tokens) for svc in SERVICES},
        "builtin": {svc: all(creds_from(BUILTIN, svc).values()) for svc in SERVICES},
    })


@app.get("/settings")
def get_settings():
    return settings_view()


@app.post("/settings")
def post_settings():
    data = body()
    with LOCK:
        s = load_json("settings.json", {})
        for key in SETTING_KEYS:
            if key in data:
                value = data[key]
                if not isinstance(value, str) or len(value) > 500:
                    raise ApiError(400, f"'{key}' must be a string of at most 500 characters")
                s[key] = value.strip()
        save_json("settings.json", s)
    return settings_view()


def access_token(service):
    """Current access token for a connected service (refreshed if expired), else None."""
    with LOCK:
        tokens = load_json("oauth.json", {})
        tok = tokens.get(service)
        if not tok:
            return None
        if tok["expires_at"] > time.time() + 60:
            return tok["access_token"]
        if not tok.get("refresh_token"):
            return None
        new = oauth.refresh(service, oauth_creds(service), tok["refresh_token"])
        # keep stored extras (account, scope); a refresh that returns a new scope wins
        tokens[service] = {**tok, **{k: v for k, v in new.items() if v is not None}}
        save_json("oauth.json", tokens)
        return tokens[service]["access_token"]


def check_service(service):
    if service not in SERVICES:
        raise ApiError(404, "Unknown service")


@app.get("/oauth/<service>/start")
def oauth_start(service):
    check_service(service)
    s = oauth_creds(service)
    if not all(s.values()):
        raise ApiError(400, f"No {service} app credentials: set them in settings first")
    now = time.time()
    for state in [k for k, v in OAUTH_PENDING.items() if now - v[2] > 600]:
        OAUTH_PENDING.pop(state, None)
    state = secrets.token_urlsafe(24)
    verifier, challenge = oauth.new_pkce()
    OAUTH_PENDING[state] = (service, verifier, now)
    return jsonify({"url": oauth.auth_url(service, s, PORT, state, challenge)})


def oauth_page(message, status=200):
    page = (f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>Spotifree</title></head>"
            f"<body style='font-family:sans-serif;text-align:center;margin-top:4em'><h2>{html.escape(message)}</h2>"
            f"</body></html>")
    return page, status, {"Content-Type": "text/html; charset=utf-8"}


@app.get("/oauth/<service>/callback")
def oauth_callback(service):
    pending = OAUTH_PENDING.pop(request.args.get("state", ""), None)
    if pending is None or pending[0] != service:
        return oauth_page("Invalid or expired login attempt. Please try again from Spotifree.", 400)
    if "code" not in request.args:
        return oauth_page(f"Login cancelled: {request.args.get('error', 'no code returned')}", 400)
    try:
        tok = oauth.exchange_code(service, oauth_creds(service), PORT, request.args["code"], pending[1])
    except RemoteError as e:
        return oauth_page(f"Login failed: {e}", 502)
    tok["account"] = oauth.account_name(service, tok["access_token"])
    with LOCK:
        tokens = load_json("oauth.json", {})
        tokens[service] = tok
        save_json("oauth.json", tokens)
    return oauth_page("Connected, you can close this tab.")


@app.post("/oauth/<service>/disconnect")
def oauth_disconnect(service):
    check_service(service)
    with LOCK:
        tokens = load_json("oauth.json", {})
        tokens.pop(service, None)
        save_json("oauth.json", tokens)
    return jsonify({"ok": True})


if __name__ == "__main__":
    print(f"Running server on 127.0.0.1:{PORT}, data dir {DATA_DIR}", flush=True)
    app.run(host="127.0.0.1", port=PORT, threaded=True)
