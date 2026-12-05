# Spotifree: Work Done and What's Missing

Branch: `improve/overhaul`, starting from `30e3dd7`. Nothing is pushed yet.

| Commit | Summary |
|---|---|
| `3e68fe6` | Backend: security, data folder, bug fixes, all new endpoints, tests |
| `98cfb6b` | Electron and packages: updates, locked-down window, PyInstaller bundle, CI |
| `c179c31` | Backend: limit request size to 10 MB |
| `8282b39` | Frontend: bug fixes, cleanup, all new features |

## 1. Updates
| Area | Before | After |
|---|---|---|
| pytubefix | 6.16.2 | 11.4.0 |
| Flask / flask-cors | 3.0.0 / 4.0.0 | 3.1.3 / 6.0.5 |
| Electron | 38 | 45.6 |
| React | 19.1 | 19.3 |
| MUI | 7 | 9.6 |
| Vite | 7 | 8.4 |
| ESLint | 9 | 10 |
| lucide-react | 0.546 | 1.88 |
| CI actions | v4/v5, Node 20 | latest majors, Node 26, Python 3.13 |

**Removed packages** (never used): express, asar, python-shell, gh-pages, @base-ui-components/react, vite-plugin-node-polyfills, react-draggable, pytest-cov, flake8.

**Removed with them:** the gh-pages deploy setup, `app.spec`, `fetch_videos.spec`, `archi.txt`, `consts.jsx`, `frontend/App.css`, and the commented-out code in `main.js`.

## 2. Security fixes
| Problem | Fix |
|---|---|
| Any website you visited could tell the local backend to download files or change playlists | Electron makes a random token on every launch, and every request must include it. The backend only accepts connections from this computer (`127.0.0.1`) and only allows requests from the app's own window. |
| `flask-cors 4.0.0` had known vulnerabilities | Updated to 6.0.5 and configured strictly. |
| User input wasn't checked | YouTube IDs, playlist IDs and names, file names (blocks paths like `../`), uploaded image types (checked from the file's content), and sizes are all checked now. |
| Import links could point anywhere | Only YouTube, Spotify and Deezer addresses are accepted. |
| The Electron window wasn't hardened | It now has sandboxing, context isolation, a Content Security Policy, blocked navigation and pop-ups, and denied permission requests. Only https links open, in your browser. |
| CI gave the release job more access than needed and used a personal token | It uses the minimum permissions and GitHub's built-in token. |
| Another program could pretend to be the backend on port 4444 | Startup checks that the backend accepts this launch's token, and shows an error otherwise. |
| Random IDs weren't secure | They now use `secrets`. |
| OAuth logins | Use PKCE and a random `state` value that expires after 10 minutes. |

## 3. Bug fixes
**Backend**
- `/fetch_dl` returned 404 every time the song was already downloaded.
- `/fetch/video` left out the song's `id` when the file already existed, which broke the frontend.
- `/search` changed the stored data while reading it. The query went in the URL path, so `/`, `?` and `#` broke it.
- New playlist IDs were `len+1`, so they could clash. They are now `max+1`.
- Six copies of the same file-reading code are now one helper. It writes files atomically and with a lock, so data can't be corrupted by two writes at once.
- Errors now come back as JSON with the right status code, instead of a 404 for everything.

**Electron and packaging**
- The app needed Python installed on the user's computer. The backend is now bundled with PyInstaller.
- It waited a fixed 2 seconds for the backend. It now waits until the backend actually answers.
- Data was stored inside the install folder, which can't be written to after installing. It now lives in the user's app-data folder, and old data is copied over automatically.
- The audio file path (`../../../data`) was fragile. Audio is now served by the backend.
- The backend kept running after quitting on Windows. The whole process tree is now stopped.
- In CI, the release job uploaded a file that didn't exist, and the artifact name had the version hard-coded.

