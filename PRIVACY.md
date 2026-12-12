# Privacy

Polaris has no account system, no analytics and no ads. Everything it knows about you stays on your PC, in `%APPDATA%\polaris-fortnite`. Its one server, `api.polaris.fm`, exists only for Ask (the assistant) and hears from your PC only when you send a question.

## What it reads on your PC

- **Your Fortnite install**, read-only: map, loot, sprite, Infinite and patch data come straight from the game files. Polaris finds the game through the Windows uninstall entries, the Epic launcher's install list, or the usual Epic Games folders on each drive. It never changes a game file and never reads anything while the game is running.
- **Nothing else.** It doesn't look at your other files, browser, Discord or anything outside its own folders and the game.

## Who it talks to

Every request goes straight from your PC to one of these. Requests carry a `Polaris/<version>` user agent, and nothing that identifies you except where the table says so.

| Server | What for | What it learns about you |
|---|---|---|
| `fortnite-api.com` | Item shop, cosmetics, news, the game's current encryption keys, cosmetic images | Nothing beyond your IP address |
| `fortnite-api.com` (stats) | Player stats, only when you look someone up | The name you searched, and your own free Fortnite-API key |
| `*.epicgames.com`: account, Fortnite and catalog services | Only after you connect your Epic account: sign-in, reading your profiles, today's store prices for your country | Your Epic account, as with any Fortnite client |
| `download.epicgames.com` | Older seasons' game data that the installed game streams on demand | Nothing beyond your IP address |
| `api.github.com`, `github.com` | Checking for and downloading Polaris updates; on the first game read, the open-source Oodle and zlib libraries the game-file reader needs | Nothing beyond your IP address |
| `fortnitecentral.com` | The current Fortnite type mappings, needed to read the game files | Nothing beyond your IP address |
| `api.polaris.fm` | Ask, only when you use it (see below) | Your question and the chat so far, the page you have open, a random install ID, your IP address, and once a week a one-time Epic code to confirm your account |

Links you click (Epic's patch notes, the code-redeem page, this repository) open in your own browser.

## Your Epic account

Connecting is optional; everything except the account page, owned marks and the locker features works without it.

- **What it reads:** your locker, styles, quests, sprites, level and career, V-Bucks balance, purchase and gift history, and account country (for store prices).
- **Where that goes:** it is saved in `%APPDATA%\polaris-fortnite\epic`, so the app opens instantly, and goes nowhere else.
- **Your password:** Polaris never sees it. You sign in on Epic's site, and the sign-in Epic gives this PC is stored encrypted for your Windows user.
- **Disconnect:** in Settings. It revokes the sign-in at Epic and deletes it from your PC. Your password and two-factor settings are untouched either way.

## Ask (the assistant)

Ask answers Fortnite questions. It is off until you type something; nothing is sent in the background.

- **Who can use it:** signed-in Fortnite players with an established account. Once a week, when you use Ask, Polaris sends the server a one-time Epic exchange code (it expires within minutes and is not your sign-in). The server uses it to open its own short session at Epic, reads whether your email is verified and two-factor is on, when your Fortnite profile was made, your account level, seasons played, wins and how many cosmetics you own, then ends that session at Epic. It never sees your password and never keeps your sign-in. From that it decides whether the account is established, and gives the app a pass for a week.
- **What is sent with each question:** the question you type, the earlier messages of that chat (so it can follow along), the name of the Polaris page you have open, the pass, and a random install ID made on your PC. Nothing from your locker, files or game is sent.
- **Who reads it:** `api.polaris.fm` (Polaris's server, run on Cloudflare) passes the chat to Claude, an AI made by Anthropic, which writes the answer. Anthropic handles it under its [commercial terms](https://www.anthropic.com/legal/commercial-terms). To answer, Claude looks things up in Polaris's published game data and fortnite-api.com, and for news, events and rules it can search Epic's own websites (fortnite.com and epicgames.com) through Anthropic's web search; that search is a short query Claude writes about your question, never your account or install ID.
- **What is kept:** no chats, no account details. The server keeps counters for the daily limit and the monthly budget, and which accounts have used which PCs and networks (to stop alt-account farms), all keyed by one-way hashes of your Epic account ID, install ID and IP address. They expire within a month. A question someone just asked may be answered from Cloudflare's cache for up to 15 minutes, keyed by the question alone. Chats live only in the open Ask panel and are gone when you close Polaris.
- **The rules:** Ask only talks about Fortnite and Polaris, and refuses cheats, hacks, exploits, glitches, ban evasion, account selling and free V-Bucks. Each message is checked by a separate model before and after it is answered.
- **Answers can be wrong.** Check prices, dates and stats on Polaris's own pages.

## Share images

Share images are made on your PC and saved in `%APPDATA%\polaris-fortnite\shares`. They are deleted after 7 days. Polaris never uploads them: they go wherever you paste or save them.

## The website

[The website](https://seek0999v2.github.io/Polaris/) runs the app's own pages in your browser. It loads the shop and cosmetics from `fortnite-api.com` and everything else from GitHub Pages. It has no analytics or cookies; your wishlist and sprite ticks stay in your browser's local storage. Ask isn’t on the website: it needs an Epic sign-in, which only the Windows app has.

## Deleting everything

Settings → **Delete my data** removes the whole data folder, Epic sign-in included. Uninstalling asks whether to delete it too.
