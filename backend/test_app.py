import io
import json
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
    assert client.get("/playlist/list").json == [{"id": 0, "name": "Liked Songs", "tracks": [], "icon": None}]
    assert client.post("/playlist/create", json={"name": "  "}).status_code == 400
    assert client.post("/playlist/create", json={"name": "x" * 101}).status_code == 400
    p = client.post("/playlist/create", json={"name": "Mix"}).json
    assert p == {"id": 1, "name": "Mix", "tracks": [], "icon": None}
    assert client.post("/playlist/create", json={"name": "B"}).json["id"] == 2

    t = add_track()
    assert client.post("/playlist/update", json={"track": "x", "playlist_id": 1}).status_code == 400
    assert client.post("/playlist/update", json={"track": 99, "playlist_id": 1}).status_code == 404
    assert client.post("/playlist/update", json={"track": t["id"], "playlist_id": 9}).status_code == 404
    assert client.post("/playlist/update", json={"track": t["id"], "playlist_id": 1}).json == [t["id"]]
    assert client.post("/playlist/update", json={"track": t["id"], "playlist_id": 1}).status_code == 409
    assert client.get("/playlist/get/1").json["tracks"] == [t]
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
