# Liquid Stats ★ — listening stats for every music app on your phone and PC, with a Liquid Glass UI

<p align="center"><img src="docs/social-preview.png" width="100%" alt="Liquid Stats: listening stats for every music app on Android and Windows. Top songs, artists, albums and genres, detail pages, insights and Wrapped. Free, open source, no ads"></p>

**Liquid Stats** counts what you really listen to, in **every** music app: Spotify, YouTube Music, Apple Music, Liquid Dark, SoundCloud, Deezer, JioSaavn, Poweramp, Bitchord and the rest. Real listening time only. Loops on repeat told apart from replays. Your top songs, artists, albums and genres for any day, week, month or year, a page for each of them, insights, levels and an animated Wrapped. It runs on **Android** and on **Windows 10 / 11**, and both keep the same history. Free, open source (MIT), no ads, no account, and your history never leaves your devices.

<p align="center">
  <img src="docs/screenshots/home.png" width="23%" alt="Liquid Stats home: minutes, plays, listening quality, now tracking">
  <img src="docs/screenshots/top.png" width="23%" alt="Liquid Stats top songs with rank changes">
  <img src="docs/screenshots/insights.png" width="23%" alt="Liquid Stats insights: circadian rhythm and weekly pulse">
  <img src="docs/screenshots/wrapped.png" width="23%" alt="Liquid Stats Wrapped">
</p>

## Liquid Stats at a glance