**Frontend**
- **Progress stutter:** a timer moved the song's position every second. Progress now follows the audio itself.
- **Shuffle:** it compared a position with an ID, so it played the wrong song or none.
- **Artist line:** it was always empty (`track.artist` doesn't exist).
- **The `⋯` button:** it liked or unliked the *current* song.
- **Liked Songs:** opening it from Library didn't load it.
- **Hearts in search results:** they got out of sync with Liked Songs.
- **Download errors:** the red title for a failed download never appeared, and the spinner never stopped.
- **Slow searches:** an old, slower search could overwrite the newer results.
- **Volume and mute:** they behaved oddly together.
- **Lint:** 18 errors, now 0, including the new React-hooks rules.

## 4. Cleanup (looks the same)
- One `api()` helper replaces all the copy-pasted fetch and error code.
- An `AppContext` replaces passing 20+ props through every component.
- Shared `Modal`, `Cover` and `Popover` components and one `styles.js` keep new screens looking like the old ones.
- The backend is split into `app.py`, `importers.py` and `oauth.py`.

## 5. New features
- **Track menu (`⋯`):** add to a playlist, or remove from this playlist.
- **Playlists:** rename, delete, and set an image as the cover.
- **Previous:** remembers the songs you played, so it also works in shuffle.
- **Keyboard:** Space plays or pauses, and your keyboard's media keys and the Windows media controls work.
- **Import:** from a YouTube, Spotify or Deezer link, or from a JSON or M3U file. It runs in the background and shows progress.
- **Export:** to a JSON or M3U file, or to a private YouTube playlist.
- **Settings page:** your own Google and Spotify keys, and connect or disconnect each account.

## 6. Tests and checks
- **Backend tests:** 10 tests, `python -m pytest backend -q`. They cover the token check, playlist changes, Liked Songs protections, image upload checks, blocking `../` in file names, export formats, file import, and that search doesn't change data.
- **Shuffle and Previous logic:** `node frontend/utils/queue.test.js`.
- **Lint and build:** `npm run lint` shows 0 problems and `npm run build` succeeds.
- **Packaging:** the PyInstaller exe was built and started; `electron-builder --dir` produced the expected layout.
- **Real launch:** about 20 seconds in Electron. The backend started, old data was copied over, and the library loaded with no errors.

---

## What's missing

### Must check before merging
1. **Nothing was tested against the real services.** YouTube downloads, YouTube/Spotify/Deezer import and Google/Spotify OAuth were only tested with fake responses. Try one search-and-play, one import from each service, and one YouTube export by hand.
2. **Nobody has clicked through the UI.** The new screens (menu, rename/delete, playlist image, import window, Settings) were built and lint-checked, but never used.
3. **CI hasn't run on GitHub yet.** The workflow uses new action versions and Node 26.

### Known limits
| Item | Details |
|---|---|
| Spotify import without login | It reads Spotify's public player page, so it can break whenever Spotify changes it. Only about the first 100 songs are imported. |
| Matching songs from Spotify and Deezer | It takes the first YouTube result for "artist - title", so it is sometimes the wrong version. There is no way to review the matches. |
| Import jobs | They are kept in memory: restarting the app loses them, and you can't cancel one. |
| Export | Only to YouTube or a file. You chose to skip Spotify and Deezer export; Deezer no longer accepts new developer apps. |
| Fixed port 4444 | If another program uses it, the app won't start. It can't move to another port, because the OAuth redirect addresses and the CSP use 4444. |
| pytubefix | YouTube changes often break it, so it needs regular updates. |

### Not built yet (ideas)
- **App icon:** `icon.ico`/`.icns`/`.png` never existed, so the app uses Electron's default icon.
- **Code signing:** without it, Windows SmartScreen warns about an unknown publisher.
- **Auto-update:** for example `electron-updater` with GitHub Releases.
- **macOS and Linux builds:** they are set up in electron-builder, but CI only builds Windows.
- **Managing downloaded songs:** you can't delete a song from your library or free its disk space. Audio files are never cleaned up.
- **Reordering songs in a playlist:** drag and drop only adds a song to a playlist.
- **A play queue:** there's no "Play next" or "Add to queue".
- **Frontend tests:** only the shuffle and Previous logic has a test. There are no component or end-to-end tests (for example Playwright with Electron).
- **Accessibility:** buttons have names, keyboard use works, and focus is visible, but no screen reader test or contrast check has been done.
- **Old data folder:** `backend/data` is copied, not moved, so the old copy stays until you delete it.

### Leftover warnings
- `npm audit` shows 12 issues (11 moderate, 1 high). They are all in electron-builder's build tools (tar, glob, minimatch), which are not part of the installed app. The only automatic fix would downgrade electron-builder to 25.
- Flask prints a "development server" warning. That's fine for a server only this computer can reach.

### Legal
Downloading audio from YouTube goes against YouTube's Terms of Service. That's fine for personal use, but think twice before publishing installers widely.
