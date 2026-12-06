import io
import json
import os
import time

import pytest

import app as appmod
import importers

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
VID = "dQw4w9WgXcQ"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(appmod, "DATA_DIR", str(tmp_path))
    monkeypatch.setattr(appmod, "TOKEN", "")
    monkeypatch.setattr(appmod, "BUILTIN", {})
    return appmod.app.test_client()


def add_track(video_id=VID, title="Song"):
    tracks = appmod.load_tracks()
    t = {"id": appmod.next_id(tracks), "name": f"{len(tracks):064x}.m4a", "title": title, "length": 10,
         "author": "Artist", "miniature": "http://x/img.jpg", "video_id": video_id}
    appmod.save_json("metadata.json", tracks + [t])
    return t


class FakeVideo:
    def __init__(self, video_id, title):
        self.video_id, self.title, self.length, self.author = video_id, title, 10, "Artist"
        self.thumbnail_url = "http://x/img.jpg"
        self.watch_url = appmod.watch_url(video_id)


def test_auth(client, monkeypatch):
    monkeypatch.setattr(appmod, "TOKEN", "secret")
    assert client.get("/health").status_code == 200
    assert client.get("/tracks").status_code == 401
    assert client.get("/tracks", headers={"X-Spotifree-Token": "bad"}).status_code == 401
    assert client.get("/tracks", headers={"X-Spotifree-Token": "secret"}).status_code == 200
    assert client.get("/tracks?token=secret").status_code == 401  # query token only for audio/icons
    assert client.get("/audio/" + "0" * 64 + ".m4a?token=secret").status_code == 404
    assert client.get("/icons/1-abc.png?token=bad").status_code == 401


def test_playlist_lifecycle(client):
    assert client.get("/playlist/list").json == [{"id": 0, "name": "Liked Songs", "tracks": [], "icon": None, "source": None}]
    assert client.post("/playlist/create", json={"name": "  "}).status_code == 400
    assert client.post("/playlist/create", json={"name": "x" * 101}).status_code == 400
    p = client.post("/playlist/create", json={"name": "Mix"}).json
    assert p == {"id": 1, "name": "Mix", "tracks": [], "icon": None, "source": None}
    assert client.post("/playlist/create", json={"name": "B"}).json["id"] == 2

    t = add_track()
    assert client.post("/playlist/update", json={"track": "x", "playlist_id": 1}).status_code == 400
    assert client.post("/playlist/update", json={"track": 99, "playlist_id": 1}).status_code == 404
    assert client.post("/playlist/update", json={"track": t["id"], "playlist_id": 9}).status_code == 404
    assert client.post("/playlist/update", json={"track": t["id"], "playlist_id": 1}).json == [t["id"]]
    assert client.post("/playlist/update", json={"track": t["id"], "playlist_id": 1}).status_code == 409
    assert client.get("/playlist/get/1").json["tracks"] == [
        {**t, "downloaded": False, "size": None, "last_played": None, "added": None}]
    assert client.get("/playlist/get/abc").status_code == 400

    assert client.delete("/playlist/delete", json={"track": t["id"], "playlist_id": 1}).json == []
    assert client.delete("/playlist/delete", json={"track": t["id"], "playlist_id": 1}).status_code == 404

    assert client.post("/playlist/rename", json={"playlist_id": 1, "name": "New"}).json["name"] == "New"
    assert client.delete("/playlist/1").json == {"ok": True}
    assert client.delete("/playlist/1").status_code == 404
    # max+1 even after deleting
    assert client.post("/playlist/create", json={"name": "C"}).json["id"] == 3


def test_liked_songs_protected(client):
    assert client.post("/playlist/rename", json={"playlist_id": 0, "name": "x"}).status_code == 400
    assert client.delete("/playlist/0").status_code == 400
    assert client.get("/playlist/get/0").json["name"] == "Liked Songs"


