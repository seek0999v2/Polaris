# Privacy

Polaris has no account system, no server of its own, no analytics and no ads. Everything it knows about you stays on your PC, in `%APPDATA%\polaris-fortnite`.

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

Links you click (Epic's patch notes, the code-redeem page, this repository) open in your own browser.

## Your Epic account

Connecting is optional; everything except the account page, owned marks and the locker features works without it.

- **What it reads:** your locker, styles, quests, sprites, level and career, V-Bucks balance, purchase and gift history, and account country (for store prices).
- **Where that goes:** it is saved in `%APPDATA%\polaris-fortnite\epic`, so the app opens instantly, and goes nowhere else.
- **Your password:** Polaris never sees it. You sign in on Epic's site, and the sign-in Epic gives this PC is stored encrypted for your Windows user.
- **Disconnect:** in Settings. It revokes the sign-in at Epic and deletes it from your PC. Your password and two-factor settings are untouched either way.

## Share images

Share images are made on your PC and saved in `%APPDATA%\polaris-fortnite\shares`. They are deleted after 7 days. Polaris never uploads them: they go wherever you paste or save them.

## The website

[The website](https://seek0999v2.github.io/Polaris/) runs the app's own pages in your browser. It loads the shop and cosmetics from `fortnite-api.com` and everything else from GitHub Pages. It has no analytics or cookies; your wishlist and sprite ticks stay in your browser's local storage.

## Deleting everything

Settings → **Delete my data** removes the whole data folder, Epic sign-in included. Uninstalling asks whether to delete it too.
