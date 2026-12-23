# Liquid Stats changes

## 10.0 update: a sharper listener

- **The tracker shows itself on Stats.** When nothing plays, the first card says whether the tracker is on, through which switches (Accessibility, Notification access), and which music apps it follows right now. Off = a red card with a Set up button. While a song plays the card names the app ("Tracking now · Spotify").
- **Updates reach the phone more reliably.** Every start looks for a new version (it was once an hour), a failed download is tried again a minute later (it used to wait until the app was closed and opened), and More › Check for updates shows what the last check found and why a download failed (for example a different signing key).
- **New screenshots** on the website and in the README.
- **The playing song's cover no longer blinks.** The Now card on Stats used to be drawn again every second, so its cover flashed back to the letter placeholder each time. Now only the progress line moves; the card is redrawn only when the song changes, and covers that loaded once show at once.
- **Top, Insights, History and Levels open again.** A code comment had swallowed these pages, so those tabs showed the Stats page.
- **Delete history down to the hour** (More › Delete history): the last hour, the last 24 hours, today, this week, the last 7 days, this month, the last 30 days, this year, any two dates and times, or everything. Each choice shows how many plays it removes and asks first.
- **Smart artists** (More › Smart artists), like Liquid Dark: Smart artist grouping (spellings of one artist are one artist, every artist of a collab or feat. song gets the play), on by default on the phone and now on the PC too.
- **Your own artist pictures:** open an artist › Picture › choose a photo or GIF, or pick a song file and the cover built into it is used (MP3, FLAC, M4A, OGG). On the phone and the PC. Without one, an artist shows the cover of one of their songs.
- **Details from the internet removed:** no more lookups on iTunes or Deezer. Covers come from the music apps, artist pictures from you. The Genres list went with it.
- **Songs are counted even when Android stops the listener.** The tracker now lives as long as the app does (like Liquid Dark's tracker inside its playback service), kept alive by the tracking note, and it finds players three ways: Android's list of players, a music app's notification, and the new Accessibility switch. While something plays its place is saved every 5 seconds, and playing apps are checked every 5 seconds too, so a phone that forgets to say "next song" no longer stops the count.
- **Setup starts with Accessibility** (with screenshots of every tap). Android 13+ locks it for apps from GitHub until "Allow restricted settings"; after that every other switch works and Liquid Stats takes you straight to each one. Notification access comes second.
- **The tracking note is built in:** always on, no switch. Hiding it in Android's settings does not stop the tracking.
- **GIFs as your profile picture:** More › You & look › Add a photo or GIF. A GIF keeps moving (phone and PC).
- **Credits GIF on the PC fixed:** the Windows app read the wrong field of pics.json, so no picture (the credits GIF too) ever showed there.
- **Credits GIF sized like Liquid Dark:** the whole GIF in a dashed frame under the credits, at most 260 px tall, never cropped.
- **Players your phone forgot to announce are still counted.** Some phones (ColorOS / OxygenOS, MIUI, One UI) do not always tell apps when a music player starts. Liquid Stats now also finds the player through its music notification, and checks the list of players about once a minute, so songs are not missed.
- **One listen stays one play.** Many players say "no state" for a moment between songs or while loading; that used to end the play there and split one listen into two. Only a real stop ends it now (on Windows too).
- **The tracker connects once.** After Android stops and restarts it, it no longer listens twice.
- **A debug log you can read.** `adb logcat -s LiquidStats` (or More › About & credits › Copy diagnostics) says which players were found, whether each is tracked, every play saved, whether it counted, and why something was left out (an ad, a podcast, shorter than 5 s, the same song in two apps).
- **New splash** (Ai Hoshino ★), sharper (upscaled 4×). **No app logo for now:** the phone shows Android's plain app icon and the PC the default program icon until a logo is uploaded to `app-logo-pic/`; then both apps get it in the next build. The setup step pictures show the new logo and say Liquid Stats (one still said Liquid Notch).
- **Credits like Liquid Dark:** More › About & credits shows ♥︎★ Ai Hoshino with a red heart and a black star.
- **A new app logo updates both apps:** the phone app and, now, the PC app are rebuilt when you upload a new logo; sending pictures again never rebuilds either.
- **Windows build fixed:** it no longer crashes at the end with "Cannot read properties of null (reading 'channel')" (electron-builder tried to publish to GitHub by itself; the workflow does that). The app icon now really comes from your newest app logo (the workflow looked for the wrong field), and the build never fails over the icon: without an uploaded logo it uses the phone app's icon (it used to stop with "No such file or directory: desktop/build/icon.png").

## 10.0: every music app, counted honestly, on your phone and your PC

- **Tracks every music app** on Android (Notification access) and every player on Windows 10 / 11 (Windows' media sessions), with the same rules on both.
- **Accurate:** real listening time only (pauses, buffering and mute don't count), speed-aware, loops and replays told apart, a loop cap, frozen players and wrong lengths caught, two apps playing the same song counted once, nothing lost after a crash.
- **Top songs, artists, albums, genres and apps** for a day, week, month, year or all time, with rank changes and all-time positions.
- **A page for every song, artist, album, genre and app** with everything Tempo shows and more: plays, time, completion, skips, loops, engagement, first and last heard, peak, trend, heatmap, hours, top lists, preview. Rename, merge or hide.
- **Insights:** circadian rhythm, weekly pulse, quality score, mood mix, sessions, new to you, on repeat, streaks, forgotten favourites, personality, records, milestones, share cards in six themes.
- **Wrapped** for any period, with Liquid Stats' own colours and motion.
- **Import and export** for Spotify, Apple Music, Last.fm, YouTube Music, ListenBrainz, Tempo, Liquid Dark, Maloja, scrobbler.log and CSV.
- **Apps to track** with All on / All off; browsers, YouTube, chats, podcasts and audiobooks start off.
- **Setup like Liquid Dark:** Notification access with Restricted settings and Back buttons, Run in the background, Allow background activity and auto launch, each with your GIF.
- **Updates like Liquid Dark:** found within a second while the app is open, downloaded by themselves, your GIF and OK, Android's installer.
- **Windows app** with sync to the phone (signed with a pairing code), backups, and its own updates.
- Haptics (on / off, strength), levels and badges, backups to Downloads, widgets.