def test_icon_upload(client, tmp_path):
    client.post("/playlist/create", json={"name": "Mix"})
    bad = client.post("/playlist/1/icon", data={"file": (io.BytesIO(b"<svg></svg>"), "a.png")})
    assert bad.status_code == 400
    big = client.post("/playlist/1/icon", data={"file": (io.BytesIO(PNG + b"0" * appmod.MAX_ICON_BYTES), "a.png")})
    assert big.status_code == 400
    assert client.post("/playlist/1/icon", data={}).status_code == 400

    icon = client.post("/playlist/1/icon", data={"file": (io.BytesIO(PNG), "a.png")}).json["icon"]
    assert appmod.ICON_NAME_RE.match(icon) and icon.endswith(".png")
    assert client.get(f"/icons/{icon}").data == PNG
    icon2 = client.post("/playlist/1/icon", data={"file": (io.BytesIO(b"GIF89a" + b"\0" * 10), "a")}).json["icon"]
    assert icon2.endswith(".gif") and not (tmp_path / "icons" / icon).exists()
    assert client.delete("/playlist/1/icon").json["icon"] is None
    assert not (tmp_path / "icons" / icon2).exists()
    assert client.get("/icons/..%2Fplaylists.json").status_code in (400, 404)


def test_audio_name_validation(client, tmp_path):
    for name in ["..%2Fplaylists.json", "abc.m4a", "A" * 64 + ".m4a", "0" * 64 + ".mp3"]:
        assert client.get(f"/audio/{name}").status_code in (400, 404)
    (tmp_path / "videos").mkdir()
    (tmp_path / "videos" / ("a" * 64 + ".m4a")).write_bytes(b"0123456789")
    r = client.get("/audio/" + "a" * 64 + ".m4a", headers={"Range": "bytes=2-4"})
    assert r.status_code == 206 and r.data == b"234"


def test_export(client):
    client.post("/playlist/create", json={"name": "My: Mix"})
    t = add_track()
    old = add_track(video_id=None, title="Old")
    for tid in (t["id"], old["id"]):
        client.post("/playlist/update", json={"track": tid, "playlist_id": 1})

    r = client.get("/playlist/1/export?format=json")
    assert "attachment" in r.headers["Content-Disposition"]
    assert json.loads(r.data) == {"spotifree": 1, "name": "My: Mix", "tracks": [
        {"title": "Song", "author": "Artist", "length": 10, "video_id": VID},
        {"title": "Old", "author": "Artist", "length": 10, "video_id": None}]}

    m3u = client.get("/playlist/1/export?format=m3u").data.decode()
    assert m3u == f"#EXTM3U\n#EXTINF:10,Artist - Song\nhttps://www.youtube.com/watch?v={VID}\n"
    assert client.get("/playlist/1/export?format=xml").status_code == 400
    assert client.post("/playlist/1/export/youtube").status_code == 400  # not connected


def test_parse_file():
    name, items = importers.parse_file("x.json", json.dumps({"spotifree": 1, "name": "N", "tracks": [
        {"title": "A", "author": "B", "video_id": VID}, {"title": "C", "author": "D", "video_id": None}]}))
    assert name == "N" and items == [{"video_id": VID}, {"query": "D - C"}]
    name, items = importers.parse_file("road trip.m3u", "#EXTM3U\n#EXTINF:10,B - A\n"
                                       f"https://youtu.be/{VID}\n#EXTINF:5,Foo - Bar\nC:/music/bar.mp3\n")
    assert name == "road trip" and items == [{"video_id": VID}, {"query": "Foo - Bar"}]
    with pytest.raises(importers.ImportInputError):
        importers.parse_file("x.m3u", "nothing here")


def wait_job(client, job_id):
    for _ in range(100):
        job = client.get(f"/import/{job_id}").json
        if job["status"] != "running":
            return job
        time.sleep(0.02)
    raise AssertionError("job did not finish")


