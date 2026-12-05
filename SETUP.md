# Spotifree: Setup

## For users (installer)
1. Download `Spotifree Setup x.y.z.exe` (installer) or the portable `.exe` from the GitHub Releases page.
2. Run it. Windows SmartScreen may warn about an unknown publisher, because the app isn't code-signed: click **More info → Run anyway**.
3. That's it. Python is included in the app, so you don't need to install anything else.

## For developers

### Requirements
| Tool | Version |
|---|---|
| Node.js | 22.12+ (CI uses 26) |
| Python | 3.13+ (CI uses 3.13; also tested on 3.15) |
| Git | any |

### Install
```bash
git clone https://github.com/Thegeekeuhhhhhhh/spotifree.git
cd spotifree
npm install
python -m pip install -r requirements.txt
```

### Run
| Command | What it does |
|---|---|
| `npm run electron:dev` | Builds the frontend and starts Electron. Electron starts `python backend/app.py` itself. |
| `python backend/app.py` + `npm run dev` | Runs the backend (http://127.0.0.1:4444) and Vite (http://localhost:5173) separately, for working on the UI in a browser. There is no token in this mode. |
| `npm run lint` | ESLint. CI fails on errors. |
| `python -m pytest backend -q` | Backend tests. |
| `node frontend/utils/queue.test.js` | Tests the shuffle and Previous logic. |

### Build the installer
```bash
npm run electron:build
```
1. `vite build` builds the frontend into `dist/`.
2. `build:backend` runs PyInstaller and outputs `backend/dist/spotifree-backend.exe`. pytubefix's data files are included.
3. electron-builder creates the NSIS installer and portable exe in `release/`.

CI (`.github/workflows/build.yml`) runs lint, the tests and the build on every push or PR to `main`/`develop`. When you create a GitHub Release, it attaches the `.exe` files to it.

### How the app is put together
```
Electron main.js
 ├─ makes a random token on every launch
 ├─ copies an old backend/data into userData/data the first time
 ├─ starts the backend (exe when packaged, python in dev) with
 │    SPOTIFREE_TOKEN, SPOTIFREE_DATA_DIR, SPOTIFREE_PORT=4444
 ├─ waits until the backend accepts the token (fails fast if port 4444 is taken)
 └─ opens a sandboxed window; preload.cjs exposes window.spotifree = {apiBase, token, openExternal}

React frontend (frontend/)  ──HTTP + X-Spotifree-Token──▶  Flask backend (backend/app.py, 127.0.0.1:4444)
                                                           ├─ importers.py  YouTube/Spotify/Deezer readers, file parsing
                                                           └─ oauth.py      PKCE OAuth for Google and Spotify
```

### Environment variables (backend)
| Variable | Default | Purpose |
|---|---|---|
| `SPOTIFREE_TOKEN` | *(none: no auth)* | Every request must send this token. Electron sets it. |
| `SPOTIFREE_DATA_DIR` | `data/` next to `app.py` or the exe | Where the library is stored |
| `SPOTIFREE_PORT` | `4444` | Port to listen on. Leave it at 4444, because the frontend, the CSP and the OAuth redirect URIs expect 4444. |

## Optional: connect YouTube and Spotify
You only need this to import **private** playlists or to **export to YouTube**. Public links work without it. Each user creates their own developer app, so no keys ship inside Spotifree.

### YouTube (Google)
1. Open https://console.cloud.google.com/ and create a project.
2. Go to **APIs & Services → Library**, and enable **YouTube Data API v3**.
3. Go to **APIs & Services → OAuth consent screen**: choose External, fill in the app name, and add your Google account as a **test user**.
4. Go to **Credentials → Create credentials → OAuth client ID**.
   - Choose **Desktop app** as the type. Desktop clients accept a local `127.0.0.1` redirect address without registering it.
   - If you choose **Web application** instead, add `http://127.0.0.1:4444/oauth/youtube/callback` as an Authorized redirect URI.
5. In Spotifree, open **Settings → YouTube (Google)**, paste the **Client ID** and **Client secret**, then click **Save** and **Connect**.
6. Log in in the browser tab that opens. Settings shows **Connected** within a few seconds.

The YouTube API allows 10,000 units a day. Creating a playlist costs 50 units and adding each song costs 50, so you can export roughly 200 songs a day.

### Spotify
1. Open https://developer.spotify.com/dashboard and create an app. Choose **Web API**.
2. Under Redirect URI, enter `http://127.0.0.1:4444/oauth/spotify/callback`
3. Go to **User Management** and add your Spotify account. Apps in development mode work only for the users listed there.
4. In Spotifree, open **Settings → Spotify**, paste the **Client ID** (no secret is needed), then click **Save** and **Connect**.

### Deezer
Deezer no longer accepts new developer apps, so Deezer import works with **public links only**.
