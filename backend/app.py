import hashlib
import hmac
import html
import io
import json
import os
import re
import secrets
import string
import sys
import threading
import time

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


def ensure_track(video_id):
    """Download the video's audio if needed and return its stored Track."""
    try:
        info = video_info(YouTube(watch_url(video_id)))
        name = hash_json(info) + ".m4a"
        videos_dir = data_path("videos")
        if not os.path.exists(os.path.join(videos_dir, name)):
            os.makedirs(videos_dir, exist_ok=True)
            download_audio(watch_url(video_id), videos_dir, name)
    except RemoteError:
        raise
    except Exception as e:
        raise RemoteError(f"Could not fetch video {video_id}: {e}") from e

    with LOCK:
        tracks = load_tracks()
        track = next((t for t in tracks if t["name"] == name), None)
        if track is None:
            track = {"id": next_id(tracks), "name": name, **info}
            tracks.append(track)
        elif track.get("video_id") == video_id:
            return track
        track["video_id"] = video_id
        save_json("metadata.json", tracks)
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
    return jsonify(load_tracks())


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
    by_name = {t["name"]: t for t in load_tracks()}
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
    return jsonify(ensure_track(video_id))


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
    return jsonify(track)


@app.get("/audio/<name>")
def audio(name):
    if not AUDIO_NAME_RE.match(name):
        raise ApiError(400, "Invalid audio name")
    return send_from_directory(data_path("videos"), name, mimetype="audio/mp4", conditional=True)


# --- Playlists ---------------------------------------------------------------

@app.get("/playlist/list")
def get_playlists():
    return jsonify(load_playlists())


@app.get("/playlist/get/<playlist_id>")
def get_playlist(playlist_id):
    p = find_playlist(load_playlists(), as_int(playlist_id, "playlist_id"))
    by_id = {t["id"]: t for t in load_tracks()}
    return jsonify({**p, "tracks": [by_id[i] for i in p["tracks"] if i in by_id]})


def create_playlist_named(name):
    with LOCK:
        playlists = load_playlists()
        p = {"id": next_id(playlists), "name": name, "tracks": [], "icon": None}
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

def run_import(job, resolve):
    try:
        name, items = resolve()
        job["total"] = len(items)
        playlist_id = create_playlist_named(name[:100].strip() or "Imported playlist")["id"]
        job["playlist_id"] = playlist_id
        for item in items:
            label = item.get("video_id") or item.get("query")
            try:
                track = ensure_track(item.get("video_id") or search_first(item["query"]))
                with LOCK:
                    playlists = load_playlists()
                    p = find_playlist(playlists, playlist_id)
                    if track["id"] not in p["tracks"]:
                        p["tracks"].append(track["id"])
                        save_json("playlists.json", playlists)
            except ApiError as e:
                if e.status == 404:  # playlist deleted while importing
                    raise
                job["failed"].append(label)
            except RemoteError:
                job["failed"].append(label)
            job["done"] += 1
        job["status"] = "done"
    except Exception as e:
        job["status"], job["error"] = "error", str(e)


def start_job(resolve):
    job_id = generate_random_id()
    JOBS[job_id] = {"status": "running", "done": 0, "total": 0, "failed": [], "playlist_id": None, "error": None}
    threading.Thread(target=run_import, args=(JOBS[job_id], resolve), daemon=True).start()
    return jsonify({"job_id": job_id})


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
            return importers.youtube_api(url, token) if token else importers.youtube_public(url, Playlist)
        if service == "spotify":
            return importers.spotify_api(url, token) if token else importers.spotify_public(url)
        return importers.deezer_public(url)

    return start_job(resolve)


@app.post("/import/file")
def import_file():
    data = body()
    if not isinstance(data.get("content"), str):
        raise ApiError(400, "'content' must be the file text")
    parsed = importers.parse_file(str(data.get("filename") or ""), data["content"])
    return start_job(lambda: parsed)


@app.get("/import/<job_id>")
def import_status(job_id):
    if job_id not in JOBS:
        raise ApiError(404, "Unknown import job")
    return jsonify(JOBS[job_id])


# --- Settings & OAuth --------------------------------------------------------

SETTING_KEYS = ("google_client_id", "google_client_secret", "spotify_client_id")


def settings_view():
    s, tokens = load_json("settings.json", {}), load_json("oauth.json", {})
    return jsonify({
        "google_client_id": s.get("google_client_id", ""),
        "google_client_secret_set": bool(s.get("google_client_secret")),
        "spotify_client_id": s.get("spotify_client_id", ""),
        "connected": {svc: svc in tokens for svc in SERVICES},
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
        tokens[service] = oauth.refresh(service, load_json("settings.json", {}), tok["refresh_token"])
        save_json("oauth.json", tokens)
        return tokens[service]["access_token"]


def check_service(service):
    if service not in SERVICES:
        raise ApiError(404, "Unknown service")


@app.get("/oauth/<service>/start")
def oauth_start(service):
    check_service(service)
    p, s = oauth.PROVIDERS[service], load_json("settings.json", {})
    if not s.get(p["client_id"]) or (p["client_secret"] and not s.get(p["client_secret"])):
        raise ApiError(400, f"Set the {service} client credentials in settings first")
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
        tok = oauth.exchange_code(service, load_json("settings.json", {}), PORT, request.args["code"], pending[1])
    except RemoteError as e:
        return oauth_page(f"Login failed: {e}", 502)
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
