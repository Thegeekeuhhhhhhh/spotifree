# Spotifree: User Guide

Spotifree is a desktop music player. You search YouTube and play the audio. Songs are downloaded once and saved on your computer, so they play instantly afterwards.

## The screens

### Home
Every song in your library. Click a row to play it.
A small cloud icon next to a title means the song's audio is **not downloaded** (it was freed to save space). Click it anyway: it downloads again first, with a spinner, then plays.

### Search
Type a song, artist, video or podcast name. Results show up after you stop typing for half a second.
- Click a result to download it and play it. A spinner shows while it downloads. If the download fails, the title turns red and an error appears at the bottom of the window.
- Click ♥ to add a song to **Liked Songs**. A song you haven't downloaded yet is downloaded first.

### Library
All your playlists, including **Liked Songs**. Click one to open it.
- **Import playlist** opens the import window (see [Import](#import-a-playlist)).
- While an import runs, a progress line shows, for example "Importing 3/20…", or "Importing playlist 2/5 (Chill) · song 3/20…" when you import several playlists.

### Downloads
Shows how much space Spotifree uses and how much is free on the drive, with a bar.
- **Storage limit:** Off, or 1 to 50 GB. When the songs go over the limit, Spotifree frees the songs you haven't played for longest. Songs in **Liked Songs** are never freed, and neither is the song you just played.
- **Storage folder:** where the audio files are kept. **Change folder** moves all of them to a folder you choose.
- **The song list:** each downloaded song with its size, when you last played it, the date you added it and how many playlists it is in. Click a column title to sort; click again to reverse.
- **Free space:** tick songs (or **Select all**), click **Free space (N)** and confirm. Only the audio file is deleted. The songs stay in your library and playlists and download again when you play them.

### A playlist
The top of the page shows the cover, the name, the number of songs and these buttons:

| Button | What it does |
|---|---|
| Cover | Click to choose an image (PNG, JPEG, WebP or GIF, up to 5 MB). |
| Remove image | Goes back to the default purple cover. |
| Rename | Changes the playlist name. Not available for Liked Songs. |
| Delete | Deletes the playlist after you confirm. Your songs stay in your library. Not available for Liked Songs. |
| Export ▾ | Saves the playlist as a JSON or M3U file, or creates it on YouTube (see [Export](#export-a-playlist)). |

To change the order of the songs, drag a song up or down: a green line shows where it will land. With the keyboard, use **Move up** / **Move down** in the song's `⋯` menu.

### Settings
Here you connect your YouTube (Google) and Spotify accounts. You only need this to import **private** playlists or to export to YouTube.
- Click **Connect**, log in in your browser and come back. The status changes to **Connected as** *your YouTube channel or Spotify name*, and a window offers **Browse my playlists** (or **Later**). You stay linked after restarting the app. **Disconnect** unlinks your account.
- While connected, **Browse playlists** opens the import window on that account's playlists (see [Import](#import-a-playlist)).
- If you connected Spotify before Liked Songs import existed, Settings shows **Reconnect to show Liked Songs**. Click **Reconnect** and approve again in your browser.
- You never need to enter a client ID or secret. **Use my own keys** is a collapsed option for developers: it is hidden while your account is linked, and only opens by itself if this build has no built-in keys. See [SETUP.md](SETUP.md#optional-use-your-own-keys).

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
| Queue (list icon) | Opens or closes the queue panel on the right. |

### The queue
When you play a song from a list (Home, Search or a playlist), the rest of that list plays after it.
- In a song's `⋯` menu, **Play next** puts it right after the current song, and **Add to queue** puts it at the end of your queue. Songs you queue play before the rest of the list.
- The queue panel shows **Now playing**, **Next in queue** (the songs you queued) and **Next up** (the rest of the list).
  - Click a song to play it.
  - Drag songs to change the order, also between the two lists.
  - **×** removes a song; **Clear queue** removes all the songs you queued.
- Shuffle mixes **Next up**; turning it off puts the list back in order.
- The queue is saved when you close the app. It comes back paused at the start of the song.

### Keyboard
- **Space** plays or pauses, unless you are typing in a text box or a button is selected.
- Your keyboard's **media keys** (play/pause, next, previous) work, along with the media controls in Windows. Those also show the song's title and cover.
- In any list, **Tab** moves between songs and **Enter** plays the selected one.

## Adding songs to playlists
- **The `⋯` menu** on a song: **Add to playlist** lists only the playlists that don't already have the song. On a playlist's page you also get **Remove from this playlist**.
- **Drag and drop:** drag a song onto a playlist in the sidebar.
- **Create a playlist:** use the **New playlist** button in the sidebar.

## Import a playlist
In **Library**, click **Import playlist**. The window has three tabs: **YouTube**, **Spotify** and **Link or file**. Use the arrow keys to move between tabs.

### From your YouTube or Spotify account
1. Open the **YouTube** or **Spotify** tab. If the account isn't connected yet, click **Connect** and log in in your browser.
2. Your playlists show, with your liked songs first (**Liked videos** on YouTube, **Liked Songs** on Spotify). Type in the search box to filter them by name. The list shows 10 playlists per page; use **Previous** and **Next** to see more.
3. Tick the playlists you want. Your choices are kept when you change page, tab or search.
4. Click **Import N playlists** (up to 50 at a time).

Playlists marked **Imported** are already in your library. Importing them again adds only the songs that are new since last time. It doesn't create a copy.
Spotify doesn't let apps read the playlists it makes for you, like Discover Weekly. Those are skipped, and the final message tells you which ones.

### From a link or a file
On the **Link or file** tab:
- **Paste a link** to a YouTube, Spotify or Deezer playlist.
  - Public playlists work without logging in.
  - Private playlists work once you connect that service in Settings (YouTube and Spotify only).
  - Songs from Spotify and Deezer are matched to YouTube by searching "artist - title". The match is usually right but not always.
  - Without a Spotify login, only about the first 100 songs are imported.
- **Import from file:** a `.json` file exported from Spotifree, or a `.m3u`/`.m3u8` file.

The import creates a new playlist (or updates the one it imported before) and downloads each song in the background, so you can keep using the app. Only one import runs at a time. When it finishes, a message tells you how many playlists and songs were imported, how many songs failed, and which playlists could not be read.

## Export a playlist
From a playlist's **Export ▾** menu:
- **JSON** is the full backup. Import it back into Spotifree on any computer.
- **M3U** is a standard playlist file with YouTube links, which other players can open.
- **YouTube** creates a **private** playlist on your YouTube account and opens it in your browser. You must connect YouTube in Settings first. Songs saved by older versions of Spotifree can't be matched to a YouTube video, so they are skipped. The message tells you how many.

## Where your data is
Everything is stored in `%APPDATA%\Spotifree\data` on Windows. When you run from source, the folder is `%APPDATA%\spotifree\data` instead.

| Path | Contents |
|---|---|
| `videos/` | The downloaded audio files (`.m4a`), unless you chose another folder in **Downloads** |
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
