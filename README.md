# Mantify

Mantify lets you search YouTube, pick a song with the **Select** button, and download it as an MP3 (up to 320 kbps). The MP3 goes to your phone and into a music player with playlists.

## Start it

You need **Node.js** and **ffmpeg** on the computer. ffmpeg is already installed here (winget `Gyan.FFmpeg`).

```powershell
cd mantify
npm install        # first time only
npm start          # builds the app and starts the server on port 5000
```

Or just double-click **`start-mantify.bat`**.

The first start downloads `yt-dlp` (the YouTube downloader) into `mantify/bin`. After that it updates itself every couple of days.

The server window prints two addresses:

- **On this computer:** `http://localhost:5000`
- **On your phone:** `http://192.168.x.x:5000`. The phone must be on the same Wi-Fi. If Windows Firewall asks, click *Allow* for Node.js.

On the phone, open the browser menu and tap **Add to Home screen** to get a Mantify icon.

## How to get a song

1. Open **YouTube** (sidebar or bottom tab) and search, or paste a YouTube link.
2. Open a video. The **Select** button sits at the top of the page.
3. You land on **Convert & Download** with the link filled in. Choose the quality (320 kbps = best) and tap **Download MP3**.
4. The MP3 is saved to the phone's **Downloads** folder and into your Mantify library, ready to play.

## Music player features

- Library with search, sort, and filters (from YouTube / imported)
- Playlists: create, rename, add a description, set a custom cover, reorder songs (drag on PC, "Move up/down" on phone), delete
- Liked Songs
- Queue: play next, add to queue, remove, clear
- Shuffle, repeat all / repeat one
- 10-band equalizer with presets (Bass Boost, Vocal, Afrobeats, Rock…)
- Playback speed (0.5× to 2×)
- Sleep timer (5 to 90 minutes, or end of song), with a fade-out
- Lock-screen and notification controls on phones
- Full-screen Now Playing view with colours taken from the cover art
- Import MP3s that are already on the device (tags and cover art are read automatically)
- Save any song to the phone again, or share it
- Keyboard shortcuts on PC (Space, arrow keys, M, S)

Your songs are stored in the browser's storage on each device (IndexedDB). A phone and a PC each have their own library.

## Development

```powershell
npm run dev   # API on :5000 + Vite dev server with hot reload (see vite.config.js for its port)
```

## Troubleshooting

- **"YouTube is asking this server to sign in (bot check)"**: export your YouTube cookies to a `cookies.txt` file (Netscape format) in the `mantify` folder and restart. Mantify uses it automatically.
- **"ffmpeg is missing"**: install it with `winget install Gyan.FFmpeg`, then open a new terminal and restart.
- **Phone can't connect**: check that both devices are on the same Wi-Fi, and allow Node.js through Windows Firewall.

Only download music you have the right to use. Downloading from YouTube may break YouTube's Terms of Service.