def test_import_file(client, monkeypatch):
    def fake_ensure(video_id):
        if video_id == "badbadbad00":
            raise importers.RemoteError("nope")
        return next((t for t in appmod.load_tracks() if t["video_id"] == video_id), None) or add_track(video_id)

    monkeypatch.setattr(appmod, "ensure_track", fake_ensure)
    monkeypatch.setattr(appmod, "search_first", lambda q: {"Foo - Bar": "aaaaaaaaaaa"}.get(q, "badbadbad00"))
    content = f"#EXTM3U\n#EXTINF:1,x\nhttps://www.youtube.com/watch?v={VID}\n#EXTINF:1,Foo - Bar\nlocal.mp3\n" \
              f"#EXTINF:1,Missing\nlocal2.mp3\nhttps://www.youtube.com/watch?v={VID}\n"
    job = wait_job(client, client.post("/import/file", json={"filename": "Trip.m3u", "content": content}).json["job_id"])
    assert job["status"] == "done" and job["total"] == 4 and job["done"] == 4 and job["failed"] == ["Missing"]
    p = client.get(f"/playlist/get/{job['playlist_id']}").json
    assert p["name"] == "Trip" and [t["video_id"] for t in p["tracks"]] == [VID, "aaaaaaaaaaa"]
    assert client.post("/import/file", json={"filename": "x.json", "content": "{bad"}).status_code == 400
    assert client.post("/import", json={"url": "https://example.com/x"}).status_code == 400


def test_search_does_not_mutate(client, monkeypatch):
    stored = add_track(title="Known")
    known = FakeVideo(VID, "Known")
    stored_name = appmod.hash_json(appmod.video_info(known)) + ".m4a"
    tracks = appmod.load_tracks()
    tracks[0]["name"] = stored_name
    appmod.save_json("metadata.json", tracks)
    client.post("/playlist/update", json={"track": stored["id"], "playlist_id": 0})
    before = (appmod.load_tracks(), appmod.load_playlists())

    class FakeSearch:
        def __init__(self, q):
            assert q == "never gonna"
            self.videos = [known, FakeVideo("bbbbbbbbbbb", "New")]

    monkeypatch.setattr(appmod, "Search", FakeSearch)
    res = client.get("/search?q=never%20gonna").json
    assert res[0]["id"] == stored["id"] and res[0]["liked"] is True
    assert res[1]["id"] == -2 and res[1]["video_id"] == "bbbbbbbbbbb" and res[1]["liked"] is False
    assert (appmod.load_tracks(), appmod.load_playlists()) == before
    assert client.get("/search?q=").status_code == 400


def test_fetch_video_returns_stored_track(client, monkeypatch, tmp_path):
    downloads = []

    class FakeYT:
        def __init__(self, url):
            v = FakeVideo(url[-11:], "T")
            self.title, self.length, self.author, self.thumbnail_url = v.title, v.length, v.author, v.thumbnail_url

    def fake_download(url, path, filename):
        downloads.append(filename)
        (tmp_path / "videos" / filename).write_bytes(b"x")

    monkeypatch.setattr(appmod, "YouTube", FakeYT)
    monkeypatch.setattr(appmod, "download_audio", fake_download)
    assert client.get("/fetch/video/bad").status_code == 400
    first = client.get(f"/fetch/video/{VID}").json
    second = client.get(f"/fetch/video/{VID}").json
    assert first == second and first["id"] == 1 and first["video_id"] == VID and len(downloads) == 1

    client.post("/playlist/create", json={"name": "P"})
    assert client.post(f"/fetch_dl/video/{VID}", json={"playlist_id": 1}).json["id"] == 1
    assert client.post(f"/fetch_dl/video/{VID}", json={"playlist_id": 1}).status_code == 409
    assert client.post(f"/fetch_dl/video/{VID}", json={"playlist_id": 7}).status_code == 404

    def boom(url):
        raise RuntimeError("blocked")
    monkeypatch.setattr(appmod, "YouTube", boom)
    r = client.get("/fetch/video/aaaaaaaaaaa")
    assert r.status_code == 502 and "blocked" in r.json["error"]


# --- Round 2 -----------------------------------------------------------------

def write_audio(folder, track, size):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / track["name"]).write_bytes(b"x" * size)


def set_meta(track_id, **fields):
    tracks = appmod.load_tracks()
    next(t for t in tracks if t["id"] == track_id).update(fields)
    appmod.save_json("metadata.json", tracks)


