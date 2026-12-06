# Spotifree: Setup

## For users
Download the file for your system from the GitHub Releases page. Python is included in the app, so you don't need to install anything else. The app isn't code-signed, so each system warns you the first time.

### Windows
1. Download `Spotifree Setup x.y.z.exe` (installer) or the portable `Spotifree x.y.z.exe`.
2. Run it. If SmartScreen warns about an unknown publisher, click **More info → Run anyway**.

### macOS
1. Download `Spotifree-x.y.z-arm64.dmg` for Apple Silicon (M1 and later) or `Spotifree-x.y.z.dmg` for Intel Macs.
2. Open the dmg and drag Spotifree into **Applications**.
3. The first time, right-click Spotifree in Applications and choose **Open**, then **Open** again.
   If macOS says the app "is damaged" or still refuses to open, run this in Terminal once:
   ```bash
   xattr -cr /Applications/Spotifree.app
   ```

### Linux
- **AppImage** (any distribution):
  ```bash
  chmod +x Spotifree-x.y.z.AppImage
  ./Spotifree-x.y.z.AppImage
  ```
- **Debian / Ubuntu**:
  ```bash
  sudo apt install ./spotifree_x.y.z_amd64.deb
  ```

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

### Build the app
```bash
npm run electron:build
```
1. `vite build` builds the frontend into `dist/` (files in `public/`, like the favicon, are copied too).
2. `build:backend` runs `scripts/write-builtin-config.mjs`, which writes `backend/builtin_config.json` from the `SPOTIFREE_*` environment variables (see [For the app owner](#for-the-app-owner-one-time-sso-setup); without them the file has empty values and users must enter their own keys). Then PyInstaller builds `backend/dist/spotifree-backend` (`.exe` on Windows) with pytubefix's data files and `builtin_config.json` inside.
3. electron-builder creates the packages for the current system in `release/`:
   - Windows: NSIS installer and portable exe
   - macOS: dmg for the Mac's own architecture, unsigned
   - Linux: AppImage and deb

Each system can only build its own packages, and PyInstaller can't cross-compile, so build on the system you are targeting. On macOS and Linux, `python` must be Python 3.13+ (use a virtualenv if your system only has `python3`).

### Icons
`build/icon.svg` is the master icon. After changing it, run `npm run icons`. This renders it with Electron (no extra dependency) into `build/icon.png` (1024 px, used for Windows and macOS), `build/icons/*.png` (Linux) and `public/favicon.png`. Commit the generated PNGs.

### CI
`.github/workflows/build.yml` builds on Windows, Linux, macOS Apple Silicon (`macos-latest`) and macOS Intel (`macos-15-intel`) for every push or PR to `main`/`develop`. Lint and backend tests run once, on Linux. Every build is uploaded as a workflow artifact. When you create a GitHub Release, the workflow attaches the `.exe`, `.AppImage`, `.deb` and `.dmg` files to it.

### How the app is put together
```
Electron main.js
 ├─ makes a random token on every launch
 ├─ copies an old backend/data into userData/data the first time
 ├─ starts the backend (exe when packaged, python in dev) with
 │    SPOTIFREE_TOKEN, SPOTIFREE_DATA_DIR, SPOTIFREE_PORT=4444
 ├─ waits until the backend accepts the token (fails fast if port 4444 is taken)
 └─ opens a sandboxed window; preload.cjs exposes window.spotifree = {apiBase, token, openExternal, chooseFolder}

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

## For the app owner: one-time SSO setup
Do this once so that release builds have a working **Connect** button for YouTube and Spotify: users then only log in, with no developer setup. The keys are stored as GitHub Secrets and baked into the build; they are never committed.

### 1. Google (YouTube)
1. Open https://console.cloud.google.com/ and create a project (for example "Spotifree").
2. **APIs & Services → Library**: enable **YouTube Data API v3**.
3. **APIs & Services → OAuth consent screen**:
   - User type **External**. Fill in the app name, support email and developer email.
   - Scopes: add `https://www.googleapis.com/auth/youtube`.
   - Test users: add the Google accounts that may use it while the app is in testing.
4. **Credentials → Create credentials → OAuth client ID**, type **Desktop app**. Copy the Client ID and Client secret.
   A Desktop app accepts the `http://127.0.0.1:4444/oauth/youtube/callback` redirect without registering it.

About the "secret": for Desktop apps Google treats the client secret as **not confidential**, because anything shipped inside an installed app can be extracted. Security comes from the PKCE login and the user's own consent, not from the secret. Shipping it in the app is Google's intended model for installed apps, so this is acceptable.

Publishing: while the consent screen is in **Testing**, only the test users can connect (up to 100). After you click **Publish app**, anyone can connect, but they see a "Google hasn't verified this app" warning (they click **Advanced → Go to Spotifree**) and the app is capped at 100 users until Google verifies it. Because `youtube` is a sensitive scope, verification needs a privacy policy URL, a homepage and a short demo video.

### 2. Spotify
1. Open https://developer.spotify.com/dashboard and create an app.
2. Redirect URI: `http://127.0.0.1:4444/oauth/spotify/callback`. API: **Web API**.
3. Copy the **Client ID**. No secret is needed (the app uses PKCE).
4. The app stays in **development mode**: only up to 25 users can connect, and you must add each one (name and Spotify email) in **User Management**. Spotify only grants extended quota to registered businesses, so for a hobby project the 25-user limit stays. Other users can still import public playlists, or use their own keys (below).

### 3. GitHub Secrets
In the repository: **Settings → Secrets and variables → Actions → New repository secret**, add:

| Secret | Value |
|---|---|
| `SPOTIFREE_GOOGLE_CLIENT_ID` | Google Client ID |
| `SPOTIFREE_GOOGLE_CLIENT_SECRET` | Google Client secret |
| `SPOTIFREE_SPOTIFY_CLIENT_ID` | Spotify Client ID |

CI passes them to the build step. The build log only says whether each one was set, never the value. Builds from forks get no secrets and produce an app without built-in keys.

### Local dev and builds with built-in keys
Create a `.env` file at the root of the repo. Git ignores it, so it is never committed:
```env
SPOTIFREE_GOOGLE_CLIENT_ID=your-google-client-id
SPOTIFREE_GOOGLE_CLIENT_SECRET=your-google-client-secret
SPOTIFREE_SPOTIFY_CLIENT_ID=your-spotify-client-id
```
`npm run electron:dev` and `npm run electron:build` both read it automatically, through `scripts/write-builtin-config.mjs`, which writes the git-ignored `backend/builtin_config.json`. The script prints only whether each key was found, never its value.

Variables already set in your shell or by CI secrets take priority over `.env`. CI doesn't use `.env` at all.

## Optional: use your own keys
Release builds already include the app owner's keys, so users just click **Connect**. You only need your own developer app if the built-in one is full (Spotify's 25-user limit, Google's 100-user limit) or if you build Spotifree yourself without keys. Enter them in **Settings → Use my own keys**; they override the built-in ones. You only need a connection to import **private** playlists or to **export to YouTube**; public links work without it.

### YouTube (Google)
1. Open https://console.cloud.google.com/ and create a project.
2. Go to **APIs & Services → Library**, and enable **YouTube Data API v3**.
3. Go to **APIs & Services → OAuth consent screen**: choose External, fill in the app name, and add your Google account as a **test user**.
4. Go to **Credentials → Create credentials → OAuth client ID**.
   - Choose **Desktop app** as the type. Desktop clients accept a local `127.0.0.1` redirect address without registering it.
   - If you choose **Web application** instead, add `http://127.0.0.1:4444/oauth/youtube/callback` as an Authorized redirect URI.
5. In Spotifree, open **Settings → Use my own keys → YouTube (Google)**, paste the **Client ID** and **Client secret**, then click **Save** and **Connect**.
6. Log in in the browser tab that opens. Settings shows **Connected** within a few seconds.

The YouTube API allows 10,000 units a day. Creating a playlist costs 50 units and adding each song costs 50, so you can export roughly 200 songs a day.

### Spotify
1. Open https://developer.spotify.com/dashboard and create an app. Choose **Web API**.
2. Under Redirect URI, enter `http://127.0.0.1:4444/oauth/spotify/callback`
3. Go to **User Management** and add your Spotify account. Apps in development mode work only for the users listed there.
4. In Spotifree, open **Settings → Use my own keys → Spotify**, paste the **Client ID** (no secret is needed), then click **Save** and **Connect**.

### Deezer
Deezer no longer accepts new developer apps, so Deezer import works with **public links only**.
