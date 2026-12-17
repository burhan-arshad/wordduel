# Admin guide

Open `https://<your-site>/admin/`. Players never need an account; only the admin panel is password protected.

## Signing in
* Username/password come from the `ADMIN_USERNAME` var and the `ADMIN_PASSWORD` secret. Those two values are the login. They are synced into the database on every successful sign-in, so changing the secret simply works (password stored as salted PBKDF2-SHA256). If sign-in is greyed out with a red notice, a secret is missing or too short.
* Sessions are signed (HMAC) HttpOnly, SameSite=Strict cookies valid for 8 hours. Every non-GET admin request also needs the `X-WordDuel-Admin` header (CSRF defence).
* 5 failed sign-ins from one IP lock sign-in for 15 minutes.
* All admin API routes check the session on the server; the page itself contains no secrets.

## Tabs
| Tab | What you can do |
|---|---|
| Overview | totals (matches, completed, active rooms, guest players, feedback), recent matches and admin activity |
| Matches | search by room code/nickname, filter by status, open a match for stats, hint requests, every guess and the chat log |
| Players | nickname, guest reference, matches/wins/losses, best attempts, last activity |
| Feedback | search/filter, mark reviewed or resolved, delete |
| Hints | every hint request ever made (type, text/letter, status, timestamps) |
| Rooms | live rooms; **Inspect** shows phase, connections, attempts, open hint requests (secret words are never shown); **Close** disconnects both players and records an unfinished match as *abandoned* |
| Settings | word length, synonym hint count, letter hint on/off, hint timeout, keyboard layout, sound effects, chat, music, leaderboard, **maintenance mode**, nickname length + blocked words, max active rooms |
| Music | add/rename/enable/disable/remove tracks, manage categories |
| Activity log | admin logins, settings changes, music changes, room closures, feedback moderation |

## Settings behave safely
Changes apply to **new rooms**. A room copies the rules when it is created, so a running match is never altered mid-game. Maintenance mode blocks new rooms and new joins; players already in a room can reconnect.

## Music and copyright
Categories *Pakistani*, *Indian* and *Instrumental* exist. The only bundled tracks are three original synthesized instrumentals. **Pakistani and Indian categories ship empty on purpose** - no commercial songs are bundled. To add music you have the rights to: put the file in `public/music/`, redeploy, then Music -> Add a track with `/music/yourfile.mp3`, or paste an `https://` URL. A licence/permission note is required for every track and is kept in the activity log.

## Music from YouTube (no files to download or upload)

Admin -> Music -> **Add from YouTube**: paste one or many YouTube links (one per line, up to 15 at a time), choose a category (for example Pakistani or Indian) and press *Add YouTube tracks*. Titles are filled in automatically. Accepted links: `youtube.com/watch?v=...`, `youtu.be/...`, `youtube.com/shorts/...`, `youtube.com/embed/...`, `music.youtube.com/...`. Playlists and channels are not supported; paste the individual videos.

How it behaves:
* Players stream the video from YouTube through YouTube's official embedded player; nothing is stored on your Cloudflare account. Play, pause, next and seek are synchronised exactly like the built-in tracks.
* By default the video is hidden and only the audio plays ("Audio only" in the Music panel; each player can untick it to see the video). Note: YouTube's embedded-player guidelines expect the player to be visible, so audio-only is a grey area; it is a per-player choice and you can change the default in `public/js/music.js` (`audioOnly`).
* Audio-only still needs the video to be embeddable. There is no way to play a video whose owner blocked embedding, short of downloading or ripping it, which this project deliberately does not do.
* If a video's owner disabled embedding, it is removed, or YouTube is unreachable, the game shows a notice and skips to the next track automatically (it stops after 3 failures in a row).
* Phones need one tap to start audio the first time ("Tap to enable audio"). Ads can play before a video, as on YouTube itself. Keep the browser tab in the foreground on iPhones.
* Sync is within about a second or two, slightly looser than for the built-in files.
* You remain responsible for what you add; use the official uploads of songs, and remove anything that gets blocked.

### "This YouTube video cannot be played" - what it means
The message now ends with YouTube's own error number:
* **101 / 150** - the video owner (very often a music label) does not allow embedding. Nothing in this game can change that. Use the search above (it only lists embeddable videos), or paste another upload of the song, for example a lyric video or an "audio" upload.
* **100** - the video was removed or is private.
* **153** - YouTube could not verify the website, usually a privacy setting or extension hiding the referrer. Try another browser or turn the extension off.
* **2 / 5** - invalid link or a browser playback error.

Admin -> Music -> **Check YouTube tracks** asks YouTube about every saved video and disables the ones that cannot be embedded.

## Find songs that can be played (search by name)
Admin -> Music -> **Find songs that can be played**: type a song name; the list only contains videos YouTube allows to be embedded, so they play in the game (no error 150). Press Add. Needs a free Google API key, set up once (about 5 minutes):
1. Open https://console.cloud.google.com and create a project (any name).
2. APIs & Services -> Library -> search "YouTube Data API v3" -> Enable.
3. APIs & Services -> Credentials -> Create credentials -> API key. Optionally restrict it to "YouTube Data API v3".
4. Local: put `YOUTUBE_API_KEY=your-key` in `.dev.vars` and restart `wrangler dev`. Live: `npx wrangler secret put YOUTUBE_API_KEY`, then `npx wrangler deploy`.
The key stays on the server and is never sent to players. The free quota allows roughly 100 searches per day (each search costs 100 of 10,000 daily units); adding a song costs nothing. Without the key everything else still works: paste links instead.

## Why there is no "download YouTube as MP3" feature
Downloading songs from YouTube breaks YouTube's terms of service and, for commercial music, copyright law. It is also the usual reason projects get taken down, and Cloudflare Workers cannot run such tools anyway. Use YouTube embeds (the search above lists only embeddable videos) or files you have the right to use.

### If a song still does not start
The Music panel shows a line "Player: ..." for YouTube tracks (starting, playing, paused, error N). If the browser needs a tap to allow sound, the video is shown automatically; tap it once. If the line says an error number, see the list above. Search results are double-checked with YouTube (embeddable, public, not age- or region-restricted) before they are listed.


## Upload an MP3 (your own / licensed files)
Admin -> Music -> **Upload an MP3**: choose the file, optionally set a title and category, tick the box saying you own the file or are licensed to use it, and press *Upload MP3*. It is stored in your R2 bucket and streams to both players; there is no redeploy. Only real MP3 files up to 15 MB are accepted. Removing the track in the Tracks list also deletes the file. Needs the R2 bucket from docs/DEPLOYMENT.md (step 3b); without it the form says storage is not set up.