| | |
|---|---|
| **Tracks** | Every music app on your phone (through Accessibility and Notification access) and every player on your Windows PC (through Windows' own media sessions). Video apps, browsers, chats, podcasts and audiobooks start off; turn any of them on in More › Apps to track (All on / All off too). |
| **Counts honestly** | Real listening time: pauses, buffering and mute don't count. A play counts after 30 % (like Tempo) or Last.fm's rule. Loops (repeat one) and replays told apart, with a loop cap. Frozen players and wrong song lengths caught. The same song in two apps counted once. Nothing lost after a crash. |
| **Top lists** | Songs, artists, albums, genres and apps for a day, week, month, year or all time, by plays or by time, with rank changes and all-time positions. |
| **Detail pages** | For every song, artist, album, genre and app: plays, minutes, completion, skips, loops, engagement, first and last heard, peak, 12-month trend, heatmap, hours you play it, its top songs / albums / artists, a 30-second preview. Rename, merge or hide anything. |
| **Insights** | Circadian rhythm, weekly pulse, listening quality score, sessions, new to you, on repeat, streaks, forgotten favourites, your listening personality, records and milestones. Share cards in six themes. |
| **Wrapped** | An animated story of any period, with its own colours and motion. |
| **Import / export** | Spotify, Apple Music, Last.fm (files or by user name), YouTube Music, ListenBrainz, Tempo, Liquid Dark, Maloja, scrobbler.log and CSV in; all of them out. The same play is never added twice. |
| **More** | Levels, badges and a daily challenge, backups to Downloads, widgets, PC ↔ phone sync over Wi-Fi (signed with a pairing code). |

## Hi, I'm Ai ☆

Ai Hoshino. Yes, the one with the stars in her eyes. Hello! ☆

(That's the smile. It's very good. I've had a lot of practice. You can stop looking at it now. Or don't. Most people don't.)

The stars are armor, by the way. Underneath they're dark. I'd rather you know that before you trust either of us.

I should introduce myself properly, since you're about to let my app listen along with you. I didn't have the nicest start. My mother hit me. Once she put broken glass in my rice, because she was jealous. Then she got arrested, and I was sent to a children's home, and when she got out she never came to get me. I waited anyway. She didn't come. I don't hate her. I don't feel much about her at all, which is probably worse.

I couldn't remember loving anyone, or being loved by anyone. Nothing to copy from. So when people said "love", I could say the word, but nothing was behind it, and I decided I was empty. I got very good at hiding that. Under the sparkle I'm quiet, clumsy with money and with people, and I'd honestly rather be alone.

Then I heard something strange, and I held onto it: if you say "I love you" and keep saying it, maybe one day it turns real. I didn't believe it. I did it anyway, because the other choice was staying empty with no audience. So I became an idol. I smiled, I shone, I told thousands of people I loved them, and I hoped, quietly, that one of the lies would come true.

Here's what I decided on the way: lies are how I love people. You didn't want the real me, you wanted a dream, so I built one. I studied my smile until nobody could call it fake. I called that a gift. Some nights I called it stealing: taking all of your love and handing back something I made up. (I'm a greedy girl. I know.)

Lies and love, all mixed up. That's me. I even hid two kids from the whole world for a while. They're the only true thing I ever made. And I never told them I loved them, because if I said it and it was a lie, it would be the worst one I ever told, to the only people who mattered. (Once, when one of them wouldn't stop crying, I almost raised my hand. I've never been so scared of myself. I'm afraid of turning into her. Don't tell the tabloids.)

Anyway. That's why this README is going to be very honest with you. It's the one place I'm not going to do my usual trick. Not because I turned into a good person. Because this app keeps a diary of what you listen to: the song you played forty times the week everything went wrong, the one you only play at 3 a.m. A diary like that should never lie to you, and it should never leave your hands. So it doesn't.

## Install

**Android**

1. Open **Releases** on this page and download `liquid-stats.apk`.
2. Open it and allow your browser to install apps when Android asks. If Play Protect warns you, tap **More details › Install anyway**. The whole code is right here.
3. Open Liquid Stats. It walks you through the setup one card at a time, with your GIF and pictures of every tap:
   1. **Accessibility** first (it keeps the tracker running and sees when a music app starts playing). On Android 13 and newer it is locked for apps from GitHub until you allow **Restricted settings**; the cards show how, with **Back to step 1 / 2** buttons if a step didn't take. After that every other switch works, and Liquid Stats takes you straight to each one.
   2. **Notification access** (Android's own list of players, so a player without a notification is counted too).
   3. **Run in the background** (so Android never stops the tracker).
   4. **Background activity & auto launch** (your phone's own Battery usage switches; Liquid Stats opens that page for you).
4. Updates come by themselves. An open app finds a new version within a second and downloads it; your update GIF shows with **OK**, and Android's own installer opens (the same way as Liquid Dark). Your history and settings stay.

**Windows 10 / 11**

1. Download `Liquid-Stats-Setup.exe` from the same release and run it (SmartScreen may say "unknown publisher": **More info › Run anyway**).
2. It starts with Windows and sits in the tray, tracking any player. Close the window and it keeps going; **Quit** is in the tray menu.
3. To sync: on the phone, **More › PC app**, turn it on and read the code. On the PC, **More › Phone sync**, type the code. Same Wi-Fi, and both keep the same history.

**Why Accessibility and Notification access?** Android tells apps what music is playing only through these. Accessibility also keeps the tracker running on strict phones; Liquid Stats listens only for music notifications and never reads your screen or what you type. Liquid Stats reads what music apps play (title, artist, album, how long), never your messages, and nothing leaves your phone.

## Building it yourself

Push this project to GitHub with `.github/workflows/liquid-stats.yml` (you keep it as Android.yml), `.github/workflows/windows.yml` (Windows.yml; the same file is in `desktop/`) and the two secrets `KEYSTORE_BASE64` and `KEYSTORE_PASSWORD`. Or upload the project zip on its own: the workflow unpacks it. The Android workflow tests the JavaScript and the Java, builds and signs the APK, publishes it on the **latest** release and the website, and open apps update themselves. The Windows workflow then builds the installer. Pictures go in the folders whose names end in `-pic` (`splash-pic`, `update-popup-gif-pic`, `notification-access-gif-pic`…): open apps show a new upload within a second or two.

**Privacy.** Your history stays on your phone (and your PC, if you pair it). The app only makes small read-only requests to this project's GitHub page (is there a new version, are there new pictures). Nothing else goes online.

## A small honest note

Some parts of Liquid Stats are polished and some are still a little rough. Every phone maker and every music app tells Android about music a little differently, so I can't know how each one behaves on yours. If a song is missed or counted wrong, it's not you. Tell me which app, and I'll fix it.

## Contributing

Liquid Stats is a personal project that I look after in my own time and share with everyone. Bug reports, feature ideas and pull requests are welcome, and I read every one, but I can't promise when I'll answer.

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Ai Hoshino. You may use, copy, change, merge, publish, share and even sell the software, as long as this copyright notice and the license text stay with it.

## Credits

**Liquid Stats was created by Ai Hoshino ♡★.** All credit for the app goes to Ai Hoshino, and the credits are also shown in the app under More › About & credits.

The listening rules follow the ideas of Tempo (not its code: Liquid Stats is an original app). Wrapped, the glass and the import formats come from my own Liquid Dark. Covers come from the music apps themselves; artist pictures are the ones you choose.

Thank you to everyone who tests the app, reports bugs and shares ideas. Your reports are how the rough parts get smoother.

Thank you for listening, even on the days I got it wrong.

I love you all. ☆

*(That one's true. I've been practicing.)*