def test_builtin_config(client, monkeypatch, tmp_path):
    cfg = tmp_path / "cfg"
    cfg.mkdir()
    (cfg / "builtin_config.json").write_text(json.dumps(
        {"google_client_id": "gid", "google_client_secret": "TOPSECRET", "spotify_client_id": ""}))
    monkeypatch.setattr(appmod.sys, "_MEIPASS", str(cfg), raising=False)
    builtin = appmod.load_builtin_config()
    assert builtin["google_client_secret"] == "TOPSECRET"
    (cfg / "builtin_config.json").write_text("{bad")
    assert appmod.load_builtin_config() == {}

    assert client.get("/oauth/youtube/start").status_code == 400  # no creds at all
    monkeypatch.setattr(appmod, "BUILTIN", builtin)
    r = client.get("/settings")
    assert r.json["builtin"] == {"youtube": True, "spotify": False}
    assert r.json["google_client_id"] == "" and "TOPSECRET" not in r.data.decode() and "gid" not in r.data.decode()
    url = client.get("/oauth/youtube/start").json["url"]
    assert "client_id=gid" in url and "TOPSECRET" not in url
    assert client.get("/oauth/spotify/start").status_code == 400

    # user override wins
    r = client.post("/settings", json={"google_client_id": "mine", "google_client_secret": "mysecret"})
    assert "TOPSECRET" not in r.data.decode() and "mysecret" not in r.data.decode()
    assert "client_id=mine" in client.get("/oauth/youtube/start").json["url"]
    assert appmod.oauth_creds("youtube") == {"google_client_id": "mine", "google_client_secret": "mysecret"}


def test_played_and_ensure(client, monkeypatch, tmp_path):
    t = add_track()
    old = add_track(video_id=None, title="Old")
    got = client.get("/tracks").json[0]
    assert got["downloaded"] is False and got["size"] is None and got["last_played"] is None
    assert client.post("/tracks/99/played").status_code == 404
    assert client.post(f"/tracks/{t['id']}/played").json == {"ok": True}
    assert client.get("/tracks").json[0]["last_played"].endswith("Z")

    downloads = []

    def fake_download(url, path, filename):
        downloads.append((url[-11:], filename))
        with open(os.path.join(path, filename), "wb") as f:
            f.write(b"abc")

    monkeypatch.setattr(appmod, "download_audio", fake_download)
    monkeypatch.setattr(appmod, "search_first", lambda q: "ccccccccccc" if q == "Artist - Old" else "x")
    r = client.post(f"/tracks/{t['id']}/ensure").json
    assert r["downloaded"] is True and r["size"] == 3 and r["added"] and downloads == [(VID, t["name"])]
    client.post(f"/tracks/{t['id']}/ensure")
    assert len(downloads) == 1  # already there
    r = client.post(f"/tracks/{old['id']}/ensure").json
    assert r["video_id"] == "ccccccccccc" and r["downloaded"] and r["id"] == old["id"]

    def fail(url, path, filename):
        raise RuntimeError("blocked")
    monkeypatch.setattr(appmod, "download_audio", fail)
    third = add_track(video_id="ddddddddddd")
    assert client.post(f"/tracks/{third['id']}/ensure").status_code == 502
    assert client.post("/tracks/42/ensure").status_code == 404


def test_storage_free_keeps_membership(client, tmp_path):
    t = add_track()
    write_audio(tmp_path / "videos", t, 10)
    client.post("/playlist/update", json={"track": t["id"], "playlist_id": 0})
    s = client.get("/storage").json
    assert s["used"] == 10 and s["limit"] is None and s["total"] > 0 and s["tracks"][0]["playlists"] == [0]
    assert client.post("/storage/free", json={"track_ids": ["x"]}).status_code == 400
    assert client.post("/storage/free", json={"track_ids": [99]}).status_code == 404
    s = client.post("/storage/free", json={"track_ids": [t["id"]]}).json
    assert s["used"] == 0 and s["tracks"] == []
    assert client.get("/playlist/get/0").json["tracks"][0]["downloaded"] is False
    assert appmod.load_tracks()[0]["id"] == t["id"]


