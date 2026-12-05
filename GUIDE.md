# Spotifree: User Guide

Spotifree is a desktop music player. You search YouTube and play the audio. Songs are downloaded once and saved on your computer, so they play instantly afterwards.

## The screens

### Home
Every song you have downloaded. Click a row to play it.

### Search
Type a song, artist, video or podcast name. Results show up after you stop typing for half a second.
- Click a result to download it and play it. A spinner shows while it downloads. If the download fails, the title turns red and an error appears at the bottom of the window.
- Click ♥ to add a song to **Liked Songs**. A song you haven't downloaded yet is downloaded first.

### Library
All your playlists, including **Liked Songs**. Click one to open it.
- **Import playlist** opens the import window (see [Import](#import-a-playlist)).
- While an import runs, a progress line shows, for example "Importing 3/20…".

### A playlist
The top of the page shows the cover, the name, the number of songs and these buttons:

| Button | What it does |
|---|---|
| Cover | Click to choose an image (PNG, JPEG, WebP or GIF, up to 5 MB). |
| Remove image | Goes back to the default purple cover. |
| Rename | Changes the playlist name. Not available for Liked Songs. |
| Delete | Deletes the playlist after you confirm. Your songs stay in your library. Not available for Liked Songs. |
| Export ▾ | Saves the playlist as a JSON or M3U file, or creates it on YouTube (see [Export](#export-a-playlist)). |

### Settings
Here you connect your YouTube (Google) and Spotify accounts. You only need this to import **private** playlists or to export to YouTube. See [SETUP.md](SETUP.md#optional-connect-youtube-and-spotify).

## Playing music

The player bar at the bottom works like any music player:

| Control | What it does |
|---|---|
| ⏮ Previous | Restarts the song if it has played for more than 5 seconds. Otherwise goes back to the song you played before, also in shuffle mode. |
| ⏯ Play/Pause | Plays or pauses. |
| ⏭ Next | Skips to the next song. |
| Shuffle | Plays the list in random order. |
| Repeat | Click to switch between: off → repeat the list → repeat one song (shows a small **1**). |
| ♥ | Likes or unlikes the current song. |
| Progress bar | Drag to jump to another point in the song. |
| Volume and mute | Moving the volume slider also turns mute off. |

### Keyboard
- **Space** plays or pauses, unless you are typing in a text box or a button is selected.
- Your keyboard's **media keys** (play/pause, next, previous) work, along with the media controls in Windows. Those also show the song's title and cover.
- In any list, **Tab** moves between songs and **Enter** plays the selected one.

## Adding songs to playlists
- **The `⋯` menu** on a song: **Add to playlist** lists only the playlists that don't already have the song. On a playlist's page you also get **Remove from this playlist**.
- **Drag and drop:** drag a song onto a playlist in the sidebar.
- **Create a playlist:** use the **New playlist** button in the sidebar.

## Import a playlist
In **Library**, click **Import playlist**, then do one of these:
- **Paste a link** to a YouTube, Spotify or Deezer playlist.
  - Public playlists work without logging in.
  - Private playlists work once you connect that service in Settings (YouTube and Spotify only).
  - Songs from Spotify and Deezer are matched to YouTube by searching "artist - title". The match is usually right but not always.
  - Without a Spotify login, only about the first 100 songs are imported.
- **Import from file:** a `.json` file exported from Spotifree, or a `.m3u`/`.m3u8` file.

The import creates a new playlist and downloads each song in the background, so you can keep using the app. When it finishes, a message tells you how many songs could not be imported.

## Export a playlist
From a playlist's **Export ▾** menu:
- **JSON** is the full backup. Import it back into Spotifree on any computer.
- **M3U** is a standard playlist file with YouTube links, which other players can open.
- **YouTube** creates a **private** playlist on your YouTube account and opens it in your browser. You must connect YouTube in Settings first. Songs saved by older versions of Spotifree can't be matched to a YouTube video, so they are skipped. The message tells you how many.

## Where your data is
Everything is stored in `%APPDATA%\Spotifree\data` on Windows. When you run from source, the folder is `%APPDATA%\spotifree\data` instead.

| Path | Contents |
|---|---|
| `videos/` | The downloaded audio files (`.m4a`) |
| `icons/` | Playlist cover images |
| `metadata.json` | Your song library |
| `playlists.json` | Your playlists |
| `settings.json`, `oauth.json` | Your account settings and logins. Keep them private: `oauth.json` lets anyone with the file access your linked accounts. |

To back everything up, copy that folder. To start from zero, close the app and delete it.

## Troubleshooting

| Problem | What to do |
|---|---|
| "Could not start the backend" | Another program is using port 4444, or the backend crashed. Close the other program, or restart the computer. |
| "Port 4444 is used by another program" | An old Spotifree may still be running in the background. End it in Task Manager. |
| A song won't download (red title) | YouTube may have changed something. Try again later, or update the app. The YouTube library it uses needs regular updates. |
| Connecting an account does nothing | Check that the redirect URI in your Google or Spotify developer settings matches the one shown in Settings exactly. |
