# Spotifree: Work Done and What's Missing

Branch: `improve/overhaul`, starting from `30e3dd7`. Nothing is pushed yet.

| Commit | Summary |
|---|---|
| `3e68fe6` | Backend: security, data folder, bug fixes, all new endpoints, tests |
| `98cfb6b` | Electron and packages: updates, locked-down window, PyInstaller bundle, CI |
| `c179c31` | Backend: limit request size to 10 MB |
| `8282b39` | Frontend: bug fixes, cleanup, all new features |
| `379b9bc` | Backend round 2: built-in login keys, storage manager, re-download, playlist reorder |
| `dc96c3b` | Build: app icons, login keys added at build time, Linux and macOS CI builds |
| `63e008f` | Docs moved to `docs/`, app-owner setup steps for one-click login |
| *(next)* | Frontend round 2: one-click Connect, Downloads page, queue panel, playlist reorder |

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

## 6. Round 2 features
- **One-click login:** your Google and Spotify keys go in GitHub Secrets, and CI builds them into the app (`scripts/write-builtin-config.mjs`). Users only click **Connect**. Their own keys, under Settings → "Use my own keys", replace the built-in ones for that service.
- **App icon:** a white note on the purple-to-pink gradient. `build/icon.svg` is the master and `npm run icons` makes every PNG size and the favicon. It's used on Windows, macOS and Linux.
- **CI on every platform:** Windows (`.exe`), Linux (`AppImage` and `.deb`), macOS Apple Silicon and Intel (unsigned `.dmg`). A release attaches all of them.
- **Downloads page:**
  - Shows the space Spotifree uses, the free space on the drive, and a usage bar.
  - Storage limit: when it's exceeded, the songs played longest ago are freed automatically. Liked Songs and the song currently playing are never freed.
  - You can move the music folder.
  - Sortable list of downloaded songs, where you can free several at once.
  - Freed songs stay in your playlists with a "not downloaded" mark and download again when you play them.
- **Queue:**
  - Playing from a list fills the queue with that list. **Play next** and **Add to queue** in the `⋯` menu.
  - A panel on the right lets you reorder, remove and clear.
  - Shuffle visibly reorders "Next up".
  - The queue comes back after a restart.
- **Playlist order:** drag songs to reorder them, or use **Move up / Move down** in the `⋯` menu. The order is saved and used in exports.

## 7. Tests and checks
- **Backend tests:** 16 tests, `python -m pytest backend -q`. They cover the token check, playlist changes, Liked Songs protections, image upload checks, blocking `../` in file names, export formats, file import, that search doesn't change data, the built-in login keys (secrets are never returned), freeing space, the storage limit rules, moving the folder, and reordering.
- **Queue, shuffle and Previous logic:** `node frontend/utils/queue.test.js`.
- **Lint and build:** `npm run lint` shows 0 problems and `npm run build` succeeds.
- **Packaging:** the PyInstaller exe was built and started; `electron-builder --dir` produced the expected layout.
- **Real launch:** about 20 seconds in Electron. The backend started, old data was copied over, and the library loaded with no errors.

---

## What's missing

### Must check before merging
1. **Nothing was tested against the real services.** YouTube downloads, YouTube/Spotify/Deezer import and Google/Spotify OAuth were only tested with fake responses. Try one search-and-play, one import from each service, and one YouTube export by hand.
2. **Most of the UI hasn't been clicked through.** That includes the Downloads page, the queue panel, drag-to-reorder and Settings → Connect. They were built and lint-checked, and the app starts cleanly, but nobody has used them yet.
3. **CI hasn't run on GitHub yet.** The Linux and macOS builds have never run, because only Windows was built locally. If the backend fails with "permission denied" on macOS or Linux, the backend binary lost its execute permission during packaging.
4. **One-click login needs your developer apps.** Register them and add the 3 GitHub Secrets (see [SETUP.md](SETUP.md#for-the-app-owner-one-time-sso-setup)). Until then, builds show "no built-in keys".
   - **Spotify:** limited to 25 users that you add by hand.
   - **Google:** shows an "unverified app" warning and is limited to 100 users until Google verifies the app.

### Known limits
| Item | Details |
|---|---|
| Spotify import without login | It reads Spotify's public player page, so it can break whenever Spotify changes it. Only about the first 100 songs are imported. |
| Matching songs from Spotify and Deezer | It takes the first YouTube result for "artist - title", so it is sometimes the wrong version. There is no way to review the matches. |
| Import jobs | They are kept in memory: restarting the app loses them, and you can't cancel one. |
| Export | Only to YouTube or a file. You chose to skip Spotify and Deezer export; Deezer no longer accepts new developer apps. |
| Fixed port 4444 | If another program uses it, the app won't start. It can't move to another port, because the OAuth redirect addresses and the CSP use 4444. |
| pytubefix | YouTube changes often break it, so it needs regular updates. |
| macOS builds | Unsigned. Users must right-click → Open, or run `xattr -cr`. |
| Built-in Google secret | Visible to anyone who unpacks the app. Google accepts this for desktop apps, but anyone could reuse your quota. |
| Clear queue | Clears only "Next in queue", not the rest of the list, the same as Spotify. |
| Restored queue | A song freed while the app was closed downloads again only when you press play. |

### Not built yet (ideas)
- **Code signing:** Windows (SmartScreen warning) and macOS (needs an Apple Developer account, $99/year, for signing and notarization).
- **Auto-update:** for example `electron-updater` with GitHub Releases.
- **Removing a song from the library completely:** the Downloads page only frees the audio file. The song itself stays in your library.
- **Frontend tests:** only the queue logic has a test. There are no component or end-to-end tests (for example Playwright with Electron).
- **Accessibility:** buttons have names, keyboard use works, and focus is visible, but no screen reader test or contrast check has been done.
- **Old data folder:** `backend/data` is copied, not moved, so the old copy stays until you delete it.

### Leftover warnings
- `npm audit` shows 12 issues (11 moderate, 1 high). They are all in electron-builder's build tools (tar, glob, minimatch), which are not part of the installed app. The only automatic fix would downgrade electron-builder to 25.
- Flask prints a "development server" warning. That's fine for a server only this computer can reach.

### Legal
Downloading audio from YouTube goes against YouTube's Terms of Service. That's fine for personal use, but think twice before publishing installers widely.