def test_storage_limit_cleanup(client, monkeypatch, tmp_path):
    mb = 1024 * 1024
    assert client.post("/storage/limit", json={"limit": 5}).status_code == 400
    assert client.post("/storage/limit", json={"limit": True}).status_code == 400
    liked, recent, lru1, lru2, newer = (add_track(video_id=c * 11, title=c) for c in "abcde")
    for t in (liked, recent, lru1, lru2, newer):
        write_audio(tmp_path / "videos", t, 40 * mb)
    set_meta(liked["id"], added="2020-01-01T00:00:00Z")
    set_meta(recent["id"], added="2020-01-01T00:00:00Z", last_played="2024-06-01T00:00:00Z")
    set_meta(lru1["id"], added="2021-01-01T00:00:00Z")
    set_meta(lru2["id"], added="2022-01-01T00:00:00Z", last_played="2023-01-01T00:00:00Z")
    set_meta(newer["id"], added="2024-01-01T00:00:00Z")
    client.post("/playlist/update", json={"track": liked["id"], "playlist_id": 0})

    s = client.post("/storage/limit", json={"limit": 120 * mb}).json  # 200MB used -> drop 2 LRU
    assert s["limit"] == 120 * mb and s["used"] == 120 * mb
    assert {t["id"] for t in s["tracks"]} == {liked["id"], recent["id"], newer["id"]}

    # a fresh download is protected even though it is the "oldest"
    fresh = add_track(video_id="fffffffffff", title="f")
    set_meta(fresh["id"], added="2000-01-01T00:00:00Z")
    write_audio(tmp_path / "videos", fresh, 40 * mb)
    appmod.cleanup_storage(fresh["name"])
    kept = {t["id"] for t in client.get("/storage").json["tracks"]}
    assert kept == {liked["id"], recent["id"], fresh["id"]}  # 'newer' was the only candidate left
    s = client.post("/storage/limit", json={"limit": None}).json
    assert s["limit"] is None


def test_storage_move(client, tmp_path):
    t = add_track()
    write_audio(tmp_path / "videos", t, 5)
    cur = str(tmp_path / "videos")
    for bad in ["relative/dir", "", 5, os.path.join(cur, "sub"), str(tmp_path)]:
        assert client.post("/storage/move", json={"path": bad}).status_code == 400, bad
    dest = tmp_path / "elsewhere" / "music"
    s = client.post("/storage/move", json={"path": str(dest)}).json
    assert os.path.normcase(s["audio_dir"]) == os.path.normcase(os.path.realpath(dest))
    assert s["used"] == 5 and (dest / t["name"]).exists() and not (tmp_path / "videos" / t["name"]).exists()
    assert client.get(f"/audio/{t['name']}").data == b"xxxxx"
    assert client.get("/tracks").json[0]["downloaded"] is True


def test_reorder(client):
    client.post("/playlist/create", json={"name": "P"})
    ids = [add_track(video_id=c * 11)["id"] for c in "abc"]
    for i in ids:
        client.post("/playlist/update", json={"track": i, "playlist_id": 1})
        client.post("/playlist/update", json={"track": i, "playlist_id": 0})
    assert client.post("/playlist/reorder", json={"playlist_id": 1, "tracks": [3, 1, 2]}).json == [3, 1, 2]
    assert [t["id"] for t in client.get("/playlist/get/1").json["tracks"]] == [3, 1, 2]
    assert client.post("/playlist/reorder", json={"playlist_id": 0, "tracks": [2, 3, 1]}).json == [2, 3, 1]
    for bad in ([1, 2], [1, 2, 2], [1, 2, 3, 4], [1, 2, 9], "x", [1, 2, "3"]):
        assert client.post("/playlist/reorder", json={"playlist_id": 1, "tracks": bad}).status_code == 400, bad
    assert client.post("/playlist/reorder", json={"playlist_id": 9, "tracks": []}).status_code == 404


def test_oauth_connect_keeps_account_name(client, monkeypatch):
    monkeypatch.setattr(appmod, "BUILTIN", {"google_client_id": "gid", "google_client_secret": "s", "spotify_client_id": ""})
    monkeypatch.setattr(appmod.oauth, "exchange_code", lambda *a: {"access_token": "AT", "refresh_token": "RT", "expires_at": 0})
    monkeypatch.setattr(appmod.oauth, "account_name", lambda svc, tok: "My Channel")
    monkeypatch.setattr(appmod.oauth, "refresh", lambda *a: {"access_token": "AT2", "refresh_token": "RT", "expires_at": time.time() + 3600})
    state = client.get("/oauth/youtube/start").json["url"].split("state=")[1].split("&")[0]
    assert client.get(f"/oauth/youtube/callback?state={state}&code=c").status_code == 200

    s = client.get("/settings")
    assert s.json["connected"]["youtube"] is True and s.json["accounts"]["youtube"] == "My Channel"
    assert "AT" not in s.data.decode() and "RT" not in s.data.decode()
    assert appmod.access_token("youtube") == "AT2"  # expired -> refreshed
    assert client.get("/settings").json["accounts"]["youtube"] == "My Channel"  # name survives refresh


