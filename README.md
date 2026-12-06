# spotifree

Docs: [User guide](docs/GUIDE.md) · [Setup](docs/SETUP.md) · [Work done & what's missing](docs/WORK_DONE.md)

## Requirements
- Node.js 22.12+ (LTS recommended)
- Python 3.13

## Installation
```
npm install
pip install -r requirements.txt
```

## Development
- `npm run electron:dev` builds the frontend and starts Electron, which launches `python backend/app.py` itself.
- Or run the pieces separately: `python backend/app.py` (API on http://127.0.0.1:4444) and `npm run dev` (Vite on http://localhost:5173).
- `npm run lint` and `python -m pytest backend -q` run the checks.

## Build
```
npm run electron:build
```
This builds the frontend, packages the backend with PyInstaller (`npm run build:backend` -> `backend/dist/spotifree-backend.exe`), and runs electron-builder. Installers end up in `release/`.

Your library is stored in the Electron user data folder (`%APPDATA%/Spotifree/data` on Windows). Data from older versions in `backend/data` is copied there on first start.

## What is Spotifree ?

Spotifree is a desktop application that allows you to play your favorite songs, using Youtube browsing

## What can be found on Spotifree ?

Spotifree is splitted in different parts

### Home
While on the home page, you can look at all the songs you ever played

### Search
While on the search page, you can enter the name of a song, an artist or just a youtube video, podcast...
Then, you will have a list of results on which you can click to play songs or to add them to any playlists, including your Liked Songs

### Library
While on the library page, all your playlists are displayed including your Liked Songs, you can then click on any of them to access to its content.

### Playlists
A playlist is a feature that allows you to create a list of songs. :)
