"""Read playlists from YouTube / Spotify / Deezer links and from exported files.

Every resolver returns (name, items) where each item is {"video_id": str} or
{"query": "<artist> - <title>", "key": "<service>:<source track id or query>"} (to be matched with a
YouTube search; `key` caches the match in matches.json).
"""
import json
import re
import urllib.error
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
URL_VIDEO_ID_RE = re.compile(r"(?:[?&]v=|youtu\.be/|/shorts/|/embed/)([A-Za-z0-9_-]{11})")


class RemoteError(Exception):
    """A remote service failed (mapped to HTTP 502). `code` = remote HTTP status, if any."""

    def __init__(self, message, code=None):
        super().__init__(message)
        self.code = code


class ImportInputError(Exception):
    """The link or file is not something we can import (mapped to HTTP 400)."""


def fetch(url, *, form=None, json_body=None, headers=None, method=None, raw=False):
    hdrs = {"User-Agent": UA, **(headers or {})}
    data = None
    if form is not None:
        data = urllib.parse.urlencode(form).encode()
        hdrs["Content-Type"] = "application/x-www-form-urlencoded"
    elif json_body is not None:
        data = json.dumps(json_body).encode()
        hdrs["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    host = urllib.parse.urlsplit(url).hostname
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            body = r.read()
            final_url = r.geturl()
    except urllib.error.HTTPError as e:
        raise RemoteError(f"{host} returned HTTP {e.code}: {e.read()[:200].decode(errors='replace')}", e.code) from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise RemoteError(f"Could not reach {host}: {e}") from e
    if raw:
        return body.decode("utf-8", errors="replace"), final_url
    try:
        return json.loads(body) if body else {}
    except ValueError as e:
        raise RemoteError(f"{host} returned invalid JSON") from e


def detect_service(url):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    if host == "youtu.be" or host == "youtube.com" or host.endswith(".youtube.com"):
        return "youtube"
    if host == "open.spotify.com":
        return "spotify"
    if host in ("deezer.page.link", "link.deezer.com") or host == "deezer.com" or host.endswith(".deezer.com"):
        return "deezer"
    raise ImportInputError("Unsupported link: use a YouTube, Spotify or Deezer playlist URL")


def query_of(artist, title):
    return f"{artist} - {title}" if artist else title


# --- YouTube ---------------------------------------------------------------

def youtube_playlist_id(url):
    ids = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).get("list")
    if not ids or not re.fullmatch(r"[A-Za-z0-9_-]+", ids[0]):
        raise ImportInputError("YouTube link has no playlist (list=) parameter")
    return ids[0]


def youtube_public(url, playlist_cls):
    pid = youtube_playlist_id(url)
    try:
        pl = playlist_cls(f"https://www.youtube.com/playlist?list={pid}")
        name = pl.title
        ids = [m.group(1) for m in map(URL_VIDEO_ID_RE.search, pl.video_urls) if m]
    except Exception as e:
        raise RemoteError(f"Could not read YouTube playlist: {e}") from e
    return name, [{"video_id": v} for v in ids]


YT_API = "https://www.googleapis.com/youtube/v3"


def _yt_pages(url, auth):
    """All `items` of a paginated YouTube Data API list."""
    page = ""
    while True:
        res = fetch(f"{url}&pageToken={page}", headers=auth)
        yield from res.get("items", [])
        page = res.get("nextPageToken")
        if not page:
            return


def youtube_api(pid, token):
    """Read a playlist by id with the user's token; "LL" = the user's liked videos."""
    auth = {"Authorization": f"Bearer {token}"}
    items_url = f"{YT_API}/playlistItems?part=contentDetails&maxResults=50&playlistId={pid}"
    if pid == "LL":
        try:
            ids = [i["contentDetails"]["videoId"] for i in _yt_pages(items_url, auth)]
        except RemoteError:  # LL is not readable for every account: the rating list is
            ids = [i["id"] for i in _yt_pages(f"{YT_API}/videos?part=id&myRating=like&maxResults=50", auth)]
        return "YouTube Liked videos", [{"video_id": v} for v in ids]
    meta = fetch(f"{YT_API}/playlists?part=snippet&id={pid}", headers=auth)
    if not meta.get("items"):
        raise RemoteError("YouTube playlist not found")
    name = meta["items"][0]["snippet"]["title"]
    return name, [{"video_id": i["contentDetails"]["videoId"]} for i in _yt_pages(items_url, auth)]


