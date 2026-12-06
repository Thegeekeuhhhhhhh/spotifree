"""OAuth (Authorization Code + PKCE) for YouTube (Google installed app) and Spotify.

Pure functions: callers persist settings/tokens.
"""
import base64
import hashlib
import secrets
import time
import urllib.parse

from importers import fetch

PROVIDERS = {
    "youtube": {
        "auth": "https://accounts.google.com/o/oauth2/v2/auth",
        "token": "https://oauth2.googleapis.com/token",
        "scope": "https://www.googleapis.com/auth/youtube",
        "client_id": "google_client_id",
        "client_secret": "google_client_secret",
        # offline + consent so Google returns a refresh token every time
        "extra": {"access_type": "offline", "prompt": "consent"},
    },
    "spotify": {
        "auth": "https://accounts.spotify.com/authorize",
        "token": "https://accounts.spotify.com/api/token",
        "scope": "playlist-read-private playlist-read-collaborative user-library-read",
        "client_id": "spotify_client_id",
        "client_secret": None,
        "extra": {},
    },
}


def redirect_uri(service, port):
    return f"http://127.0.0.1:{port}/oauth/{service}/callback"


def new_pkce():
    verifier = secrets.token_urlsafe(64)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    return verifier, challenge


def auth_url(service, settings, port, state, challenge):
    p = PROVIDERS[service]
    params = {
        "client_id": settings[p["client_id"]],
        "redirect_uri": redirect_uri(service, port),
        "response_type": "code",
        "scope": p["scope"],
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        **p["extra"],
    }
    return p["auth"] + "?" + urllib.parse.urlencode(params)


def _token_request(service, settings, form):
    p = PROVIDERS[service]
    form = {"client_id": settings[p["client_id"]], **form}
    if p["client_secret"]:
        form["client_secret"] = settings[p["client_secret"]]
    res = fetch(p["token"], form=form)
    return {
        "access_token": res["access_token"],
        "refresh_token": res.get("refresh_token"),
        "expires_at": time.time() + int(res.get("expires_in", 3600)),
        "scope": res.get("scope"),  # granted scope (may be narrower than requested)
    }


def exchange_code(service, settings, port, code, verifier):
    return _token_request(service, settings, {
        "grant_type": "authorization_code",
        "code": code,
        "code_verifier": verifier,
        "redirect_uri": redirect_uri(service, port),
    })


def account_name(service, access_token):
    """Display name of the linked account (YouTube channel title / Spotify display name), or None."""
    auth = {"Authorization": f"Bearer {access_token}"}
    try:
        if service == "youtube":
            items = fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", headers=auth).get("items") or []
            return items[0]["snippet"]["title"] if items else None
        me = fetch("https://api.spotify.com/v1/me", headers=auth)
        return me.get("display_name") or me.get("id")
    except Exception:  # cosmetic only: never fail the login over it
        return None


def refresh(service, settings, refresh_token):
    tok = _token_request(service, settings, {"grant_type": "refresh_token", "refresh_token": refresh_token})
    tok["refresh_token"] = tok["refresh_token"] or refresh_token  # Google omits it on refresh
    return tok