# --- Round 3 -----------------------------------------------------------------

def fake_fetch(routes):
    """importers.fetch stand-in: first route whose key is a substring of the url wins; Exceptions are raised."""
    calls = []

    def fetch(url, **kw):
        calls.append(url)
        for key, res in routes.items():
            if key in url:
                if isinstance(res, Exception):
                    raise res
                return res
        raise AssertionError(f"unexpected url {url}")
    return fetch, calls


def connect(service, scope=None):
    tokens = appmod.load_json("oauth.json", {})
    tokens[service] = {"access_token": "AT", "refresh_token": "RT", "expires_at": time.time() + 3600,
                       "account": "me", "scope": scope}
    appmod.save_json("oauth.json", tokens)


def fake_downloads(monkeypatch):
    def ensure(video_id):
        if video_id == "badbadbad00":
            raise importers.RemoteError("nope")
        return next((t for t in appmod.load_tracks() if t["video_id"] == video_id), None) or add_track(video_id)
    monkeypatch.setattr(appmod, "ensure_track", ensure)
    monkeypatch.setattr(appmod, "search_first", lambda q: {"A - One": "aaaaaaaaaaa", "B - Two": "bbbbbbbbbbb",
                                                           "C - Three": "ccccccccccc"}.get(q, "badbadbad00"))


def sp_track(artist, name, track_id=None):
    return {"track": {"id": track_id, "name": name, "artists": [{"name": artist}]}}


def test_me_playlists_listing(client, monkeypatch):
    assert client.get("/me/spotify/playlists").status_code == 400
    assert client.get("/me/deezer/playlists").status_code == 404
    connect("spotify", scope="playlist-read-private playlist-read-collaborative user-library-read")
    fetch, calls = fake_fetch({
        "/me/tracks?limit=1": {"total": 42},
        "/me/playlists?limit=50": {"items": [{"id": "p1", "name": "One", "tracks": {"total": 3},
                                              "images": [{"url": "https://i.scdn.co/image/x"}]}],
                                   "next": "https://api.spotify.com/v1/me/playlists?offset=50"},
        "/me/playlists?offset=50": {"items": [None, {"id": "p2", "name": "Two", "items": {"total": 7}, "images": None}],
                                    "next": None},
    })
    monkeypatch.setattr(importers, "fetch", fetch)
    appmod.create_playlist_named("One", {"service": "spotify", "id": "p1"})
    r = client.get("/me/spotify/playlists").json
    assert r["needs_reconnect"] is False
    assert r["playlists"] == [
        {"id": "liked", "name": "Liked Songs", "count": 42, "cover": None, "kind": "liked", "imported_playlist_id": None},
        {"id": "p1", "name": "One", "count": 3, "cover": "https://i.scdn.co/image/x", "kind": "playlist",
         "imported_playlist_id": 1},
        {"id": "p2", "name": "Two", "count": 7, "cover": None, "kind": "playlist", "imported_playlist_id": None}]
    assert "AT" not in json.dumps(r)

    connect("spotify", scope="playlist-read-private")  # old connection: no library scope
    r = client.get("/me/spotify/playlists").json
    assert r["needs_reconnect"] is True and [p["id"] for p in r["playlists"]] == ["p1", "p2"]

    connect("youtube")
    fetch, _ = fake_fetch({
        "playlistId=LL": importers.RemoteError("nope", 404),
        "myRating=like": {"pageInfo": {"totalResults": 5}},
        "pageToken=&": None, "pageToken=T2": None,
    })
    pages = {"": {"items": [{"id": "PL1", "snippet": {"title": "Mine", "thumbnails": {"default": {"url": "https://i.ytimg.com/a"}}},
                             "contentDetails": {"itemCount": 2}}], "nextPageToken": "T2"},
             "T2": {"items": [{"id": "PL2", "snippet": {"title": "Second"}, "contentDetails": {"itemCount": 0}}]}}

    def yt_fetch(url, **kw):
        if "/playlists?" in url:
            return pages[url.split("pageToken=")[1]]
        return fetch(url, **kw)
    monkeypatch.setattr(importers, "fetch", yt_fetch)
    r = client.get("/me/youtube/playlists").json
    assert r["needs_reconnect"] is False
    assert [(p["id"], p["count"], p["kind"], p["cover"]) for p in r["playlists"]] == [
        ("LL", 5, "liked", None), ("PL1", 2, "playlist", "https://i.ytimg.com/a"), ("PL2", 0, "playlist", None)]


