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

## Windows app

Download **[Mantify-Setup.exe](https://github.com/shofascompany/Mantify/releases/download/desktop/Mantify-Setup.exe)** (also under *Mantify for Windows* on the [Releases](https://github.com/shofascompany/Mantify/releases) page) and open it. It installs by itself, puts an icon on the desktop and in the Start menu, and opens. For Windows 10 and 11, 64-bit. If Windows says *"Windows protected your PC"*, click **More info**, then **Run anyway**: it says that about every new program without a paid certificate.

Nothing else has to be installed: the server, yt-dlp and ffmpeg are inside. Songs you save go to your **Downloads** folder. What the app keeps is in `%APPDATA%\Mantify` and is separate from Mantify in a browser, so log in to have your library in both. New versions come by themselves: Mantify tells you when one is ready, and **Restart and update** puts it in place (or it happens when you close the app). Uninstall it under **Settings > Apps** in Windows.

GitHub builds it whenever app files change on `main` (see [.github/workflows/desktop.yml](.github/workflows/desktop.yml)), or by hand: **Actions > Windows app > Run workflow**. To build it on a PC: `npm run build`, then in the `desktop` folder `npm install` and `npm run dist`; the installer is in `desktop/out`.

## Android app

On your Android phone, download **[Mantify.apk](https://github.com/shofascompany/Mantify/releases/latest/download/Mantify.apk)** (the newest version; older ones are on the [Releases](https://github.com/shofascompany/Mantify/releases) page) and open it to install. The first time, Android asks you to allow installing apps from your browser.

When there is a new version, the app tells you: tap **Update** and it downloads and installs it over the old one, and your music stays. The first time, Android asks you to allow Mantify to install apps. **Settings > Check for updates** looks right away.

The app works on its own, on Wi-Fi or mobile data: no computer and no Mantify server needed. It carries its own engine (yt-dlp with Python and QuickJS, and ffmpeg, from the [youtubedl-android](https://github.com/yausername/youtubedl-android) library), so searching, playing, videos and 320 kbps MP3 downloads all happen on the phone. The first start takes a few seconds while the engine sets itself up, and it keeps yt-dlp up to date by itself. Accounts need a Mantify server, so in the app your library stays on the phone. To use a computer's Mantify server instead, type its address in **Settings > Use a computer instead**.

Music keeps playing with the screen off, and the notification and lock screen have play, pause, next, previous and a seek bar. Songs you download in the app are saved to **Music/Mantify** on the phone.

GitHub builds a new APK whenever app files change on `main` (see [.github/workflows/android.yml](.github/workflows/android.yml)). To build one by hand, open the **Actions** tab, choose **Android APK** and click **Run workflow**. Every APK is signed with the key in the `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` repository secrets. Keep a backup of that key: Android won't install an update signed with a different key over the old app.

## Using it

- **Search**: type in the search bar. You get a big **Top result**, then songs, videos, albums, artists and playlists under the exact names the catalog gives them ("Song • artist", "Single • artist"). The chips at the top (All, Songs, Videos, Albums, Artists, Playlists) narrow the results. Tap ⊕ to like a song, follow an artist or save an album or playlist.
- **Play**: tap any song to stream it, or any video to watch it in Mantify's video player (360p) with Mantify's controls. The Song / Video switch changes between the two at the same position.
- **Song radio**: a song or video you play from search starts a queue of about 25 similar songs, each by a different artist, so you discover new musicians. Any song's menu has **Go to song radio** too.
- **Autoplay**: when the queue is about to run out, Mantify adds more similar songs so the music doesn't stop. Turn it off in **Settings > Playback**.
- **Smart Shuffle**: tap the shuffle button twice. Mantify mixes recommendations (marked with a sparkle) into the playlist you're shuffling. Tap again to turn it off and remove them.
- **DJ**: in the side panel (on phones: tap your picture). Whatever was playing pauses, and you start on the **Decks**. Choose a song and 99 songs with the same vibe line up behind it in the **queue**, with new ones added as they play. Choose another song and a new queue is made; what plays keeps going until the new song is ready.
  - **The queue**: press and hold a song to move it, ✕ takes it out. Songs you've put in order play in that order. (The normal player's queue works the same way.)
  - **Auto DJ**: the button at the top. You stay on the page you're on, and it mixes each song into the next on the beat, with more than 500 transitions: 512 pad mixes (a beat is drummed live from the songs' own kick, snare, hat and voice, and the next song comes in out of it: 8 ways of playing, 16 grooves and 4 endings, see `src/lib/djMoves.js`), and 42 others: seamless ones (*Invisible*, *Layer by layer*, *Cue loop*, *Cue ride*, *Tempo bridge*, *Slow haze*: 16 to 96 beats long, a level rider keeps the sum of both songs equally loud all the way, and the next song's full part begins exactly where the basses change hands), showpieces (*Hook tease*, *Tone play*, *Climb*, *Tempo ride*, *Fake drop*, *Cut up*: tapped and timed on the audio clock; the old song stays underneath for a while after the next one lands on its hook), blends, crossfader moves (chops, transformer, juggle, tease), channel-fader moves (ride, steps, bumps, slam), big moments (drop swap, double drop, build up), effects and record tricks (in *Back and forth* the two songs take turns before the new one stays; *Word match* leaves after a line and comes in on a line with the same word in the next song; the *Match lyrics* button next to the crossfader switches it on). It listens to every song first and finds its tempo, key, hook, tune, clearest note and (from the words) its chorus; it keeps two voices apart, lets the singer finish a line, never does the same move twice in a row, picks the next song by how well it fits (tempo, key, beat, sound, energy and shared words, shown as a percentage) and so the energy of the night rises and falls, changes its choice when a much better one turns up in time, and studies on down the queue while the music plays. A song may come in at its best part instead of its intro, and a light rhythm carries the two through the mix. The old song gets an effect in its last beats, there are effects while both play, and the new song gets one in its first bars. In between, the songs are left alone: only where a new part begins may there be a build or an echo. Songs longer than 10 minutes (15 on a computer with enough memory) are left out: they would fill the memory and make the music stop. The arrow next to it has its settings: how much it does (*Chill*, *Smooth*, *Groove*, *Club*, *Party*, *Wild*, *Extreme*, or *All night*, which goes from warm to extreme and back by itself), when it changes songs, and which transition. Without it you mix by hand; when you do nothing, the next song is fetched in time and comes in before the last one ends. If the next song is late or the connection is gone, the playing song goes back to a good part, so the music never stops.
  - **Sets**: search songs, choose one of over 100 ready-made sets (birthdays, parties, amapiano, seasons, worship…), or type any occasion.
  - **Pads**, **Effects**, **Boost**, **Beats** (next to Decks): marks, loops, rolls, slices, jumps and scratches (of the song itself), 43 effects (up to three at once on each deck) and a beat machine that follows the song. Loops let go by themselves after the number of rounds you choose; rolls stop when you let go of the pad. **Lyrics** shows the words; the button next to a line brings in the next song after it.
  - **On a phone** the DJ page only works sideways: both decks next to each other, and one menu at the top leads to every part. The app turns by itself; in a browser you turn the phone (upright, the page asks you to).
  - **Phones and tablets as DJ controllers**: log in to the same account on both, open the DJ on the device that plays the music, and press **Controllers**. It lists the devices on your account; press *Connect*, and say yes on the other one. The music stays where the DJ is open. The controller works sideways only:
    - **One phone** gets both decks, first the one that is playing. Swipe left or right for the other one. Swipe down from the top for the effects, mixer, boost, beats and Auto DJ, and up from the bottom for the songs, sets and lyrics.
    - **Two phones** get a deck each. The rest comes in from all four sides, and the crossfader is on the phone whose deck is playing. *Swap their decks* is under **Controllers**.
    - **A tablet** connects alone and gets everything at once, with more behind each side.
    - Keep them on the same Wi-Fi: then they are connected directly, and what you touch happens at once. On another network it still works, through your account, with a short delay.
  - **Offline** the DJ plays the songs on the device: downloads, the phone's own music, and songs kept from playing them before. The queue fills itself with those and goes round again when all of them have been heard. New songs line up again when the connection is back.
  - Any song from search, your playlists, your downloads or your phone can go on a deck, and the ⊕ next to a song adds it to a playlist.
  - Keys: space plays, A and B play a deck, M mixes now, the arrows move the crossfader, 1-4 and 7-0 are marks.
  - **What you hear shows in the bar with the waves**: a coloured letter for every transition, effect, loop, filter, booster and sound; hover over it (or tap it) and it opens into the word. The lyrics slide along at the top of the wave, each line where it is sung.
  - **The crossfader** can work in five ways (at the bottom of the mixer): *Smooth*, *Straight*, *Open* (both at full volume in the middle), *Dip* and *Sharp* (for cuts and scratches). The Auto DJ always uses its own.
  - **Switch points**: the dots on a song are where it shifts by itself, on the beat: into the next song (with the transition you choose) or on to another part. Drag them, tap one to change it, or add your own with *Switch point* (while the Auto DJ is off: it chooses them itself). They are kept with the song and work without the Auto DJ too. *Start here* on a deck that waits (a green dot, also to drag) is where that song begins when it comes in.
  - **Boost**: more or less bass, warmth, vocals, treble and loudness, for both decks or each its own, with ready-made settings.
  - **An output for each deck** (the speaker button on a deck, while the Auto DJ is off): the main output, only the left or right side, or another speaker or headphones. Other devices need Chrome or Edge on a computer; phones send everything to one place, so there it's left and right.
  - **Going back** asks first: exit and remember (you find it exactly as it was, for an hour), exit and start afresh next time, or stay.
  - Where the sounds come from: [public/dj-sounds/README.md](public/dj-sounds/README.md).
- **Lyrics**: the microphone button in the player. They follow the song, and tapping a line jumps there. They come from the free library [LRCLIB](https://lrclib.net), which only receives the artist and title. The DJ page looks up the words of the songs on its decks there too.
- **Your devices**: one account plays one song on one device. Open the devices button to move the music, or change the song and volume from any of them.
- **Artists and albums**: tap an artist's name to open their page: popular songs, discography, videos, playlists they're on and similar artists. **Follow** them and they appear in Your Library.
- **What's New**: the bell at the top shows new songs and albums from the artists you follow. Mantify checks for new releases every 30 minutes while it's open, and tells you when something new comes out.
- **Download**: tap **Download** next to a song. Mantify converts it to a 320 kbps MP3 with its title, artist and cover, and saves it to your library and your Downloads folder (you can turn that off in Settings). You need to be logged in to download.
- **Playlists from the catalog**: open a playlist from search and tap **Save** to add it to Your Library without downloading. Its songs stream. Download them one by one or all at once from inside the playlist.
- **Made for you** (on Home): Daily Mix 1–4, each built around one of your favourite artists (some of your songs mixed with similar ones, new every day), and Discover Weekly (30 songs new to you, new every Monday). Tap ⊕ on a mix to keep that day's version as a playlist. **Playlists for you** shows catalog playlists featuring the artists you play most. Mixes appear once you've played, liked or followed a few things.
- **Genres & moods**: Search's **Browse all** tiles (Afrobeats, Chill, Workout…) open the catalog's playlists for that genre or mood. The **Genres & Moods** chip finds them for what you typed.
- **Quick starts**: Mantify looks songs up before you choose them: the top search results while you read them, a song you point at or press, the first songs of a page you open, and the next songs in the queue (several share one lookup). The first time a song is played anywhere, its lookup still takes a few seconds on a slow PC. After that it starts at once, even after a restart.
- **No waiting between songs**: while a song plays, Mantify loads the next two songs (or the next video) in the background, so the next one starts the moment the current one ends.

## Accounts

Accounts live in a free [Supabase](https://supabase.com) project, so one account works on the PC and every phone: log in anywhere with the same email and password (or Google) and you get the same playlists, Liked Songs, Downloads list, profile and one Wrapped that counts what every device played. Downloaded MP3 files stay on the device that downloaded them.

1. Create a Supabase project. In its **SQL Editor**, run `supabase/setup.sql` once.
2. Copy `.env.example` to `.env` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` (the publishable or anon key, never the secret/service_role key), then restart.
3. In Supabase, under **Authentication > Sign In / Providers > Email**, turn off **Confirm email**, so signing up logs straight in.
4. For the Android app, add the same two values as the GitHub repository secrets `SUPABASE_URL` and `SUPABASE_KEY`.

### Optional: Continue with Google

1. In Google Cloud Console, open (or create) an **OAuth client ID** of type *Web application*. Under **Authorized redirect URIs**, add `https://<your-project>.supabase.co/auth/v1/callback`.
2. In Supabase, under **Authentication > Sign In / Providers > Google**, switch it on and paste the client ID and client secret.
3. In Supabase, under **Authentication > URL Configuration > Redirect URLs**, add `com.mantify.app://login-callback` (the Android and Windows apps), `http://localhost:2000/**` and `http://localhost:5000/**`.

The **Continue with Google** button then works on the PC and in the Android and Windows apps (they open your browser and come back to Mantify). Google and email with the same address open the same account.

## Spotify playlists

**Your Library > Bring playlists from another app** rebuilds the playlists you made on Spotify. On [spotify.com/account/privacy](https://www.spotify.com/account/privacy/), request your **Account data** (free accounts too), and choose the .zip it emails you on that page. A .csv with one song per line works as well.

Optional: connecting directly, which also adds new playlists by themselves. Spotify asks for an app of your own first (the owner needs Premium; up to five more people can be added under User Management):

1. On [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard), create an app and choose **Web API**. Under **Redirect URIs** add `mantify-playlists://callback`, `http://127.0.0.1:2000/my-playlists` and `http://127.0.0.1:5000/my-playlists`.
2. Copy its **Client ID** (not the Client secret) into `src/lib/spotify.config.js`, then build again.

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