def youtube_my_playlists(token):
    """The user's liked list then all their playlists, as listing entries."""
    auth = {"Authorization": f"Bearer {token}"}
    liked_count = None
    for url in (f"{YT_API}/playlistItems?part=id&maxResults=1&playlistId=LL",
                f"{YT_API}/videos?part=id&myRating=like&maxResults=1"):
        try:
            liked_count = fetch(url, headers=auth).get("pageInfo", {}).get("totalResults")
            break
        except RemoteError:
            pass
    out = [{"id": "LL", "name": "Liked videos", "count": liked_count, "cover": None, "kind": "liked"}]
    for p in _yt_pages(f"{YT_API}/playlists?part=snippet,contentDetails&mine=true&maxResults=50", auth):
        thumbs = p["snippet"].get("thumbnails") or {}
        out.append({"id": p["id"], "name": p["snippet"].get("title") or "", "kind": "playlist",
                    "count": (p.get("contentDetails") or {}).get("itemCount"),
                    "cover": (thumbs.get("medium") or thumbs.get("default") or {}).get("url")})
    return out


# --- Spotify ---------------------------------------------------------------

def spotify_playlist_id(url):
    m = re.search(r"/playlist/([A-Za-z0-9]+)", urllib.parse.urlsplit(url).path)
    if not m:
        raise ImportInputError("Spotify link is not a playlist")
    return m.group(1)


def _find_track_list(node):
    """Return (owner_dict, list) for the first list of dicts having title+subtitle keys."""
    if isinstance(node, dict):
        for v in node.values():
            if isinstance(v, list) and v and all(isinstance(t, dict) and "title" in t and "subtitle" in t for t in v):
                return node, v
            found = _find_track_list(v)
            if found:
                return found
    elif isinstance(node, list):
        for v in node:
            found = _find_track_list(v)
            if found:
                return found
    return None


def spotify_public(url):
    pid = spotify_playlist_id(url)
    # shortcut: scrapes the embed page's __NEXT_DATA__ (undocumented, may break any time and is capped
    # at ~100 tracks); connect Spotify in settings to use the official API instead.
    html, _ = fetch(f"https://open.spotify.com/embed/playlist/{pid}", raw=True)
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if not m:
        raise RemoteError("Could not read the Spotify embed page")
    found = _find_track_list(json.loads(m.group(1)))
    if not found:
        raise RemoteError("No tracks found on the Spotify embed page")
    owner, tracks = found
    name = owner.get("name") or owner.get("title") or f"Spotify {pid}"
    items = []
    for t in tracks:
        q = query_of(t.get("subtitle"), t["title"])
        uri = str(t.get("uri") or "")  # embed may carry spotify:track:<id>; else key on the query
        items.append({"query": q, "key": "spotify:" + (uri.split(":")[-1] if uri.startswith("spotify:track:") else q)})
    return name, items


SP_API = "https://api.spotify.com/v1"
SPOTIFY_REFUSED = "Spotify doesn't let apps read this playlist (Spotify-made playlists like Discover Weekly)"


def _sp_pages(url, auth):
    """All `items` of a paginated Spotify list (follows `next`)."""
    while url:
        res = fetch(url, headers=auth)
        yield from (i for i in res.get("items", []) if i)
        url = res.get("next")


def _spotify_queries(entries):
    items = []
    for entry in entries:
        t = entry.get("track") or entry.get("item")
        if t and t.get("name"):
            artist = ", ".join(a["name"] for a in t.get("artists", []))
            q = query_of(artist, t["name"])
            items.append({"query": q, "key": f"spotify:{t.get('id') or q}"})
    return items