def test_batch_import_and_reimport(client, monkeypatch):
    fake_downloads(monkeypatch)
    assert client.post("/import/batch", json={"items": []}).status_code == 400
    assert client.post("/import/batch", json={"items": [{"service": "deezer", "id": "x"}]}).status_code == 400
    assert client.post("/import/batch", json={"items": [{"service": "spotify", "id": "../x"}]}).status_code == 400
    assert client.post("/import/batch", json={"items": [{"service": "spotify", "id": "p1"}]}).status_code == 400  # not connected
    connect("spotify", scope="user-library-read")
    connect("youtube")
    liked = [sp_track("A", "One"), sp_track("B", "Two", "sp2")]  # no id -> keyed by query
    routes = {
        "/v1/me/tracks?limit=50": {"items": liked, "next": None},
        "/v1/playlists/dw": importers.RemoteError("forbidden", 403),
        "/v1/playlists/p1": {"name": "Road", "items": {"items": [sp_track("X", "Unknown")], "next": None}},
        "playlistId=LL": {"items": [{"contentDetails": {"videoId": VID}}]},
    }
    monkeypatch.setattr(importers, "fetch", fake_fetch(routes)[0])
    items = [{"service": "spotify", "id": "liked"}, {"service": "spotify", "id": "dw", "name": "Discover Weekly"},
             {"service": "spotify", "id": "p1"}, {"service": "youtube", "id": "LL"}]
    job = wait_job(client, client.post("/import/batch", json={"items": items}).json["job_id"])
    assert job["status"] == "done" and job["playlist_total"] == 4 and job["playlist_index"] == 4
    assert job["errors"] == [{"name": "Discover Weekly", "error": importers.SPOTIFY_REFUSED}]
    assert job["songs_done_all"] == 4 and job["songs_failed_all"] == 1 and job["total"] == 1 and job["done"] == 1
    liked_id, road_id, ll_id = job["playlist_ids"]
    p = client.get(f"/playlist/get/{liked_id}").json
    assert p["name"] == "Spotify Liked Songs" and p["source"] == {"service": "spotify", "id": "liked"}
    assert [t["video_id"] for t in p["tracks"]] == ["aaaaaaaaaaa", "bbbbbbbbbbb"]
    assert client.get(f"/playlist/get/{ll_id}").json["source"] == {"service": "youtube", "id": "LL"}

    # re-import with nothing new: no YouTube search, no download (matches cached by Spotify track id)
    searches, ensured = [], []
    real_search, real_ensure = appmod.search_first, appmod.ensure_track
    monkeypatch.setattr(appmod, "search_first", lambda q: searches.append(q) or real_search(q))
    monkeypatch.setattr(appmod, "ensure_track", lambda v: ensured.append(v) or real_ensure(v))
    assert {k: v for k, v in appmod.load_json("matches.json", {}).items() if k != "spotify:X - Unknown"} == {
        "spotify:A - One": "aaaaaaaaaaa", "spotify:sp2": "bbbbbbbbbbb"}
    wait_job(client, client.post("/import/batch", json={"items": items[:1]}).json["job_id"])
    assert searches == [] and ensured == []

    # re-import: same playlist, only the new song is searched and appended
    liked.append(sp_track("C", "Three"))
    job = wait_job(client, client.post("/import/batch", json={"items": items[:1]}).json["job_id"])
    assert job["playlist_ids"] == [liked_id] and job["playlist_total"] == 1
    assert searches == ["C - Three"] and ensured == ["ccccccccccc"]
    assert [t["video_id"] for t in client.get(f"/playlist/get/{liked_id}").json["tracks"]] == [
        "aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc"]
    assert len(appmod.load_playlists()) == 4  # Liked Songs + 3 imported, no duplicates


