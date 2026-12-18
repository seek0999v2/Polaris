# Privacy

Polaris has no account system, no analytics and no ads. Everything it knows about you stays on your PC, in `%APPDATA%\polaris-fortnite`, except a giveaway entry, which is kept on Polaris's server only while that giveaway runs (see Giveaways below), and a share link to your locker or sprites, kept only until you delete it (see Share links below). Its one server, `api.polaris.fm`, exists for Ask (the assistant), for signing in with Epic on the website, for giveaways and for share links. The app talks to it only when you send a question, enter a giveaway or make or delete a share link.

## What it reads on your PC

- **Your Fortnite install**, read-only: map, loot, sprite, Infinite and patch data come straight from the game files. Polaris finds the game through the Windows uninstall entries, the Epic launcher's install list, or the usual Epic Games folders on each drive. It never changes a game file and never touches the running game: with Fortnite open it reads the files on disk at the lowest priority, and the automatic update waits until you're out of a match. To tell whether a match is on, it looks at when Fortnite last wrote a replay file (only the file's time).
- **Nothing else.** It doesn't look at your other files, browser, Discord or anything outside its own folders and the game.

## Who it talks to

Every request goes straight from your PC to one of these. Requests carry a `Polaris/<version>` user agent, and nothing that identifies you except where the table says so.

| Server | What for | What it learns about you |
|---|---|---|
| `fortnite-api.com` | Item shop, cosmetics, news, the game's current encryption keys, cosmetic images | Nothing beyond your IP address |
| `fortnite-api.com` (stats) | Player stats, only when you look someone up | The name you searched, and your own free Fortnite-API key |
| `*.epicgames.com`: account, Fortnite and catalog services | Only after you connect your Epic account: sign-in, reading your profiles, your match stats for Fortnite Wrapped, today's store prices for your country | Your Epic account, as with any Fortnite client |
| `download.epicgames.com` | Older seasons' game data that the installed game streams on demand | Nothing beyond your IP address |
| `fortnite.polaris.fm`, `polaris.fm` | Checking for Polaris updates, their size and patch notes, and downloading them | Nothing beyond your IP address |
| `api.github.com`, `github.com` | The same update from Polaris's release page if polaris.fm can't be reached; on the first game read, the open-source Oodle and zlib libraries the game-file reader needs | Nothing beyond your IP address |
| `fortnitecentral.com` | The current Fortnite type mappings, needed to read the game files | Nothing beyond your IP address |
| `api.polaris.fm` | Ask, only when you use it (see below) | Your question and the chat so far, the page you have open, a random install ID, your IP address, and once a week a one-time Epic code to confirm your account |
| `api.polaris.fm` (giveaways) | Only when you enter or leave a giveaway (see below) | The contact you give, a random install ID, your IP address, and a one-time Epic code to confirm your account |

Links you click (Epic's patch notes, the code-redeem page, this repository) open in your own browser.

## Your Epic account

Connecting is optional; everything except the account page, owned marks and the locker features works without it.

- **What it reads:** your locker, styles, quests, sprites, level and career, V-Bucks balance, purchase and gift history, and account country (for store prices). For Fortnite Wrapped it also reads your own match stats from Epic's stats service, about 30 reads (one for each year, plus two for each New Year) when you open Wrapped, kept on your PC for an hour.
- **Where that goes:** it is saved in `%APPDATA%\polaris-fortnite\epic`, so the app opens instantly, and goes nowhere else.
- **Your password:** Polaris never sees it. You sign in on Epic's site, and the sign-in Epic gives this PC is stored encrypted for your Windows user.
- **Disconnect:** in Settings. It revokes the sign-in at Epic and deletes it from your PC. Your password and two-factor settings are untouched either way.

## Ask (the assistant)

Ask answers Fortnite questions. It is off until you type something; nothing is sent in the background.

- **Who can use it:** signed-in Fortnite players with an established account. Once a week, when you use Ask, Polaris sends the server a one-time Epic exchange code (it expires within minutes and is not your sign-in). The server uses it to open its own short session at Epic, reads whether your email is verified and two-factor is on, when your Fortnite profile was made, your account level, seasons played, wins and how many cosmetics you own, then ends that session at Epic. It never sees your password and never keeps your sign-in. From that it decides whether the account is established, and gives the app a pass for a week.
- **What is sent with each question:** the question you type, the earlier messages of that chat (so it can follow along), the name of the Polaris page you have open, the pass, and a random install ID made on your PC. Nothing from your locker, files or game is sent, unless you turn on "Read my Fortnite files" (below).
- **Read my Fortnite files (off unless you turn it on, app only):** Ask can then search the Fortnite install on your PC when Polaris's data doesn't have the answer. Polaris does the reading on your PC, read-only, at the lowest priority (it works while Fortnite is open, and never touches the running game, only files on disk). Only the short results the assistant asked for (matching text from the game, file names, or one item's data) go to the server with that question; the server keeps none of it once the answer is sent, and a half-finished answer waiting for those results is signed, tied to your question and gone within 10 minutes. Nothing else on your PC is read.
- **Players:** the page reads Fortnite's public player counts from Polaris's server (api.polaris.fm), the same for everyone; nothing about you is sent. The totals (players online and in a match) are Epic's official figures from the public Fortnite Data API (no login); the days before December 9, 2026 are fortnite.gg's record of the same figures. Island and mode counts come from Epic's Discovery with Polaris's own Epic login. The server keeps only game-wide numbers: how many play each mode and island, with island names, creators, tags and pictures from Epic's listings.
- **Alerts (app only):** Windows notifications are worked out on your PC from the shop, the sprite calendar and the game files; your alert settings and the list of recent alerts stay in Polaris's settings file on this PC.
- **Match Review (app only):** Polaris reads the replays Fortnite saves on your PC (`%LOCALAPPDATA%\FortniteGame\Saved\Demos`), read-only, after each match has ended: the match events, and the recorded movement of every player in the match and the storm, so it can play the match back. It keeps a small summary of each match, your route in each, and the movement of your 25 most recent matches next to its settings, so it opens fast. Player names come from the replay itself. Nothing about your matches leaves your PC. With Epic connected, the app asks Epic for the display names of the players in a match you open, so it can show who you fought; those names are kept only while the app is open. If you ask for an AI review, that one match is sent to the assistant as numbers and fixed words: your placement and stats, the time, weapon type, nearest named place and rough position of each of your knocks and eliminations, how many players were left as the match went on, and the same numbers for your recent matches. No names, account IDs or replay files are sent, and the server keeps none of it once the review is sent. A review counts as one of your daily questions.
- **Who reads it:** `api.polaris.fm` (Polaris's server, run on Cloudflare) passes the chat to Claude, an AI made by Anthropic, which writes the answer. Anthropic handles it under its [commercial terms](https://www.anthropic.com/legal/commercial-terms). To answer, Claude looks things up in Polaris's published game data and fortnite-api.com, and for news, events and rules it can search Epic's own websites (fortnite.com and epicgames.com) through Anthropic's web search; that search is a short query Claude writes about your question, never your account or install ID.
- **What is kept:** no chats, no account details. The server keeps counters for the daily limit and the monthly budget, and which accounts have used which PCs and networks (to stop alt-account farms), all keyed by one-way hashes of your Epic account ID, install ID and IP address. They expire within a month. A question someone just asked may be answered from Cloudflare's cache for up to 15 minutes, keyed by the question alone. Chats live only in the open Ask panel and are gone when you close Polaris.
- **The rules:** Ask only talks about Fortnite and Polaris, and refuses cheats, hacks, exploits, glitches, ban evasion, account selling and free V-Bucks. Each message is checked by a separate model before and after it is answered.
- **Answers can be wrong.** Check prices, dates and stats on Polaris's own pages.

## Giveaways

Polaris sometimes runs giveaways. Entering is optional and happens in the app only, with your Epic account connected. Each giveaway has its own rules page on fortnite.polaris.fm saying the prize, the dates and how the winner is picked.

- **Who can enter:** one entry per Epic account, from established accounts only (the same check as Ask, see below). You must be 13 or older; under-18s need a parent's or guardian's permission. Entering is free and never needs a purchase or a creator code.
- **What is kept when you enter:** the contact you choose to give (an X handle, an Instagram handle or an email address), encrypted with a key only Polaris's server has, and a one-way code made from your Epic account ID, which stops a second entry from the same account but can't be turned back into the ID. Nothing else from your Epic account is kept: not your ID, name, locker or anything you own. The one-time Epic code is used once to check the account, as for Ask, and that check leaves only the hashed counters described there.
- **Leaving:** you can remove your entry in the app at any time before the draw. It's deleted right away.
- **What it's used for:** drawing the winner and contacting them about the prize. Nothing else: never for marketing, never sold, never shared with anyone. Only the winner's contact is ever decrypted, by the Polaris team, after the draw. Entries are kept on `api.polaris.fm` (run on Cloudflare).
- **When the prize is delivered:** every entry is deleted, the winner's included. The only thing kept is how many people entered.
- **If the winner can't be reached within 14 days of the draw:** their entry is deleted. The giveaway's rules say what happens next: either the prize is drawn again from the other entries (and the same 14 days start over for the new winner), or the giveaway ends with no winner, every entry is deleted, and only the number of entries is kept.
- **At the latest:** every entry deletes itself 120 days after it was made, whatever happens.
- **Contacting you:** only if you win, only through the contact you gave, and only about the prize. Polaris will never ask for your password, a payment or a download to claim a prize.

## Share images

Share images are made on your PC and saved in `%APPDATA%\polaris-fortnite\shares`. They are deleted after 7 days. Polaris never uploads them: they go wherever you paste or save them.

## Share links

**Get a link** in Cosmetics (your locker) or Sprites (your sprite collection) makes a `polaris.fm/l/…` link that opens on fortnite.polaris.fm. Nothing is sent until you press **Create link**.

- **What a locker link holds:** the cosmetics you own, the ones you starred as favourites, a few totals (how many items and outfits, your rarest and oldest outfit), the preview picture shown in the dialog, and your Epic display name only if you leave **Show my Epic name** ticked.
- **What a sprites link holds:** the sprite variants you have, the ones you mastered, your sprite wishlist, a few totals, the preview picture, and your Epic display name only if you leave it ticked.
- **Neither holds:** your account ID, V-Bucks, purchases, stats or anything else from your account.
- **Who can see it:** anyone with the link. Link pages tell search engines not to list them. Sites where you paste it (X, Discord and others) fetch the preview picture and keep their own copy, as they do with any link.
- **Who can make one:** signed-in Fortnite players with an established account, checked the same way as Ask. To stop spam, the server keeps a one-way code made from your account for two days to count links made per day (30 at most); it can't be turned back into your account.
- **Deleting it:** the dialog lists the links you made, each with **Delete**. Only the PC or browser that made a link can delete it: it keeps the link's delete key. A deleted link stops working within a minute; links you don't delete are removed after a year.

## Feedback

**Feedback** in Settings sends what you write to Polaris's server (`api.polaris.fm`). Nothing is sent until you press **Send**.

- **What's kept:** your message, whether you marked it an idea, a bug or something else, the Polaris version you're on, whether it came from the app or the website, and the day. Nothing else: no account, no name, no IP address, no time of day.
- **Limits, to stop spam:** a few messages a minute and 8 a day from each network. To count them, the server keeps a one-way code made from your network's address with a key that changes every day; it can't be turned back into the address, and each day's codes are deleted the next day.
- **Who reads it:** only the developer, with a private key. It's never sold, shared or used for anything else.

## The website

[The website](https://fortnite.polaris.fm/) runs the app's own pages in your browser. It loads the shop and cosmetics from `fortnite-api.com` and everything else from GitHub Pages. It has no analytics or cookies; your wishlist and sprite ticks stay in your browser's local storage.

**Signing in with Epic on the website** is optional. A browser isn't allowed to talk to Epic's account service directly, so `api.polaris.fm` does it on your behalf:

- It asks Epic for a sign-in code, which you approve on Epic's own page. Polaris never sees your password.
- Once you approve, the server opens a session for your account, reads two Fortnite profiles (`athena`: your locker, styles, quests, seasons, passes and sprites; `common_core`: your V-Bucks balance, Fortnite Crew and purchase records), reads your match stats for Fortnite Wrapped from Epic's stats service (about 30 reads, one for each year), ends every session it opened at Epic, and sends the profiles and stats to your browser, which works out your Wrapped and keeps it in local storage. Unlike the app, it doesn't stay signed in: refreshing means signing in again.
- The server keeps none of it: no profile, no stats, no token, no account details. From the same reads it decides whether the account may use Ask, exactly as for the app (see above), which stores only the hashed counters described there.
- Your browser works out your locker with the app's own code and keeps it in its local storage. **Settings → Sign out** removes it; **Clear everything** removes all Polaris data from the browser.

Signing in also turns on Ask on the website, under the same rules and limits as in the app.

## Deleting everything

Settings → **Delete my data** removes the whole data folder, Epic sign-in included. Uninstalling asks whether to delete it too.