def spotify_api(pid, token):
    """Read a playlist by id with the user's token; "liked" = the user's Liked Songs."""
    auth = {"Authorization": f"Bearer {token}"}
    if pid == "liked":
        return "Spotify Liked Songs", _spotify_queries(_sp_pages(f"{SP_API}/me/tracks?limit=50", auth))
    try:
        data = fetch(f"{SP_API}/playlists/{pid}", headers=auth)
        # Spotify renamed tracks->items (and item.track->item.item) in 2025; accept both shapes.
        page = data.get("tracks") or data.get("items")
        if page is None:  # items are withheld for playlists the app may not read
            raise RemoteError(SPOTIFY_REFUSED)
        entries = list(page.get("items", []))
        if page.get("next"):
            entries += _sp_pages(page["next"], auth)
    except RemoteError as e:
        if e.code in (403, 404):
            raise RemoteError(SPOTIFY_REFUSED, e.code) from e
        raise
    return data.get("name") or f"Spotify {pid}", _spotify_queries(entries)


def spotify_my_playlists(token, with_liked):
    """Liked Songs (if the scope allows) then all the user's playlists, as listing entries."""
    auth = {"Authorization": f"Bearer {token}"}
    out = []
    if with_liked:
        total = fetch(f"{SP_API}/me/tracks?limit=1", headers=auth).get("total")
        out.append({"id": "liked", "name": "Liked Songs", "count": total, "cover": None, "kind": "liked"})
    for p in _sp_pages(f"{SP_API}/me/playlists?limit=50", auth):
        images = p.get("images") or []
        out.append({"id": p["id"], "name": p.get("name") or "", "kind": "playlist",
                    "count": (p.get("tracks") or p.get("items") or {}).get("total"),
                    "cover": images[0].get("url") if images else None})
    return out


# --- Deezer ----------------------------------------------------------------

def deezer_playlist_id(url):
    if urllib.parse.urlsplit(url).hostname in ("deezer.page.link", "link.deezer.com"):
        _, url = fetch(url, raw=True)  # short link: follow redirects to the real playlist URL
    m = re.search(r"/playlist/(\d+)", urllib.parse.urlsplit(url).path)
    if not m:
        raise ImportInputError("Deezer link is not a playlist")
    return m.group(1)


def deezer_public(pid):
    data = fetch(f"https://api.deezer.com/playlist/{pid}")
    if "error" in data:
        raise RemoteError(f"Deezer: {data['error'].get('message', 'playlist not found')}")
    page, items = data.get("tracks", {}), []
    while True:
        for t in page.get("data", []):
            q = query_of(t.get("artist", {}).get("name"), t["title"])
            items.append({"query": q, "key": f"deezer:{t.get('id') or q}"})
        if not page.get("next"):
            return data.get("title") or f"Deezer {pid}", items
        page = fetch(page["next"])


# --- Files -----------------------------------------------------------------

def parse_file(filename, content):
    """Parse a Spotifree JSON export or an M3U playlist."""
    stem = re.sub(r"\.[^.]*$", "", filename or "") or "Imported playlist"
    text = content.lstrip("﻿").strip()
    if text.startswith("{"):
        try:
            data = json.loads(text)
        except ValueError as e:
            raise ImportInputError("Invalid JSON file") from e
        if not isinstance(data, dict) or not isinstance(data.get("tracks"), list):
            raise ImportInputError("Not a Spotifree export (missing tracks)")
        items = []
        for t in data["tracks"]:
            if not isinstance(t, dict):
                continue
            vid = t.get("video_id")
            if isinstance(vid, str) and VIDEO_ID_RE.match(vid):
                items.append({"video_id": vid})
            elif t.get("title"):
                items.append({"query": query_of(t.get("author"), str(t["title"]))})
        return str(data.get("name") or stem), items

    items, label = [], None
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("#EXTINF:"):
            label = line.split(",", 1)[1].strip() if "," in line else None
        elif line and not line.startswith("#"):
            m = URL_VIDEO_ID_RE.search(line)
            if m:
                items.append({"video_id": m.group(1)})
            elif label:
                items.append({"query": label})
            label = None
    if not items:
        raise ImportInputError("No tracks found in file (expected a Spotifree .json or .m3u)")
    return stem, items