def test_url_reimport_matches_batch_source(client, monkeypatch):
    fake_downloads(monkeypatch)
    connect("youtube")
    vids = [VID]
    monkeypatch.setattr(importers, "youtube_api", lambda pid, tok: ("Mine", [{"video_id": v} for v in vids]))
    url = "https://www.youtube.com/playlist?list=PL1"
    first = wait_job(client, client.post("/import", json={"url": url}).json["job_id"])
    assert first["playlist_total"] == 1 and first["playlist_ids"] == [first["playlist_id"]]
    vids.append("aaaaaaaaaaa")
    monkeypatch.setattr(importers, "fetch", lambda *a, **k: None)
    second = wait_job(client, client.post("/import/batch", json={"items": [{"service": "youtube", "id": "PL1"}]}).json["job_id"])
    assert second["playlist_id"] == first["playlist_id"]
    assert [t["video_id"] for t in client.get(f"/playlist/get/{first['playlist_id']}").json["tracks"]] == [VID, "aaaaaaaaaaa"]


def test_import_conflict_409(client, monkeypatch):
    import threading
    gate = threading.Event()
    connect("youtube")
    monkeypatch.setattr(appmod, "ensure_track", lambda v: gate.wait(5) and add_track(v))
    content = f"https://www.youtube.com/watch?v={VID}\n"
    job_id = client.post("/import/file", json={"filename": "a.m3u", "content": content}).json["job_id"]
    for r in (client.post("/import/file", json={"filename": "a.m3u", "content": content}),
              client.post("/import", json={"url": "https://www.youtube.com/playlist?list=PL1"}),
              client.post("/import/batch", json={"items": [{"service": "youtube", "id": "LL"}]})):
        assert r.status_code == 409 and r.json == {"error": "An import is already running"}
    gate.set()
    assert wait_job(client, job_id)["status"] == "done"
    second = client.post("/import/file", json={"filename": "a.m3u", "content": content})
    assert second.status_code == 200
    wait_job(client, second.json["job_id"])


def test_callback_stores_scope_and_refresh_keeps_it(client, monkeypatch):
    monkeypatch.setattr(appmod, "BUILTIN", {"spotify_client_id": "sid"})
    monkeypatch.setattr(importers, "fetch", fake_fetch({"accounts.spotify.com/api/token": {
        "access_token": "AT", "refresh_token": "RT", "expires_in": 0, "scope": "playlist-read-private user-library-read"}})[0])
    monkeypatch.setattr(appmod.oauth, "fetch", importers.fetch)
    monkeypatch.setattr(appmod.oauth, "account_name", lambda svc, tok: "Me")
    state = client.get("/oauth/spotify/start").json["url"].split("state=")[1].split("&")[0]
    assert client.get(f"/oauth/spotify/callback?state={state}&code=c").status_code == 200
    stored = appmod.load_json("oauth.json", {})["spotify"]
    assert stored["scope"] == "playlist-read-private user-library-read" and stored["account"] == "Me"

    monkeypatch.setattr(appmod.oauth, "refresh", lambda *a: {"access_token": "AT2", "refresh_token": "RT",
                                                             "expires_at": time.time() + 3600, "scope": None})
    assert appmod.access_token("spotify") == "AT2"
    stored = appmod.load_json("oauth.json", {})["spotify"]
    assert stored["scope"] == "playlist-read-private user-library-read" and stored["account"] == "Me"
    assert "AT" not in client.get("/settings").data.decode()


def test_settings_reports_spotify_reconnect(client):
    appmod.save_json("oauth.json", {"spotify": {"access_token": "a", "expires_at": 9e9, "scope": "playlist-read-private"},
                                    "youtube": {"access_token": "b", "expires_at": 9e9}})
    assert client.get("/settings").json["needs_reconnect"] == {"youtube": False, "spotify": True}
    appmod.save_json("oauth.json", {"spotify": {"access_token": "a", "expires_at": 9e9, "scope": "user-library-read"}})
    assert client.get("/settings").json["needs_reconnect"] == {"youtube": False, "spotify": False}
