# Mantify

Mantify is a music app for your own computer and phone. Search the catalog, stream songs and their videos in Mantify's own player, save catalog playlists without downloading them, and download any song as a 320 kbps MP3 with one tap. Accounts keep your playlists, liked songs and downloads on every device.

## Start it

You need **Node.js** (version 22.5 or newer) and **ffmpeg** on the computer. ffmpeg is already installed here (winget `Gyan.FFmpeg`).

```powershell
cd mantify
npm install        # first time only
npm start          # builds the app and starts the server on port 5000
```

Or just double-click **`start-mantify.bat`**.

The first start downloads `yt-dlp` (the downloader Mantify uses) into `mantify/bin`. On Windows, Mantify also gets yt-dlp's faster "folder" build (`bin/yt-dlp_win-<version>`), because the single-file build spends several seconds unpacking itself before every song. Both keep themselves up to date every couple of days.

The server window prints the addresses:

- **On this computer:** `http://localhost:5000`
- **On your phone:** `http://192.168.x.x:5000`. The phone must be on the same Wi-Fi. If Windows Firewall asks, click *Allow* for Node.js.

On the phone, open the browser menu and tap **Add to Home screen** to get a Mantify icon.

## Android app

On your Android phone, download **[Mantify.apk](https://github.com/shofascompany/Mantify/releases/latest/download/Mantify.apk)** (the newest version; older ones are on the [Releases](https://github.com/shofascompany/Mantify/releases) page) and open it to install. The first time, Android asks you to allow installing apps from your browser.

The app works on its own, on Wi-Fi or mobile data: no computer and no Mantify server needed. It carries its own engine (yt-dlp with Python and QuickJS, and ffmpeg, from the [youtubedl-android](https://github.com/yausername/youtubedl-android) library), so searching, playing, videos and 320 kbps MP3 downloads all happen on the phone. The first start takes a few seconds while the engine sets itself up, and it keeps yt-dlp up to date by itself. Accounts need a Mantify server, so in the app your library stays on the phone. To use a computer's Mantify server instead, type its address in **Settings > Use a computer instead**.

Music keeps playing with the screen off, and the notification and lock screen have play, pause, next, previous and a seek bar. Songs you download in the app are saved to **Music/Mantify** on the phone.

GitHub builds a new APK whenever app files change on `main` (see [.github/workflows/android.yml](.github/workflows/android.yml)). To build one by hand, open the **Actions** tab, choose **Android APK** and click **Run workflow**. Every APK is signed with the key in the `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` repository secrets. Keep a backup of that key: Android won't install an update signed with a different key over the old app.

## Using it

- **Search**: type in the search bar. You get a big **Top result**, then songs, videos, albums, artists and playlists under the exact names the catalog gives them ("Song • artist", "Single • artist"). The chips at the top (All, Songs, Videos, Albums, Artists, Playlists) narrow the results. Tap ⊕ to like a song, follow an artist or save an album or playlist.
- **Play**: tap any song to stream it, or any video to watch it in Mantify's video player (360p) with Mantify's controls. The Song / Video switch changes between the two at the same position.
- **Song radio**: a song or video you play from search starts a queue of about 25 similar songs, each by a different artist, so you discover new musicians. Any song's menu has **Go to song radio** too.
- **Autoplay**: when the queue is about to run out, Mantify adds more similar songs so the music doesn't stop. Turn it off in **Settings > Playback**.
- **Smart Shuffle**: tap the shuffle button twice. Mantify mixes recommendations (marked with a sparkle) into the playlist you're shuffling. Tap again to turn it off and remove them.
- **Artists and albums**: tap an artist's name to open their page: popular songs, discography, videos, playlists they're on and similar artists. **Follow** them and they appear in Your Library.
- **What's New**: the bell at the top shows new songs and albums from the artists you follow. Mantify checks for new releases every 30 minutes while it's open, and tells you when something new comes out.
- **Download**: tap **Download** next to a song. Mantify converts it to a 320 kbps MP3 with its title, artist and cover, saves it to your library and your Downloads folder (you can turn that off in Settings), and, when you're signed in, keeps a copy in your account.
- **Playlists from the catalog**: open a playlist from search and tap **Save** to add it to Your Library without downloading. Its songs stream. Download them one by one or all at once from inside the playlist.
- **Made for you** (on Home): Daily Mix 1–4, each built around one of your favourite artists (some of your songs mixed with similar ones, new every day), and Discover Weekly (30 songs new to you, new every Monday). Tap ⊕ on a mix to keep that day's version as a playlist. **Playlists for you** shows catalog playlists featuring the artists you play most. Mixes appear once you've played, liked or followed a few things.
- **Genres & moods**: Search's **Browse all** tiles (Afrobeats, Chill, Workout…) open the catalog's playlists for that genre or mood. The **Genres & Moods** chip finds them for what you typed.
- **Quick starts**: Mantify looks songs up before you choose them: the top search results while you read them, a song you point at or press, the first songs of a page you open, and the next songs in the queue (several share one lookup). The first time a song is played anywhere, its lookup still takes a few seconds on a slow PC. After that it starts at once, even after a restart.
- **No waiting between songs**: while a song plays, Mantify loads the next two songs (or the next video) in the background, so the next one starts the moment the current one ends.

## Accounts

Sign in from the **Sign in** button with just your email address. There's no password: the first time creates the account, after that the same email signs you straight back in. Accounts are stored in `data/mantify.db` (SQLite). Uploaded songs are in `data/users/`.

Because there's no password, anyone who can reach your Mantify server and knows your email can open your account. Keep the server on your home network.

### Optional: Sign in with Google

1. In Google Cloud Console, create an **OAuth client ID** of type *Web application*.
2. Under **Authorized JavaScript origins**, add `http://localhost:5000` (and `http://localhost:2000` if you use `npm run dev`).
3. Copy `.env.example` to `.env` and set `GOOGLE_CLIENT_ID=` to your client ID, then restart.

A Google button then appears next to the email field. Google and email sign-in with the same address open the same account. Google only allows its button on `localhost` or a real domain name, not on `192.168.x.x` addresses, so on phones use the email sign-in.

## Music player features

- Library with search, sort, filters (Playlists, Artists, Albums, Downloaded), and grid or list view
- Playlists: create, rename, describe, set a cover, reorder, delete; save catalog playlists and albums
- Liked Songs and Downloads
- Queue: play next, add to queue, remove, clear
- Shuffle, Smart Shuffle, repeat all / repeat one
- 10-band equalizer with presets (Bass Boost, Vocal, Afrobeats, Rock…)
- Playback speed (0.5× to 2×) and a sleep timer with fade-out
- Lock-screen and notification controls on phones
- On phones, tap your picture (top left) for What's new, Listening history (by day) and Settings
- Full-screen player with colours taken from the cover art
- Import MP3s that are already on the device
- Keyboard shortcuts on PC (Space, arrow keys, M, S, R; F/K/J/L in the video player)

## Development

```powershell
npm run dev   # API on :5000 + Vite dev server with hot reload on :2000
```

## Troubleshooting

- **"The music service is asking this server to sign in (bot check)"**: the service is limiting this connection, usually after many lookups in a short time. It often clears by itself after a few minutes, and Mantify retries once automatically. For heavy use, export your browser cookies for the service (YouTube) to a `cookies.txt` file (Netscape format) in the `mantify` folder and restart. Mantify uses it automatically.
- **"ffmpeg is missing"**: install it with `winget install Gyan.FFmpeg`, then open a new terminal and restart.
- **Phone can't connect**: check that both devices are on the same Wi-Fi, and allow Node.js through Windows Firewall.

Only download music you have the right to use. Downloading from the catalog may break its Terms of Service.
