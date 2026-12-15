<p align="center">
  <img src="docs/banner.png" alt="Polaris" width="100%">
</p>

<h1 align="center">Polaris</h1>

<p align="center"><b>The Fortnite companion that reads your game.</b><br>
Live item shop, every cosmetic, the island datamined from your own install, sprites, Infinite, patch notes down to the numbers, and your Epic locker lit up across all of it.</p>

<p align="center">
  <a href="https://github.com/seek0999v2/Polaris/releases/latest/download/Polaris-Setup.exe"><img alt="Download for Windows" src="https://img.shields.io/badge/Download-Polaris--Setup.exe-2cc9e8?style=for-the-badge&logo=windows&logoColor=white&labelColor=0b0e17"></a>
</p>

<p align="center">
  <a href="https://github.com/seek0999v2/Polaris/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/seek0999v2/Polaris?style=flat-square&color=8b5cf6&labelColor=0b0e17"></a>
  <a href="https://github.com/seek0999v2/Polaris/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/seek0999v2/Polaris/total?style=flat-square&color=3fe3c5&labelColor=0b0e17"></a>
  <img alt="No sign-in needed" src="https://img.shields.io/badge/sign--in-not%20needed-b6ff4d?style=flat-square&labelColor=0b0e17">
  <img alt="Windows 10 and 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-7df9ff?style=flat-square&labelColor=0b0e17">
  <a href="https://github.com/seek0999v2/Polaris/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://img.shields.io/github/actions/workflow/status/seek0999v2/Polaris/codeql.yml?branch=main&label=CodeQL&style=flat-square&labelColor=0b0e17"></a>
  <a href="https://github.com/seek0999v2/Polaris/attestations"><img alt="Build provenance" src="https://img.shields.io/badge/build-GitHub%20Actions%20%2B%20provenance-2cc9e8?style=flat-square&logo=githubactions&logoColor=white&labelColor=0b0e17"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-Polaris%201.0-9aa3c7?style=flat-square&labelColor=0b0e17"></a>
</p>

<p align="center"><a href="https://fortnite.polaris.fm/">Website</a> · <a href="#is-it-safe">Is it safe?</a> · <a href="SECURITY.md">Security</a> · <a href="PRIVACY.md">Privacy</a></p>

<br>

Polaris is a free desktop app for Windows. Install it, point it at Fortnite once, and it does the rest: it reads the map, sprite, Infinite and update data straight out of the game files on your PC, pulls the live shop and cosmetics from the web, and re-reads the game on its own after every patch and hotfix. No ads, nothing for sale, no tracking.

**No sign-in needed.** The map, shop, cosmetics, sprites, Infinite and patch changes all work without an account, a login or an email address. Connecting your Epic account is optional and only adds your own locker.

<br>

## Is it safe?

An app that can connect to your Epic account should prove itself, so you don't have to take anyone's word for it:

- **Built in the open.** Every installer is built by [GitHub Actions](.github/workflows/release.yml) from the code in this repository, never on a personal PC. GitHub signs a provenance record tying the exe to the exact commit: `gh attestation verify Polaris-Setup.exe --repo seek0999v2/Polaris`.
- **Checksummed.** Every release lists the SHA-256 of the installer. The app's own updater refuses any download that doesn't match it.
- **No sign-in needed, and your password never reaches Polaris.** Connecting Epic is optional. If you do, you sign in on Epic's own website. Polaris gets a read-only sign-in for this PC, encrypted by Windows, and Disconnect revokes it.
- **Never touches the running game.** No injection, no memory reading. Game files are read from disk only, at the lowest priority while Fortnite is open (best from the lobby, and the automatic update waits out a match).
- **No telemetry.** [PRIVACY.md](PRIVACY.md) lists every server Polaris talks to and why. [SECURITY.md](SECURITY.md) lists everything it changes on your PC, and how to report a problem.

CodeQL scans the code on every change, and Dependabot keeps the dependencies current.

<br>

## What you get

<table>
<tr>
<td width="50%" valign="top">

### The island, datamined
Every chest, vault, NPC, boss, vehicle, sprite chest, ammo box, campfire and zipline, read from the installed game files and drawn with the in-game icons. Guaranteed spawns are solid, chance spawns are dashed with their real odds. Layer presets, deep zoom, measuring, pins, keyboard shortcuts.

</td>
<td width="50%" valign="top">

### Sprites, tracked
Every extractable sprite and variant with its perk, per-level scaling, summon cost, chest odds and this season's unvault schedule. Click a variant once when you have it and twice when it is mastered; connect your Epic account and your mastered sprites fill in on their own.

</td>
</tr>
<tr>
<td colspan="2"><img src="docs/screens/map.png" alt="The map page" width="100%"></td>
</tr>
<tr>
<td width="50%" valign="top">

### Item Shop
Today's shop grouped like in-game: countdown, new and returning badges, last-seen dates, discounts, search and the total V-Bucks for everything. Items you already own carry an Owned chip, or hide them altogether.

</td>
<td width="50%" valign="top">

### Every cosmetic
The full database with styles, intro season and complete shop history. Filters for what was added in the latest update, what sits in the files unreleased, what has never been sold, your wishlist, and what is or is not in your locker.

</td>
</tr>
<tr>
<td><img src="docs/screens/shop.png" alt="The item shop" width="100%"></td>
<td><img src="docs/screens/cosmetics.png" alt="The cosmetics database" width="100%"></td>
</tr>
<tr>
<td width="50%" valign="top">

### Infinite
Pick the level of the Infinite in your lobby and see what it brings: max shield, which Infinite weapons and sprite variants enter the loot pool, how many towers and temples open, real drop odds per source, every Infinite weapon against its Legendary twin.

</td>
<td width="50%" valign="top">

### Updates, down to the numbers
Every patch and hotfix: weapon stat changes per rarity with before and after, storm timings per mode, loot-pool weights, sprite values, new weapons and cosmetics, read from Epic's live hotfix payloads and the game tables instead of patch notes.

</td>
</tr>
<tr>
<td><img src="docs/screens/infinite.png" alt="The Infinite page" width="100%"></td>
<td><img src="docs/screens/updates.png" alt="The updates page" width="100%"></td>
</tr>
<tr>
<td colspan="2"><img src="docs/screens/sprites.png" alt="The sprites page" width="100%"></td>
</tr>
</table>

<br>

## Your Epic account (optional), read-only

You don't need this for anything except your own locker. If you want it, connect once from Settings. Epic's own sign-in page opens, you type a short code, done. Polaris then reads your profile and:

- fills in every sprite variant you have mastered, this season and past ones,
- marks the cosmetics in your locker across the shop, the database and the detail view,
- shows your level, locker size and V-Bucks on the Settings card,
- re-syncs on launch and every few hours.

It never writes to your account. The sign-in is a device token for this PC, encrypted with Windows data protection for your user, and Disconnect revokes it on Epic's side. This uses the same community-documented path every sprite and locker tracker uses, so it sits outside Epic's terms in the same way they do.

<br>

## Your account page

Click your name in the header. Your favourite outfits up top, a Play button that starts Fortnite through the Epic launcher, and your level, Battle Pass, wins, locker and V-Bucks. Below that:

- **Quests**: every active quest with real names and goals read from your game files, chains folded into one row, grouped by Daily, Weekly, Battle Pass, Sidekicks and the rest.
- **Sets**: how close you are to finishing each set, and what you are still missing.
- **Career**: the level you reached each season.
- **Fortnite Wrapped**: your year as a story you tap through, every year back to 2017, with a card to share. Hours, matches, wins and kills come from Epic's own stats for your account, read a whole year at a time so they are exact; season levels, wins and passes from your profile; items and V-Bucks from your purchase records. The snowflake in the header opens it.
- **Locker value**: the V-Bucks you have spent, from Epic's purchase record, and what your real-money bundles and V-Bucks packs cost at today's Epic Games Store prices for your region. Plus where your cosmetics came from and your biggest buys.

The **Showcase** button makes the images people post to show off an account: every outfit in one wall sorted by rarity and series, everything with all its styles unlocked, the rare stuff (old Battle Pass outfits marked with their season, exclusives that were never sold, shop items not seen in 1,000+ days), every set you own in full, and walls of your back blings, pickaxes, gliders and emotes. Each comes full size or phone size for stories.

<p align="center">
  <img src="docs/assets/img/card-outfits.webp" alt="Outfits showcase" width="24%">
  <img src="docs/assets/img/card-styles.webp" alt="Max styles showcase" width="24%">
  <img src="docs/assets/img/card-rare.webp" alt="Rare items showcase" width="24%">
  <img src="docs/assets/img/card-sets.webp" alt="Full sets showcase" width="24%">
</p>

Read-only, like the sync: equip, pin, reroll and claim stay inside Fortnite.

<br>

## Share any page as an image

The Share button in the header turns whatever page you are on into a clean image, with your filters on: today's shop or just what's leaving, the map with the layers you switched on, your sprites grouped by sprite with every variant marked owned, mastered or still to find, an Infinite level, a patch's weapon changes, your quests or seasons, a player's stats. Copy it straight to the clipboard or save it. Images too big for Discord as a PNG are saved as a JPEG under 10 MB and copied as a file, so they paste straight in.

<br>

## It keeps itself current

| What | Where it comes from | How often |
|---|---|---|
| Shop, cosmetics, player stats, build number | fortnite-api.com | Every few minutes in the background |
| Map, sprites, Infinite, updates | Your own Fortnite install, read by Polaris | After every patch and hotfix, never mid-match |
| Your sprites and locker | Your Epic account | On launch and every six hours |
| Polaris itself | GitHub releases | Downloads in the background; a green arrow in the header installs it in one click |

Polaris starts with Windows in the tray (switch it off in Settings), so shop and build alerts arrive without opening it.

Setup finds Fortnite on any drive and runs the first read right there, live, with the log on screen. About a minute and a half on first install, under a minute after that. Each dataset is sanity-checked before it replaces anything, a failed step keeps the previous data, and the copy that shipped with the release is always the floor.

<br>

## Install

1. Download [Polaris-Setup.exe](https://github.com/seek0999v2/Polaris/releases/latest/download/Polaris-Setup.exe) and run it. It installs for your user only, no administrator rights, and appears in Windows apps like anything else.
2. Windows shows a SmartScreen box because the installer is not code-signed yet: **More info**, then **Run anyway**. To check the file first, see [Is it safe?](#is-it-safe).
3. Let setup find Fortnite, keep the game closed for the first read, launch.

Running a newer setup over an existing install updates in place and keeps your data. Windows 10 or 11, 64-bit.

<br>

## Your data

Everything lives in `%APPDATA%\polaris-fortnite`: settings, wishlist, pins, sprite collection, the Epic device token, the data read from your game, and a short-lived cache of web responses. None of it is uploaded: your account data goes only between your PC and Epic, the only thing that goes to Polaris's own server is what you type into Ask, and [PRIVACY.md](PRIVACY.md) lists every server Polaris talks to. Settings has Open data folder and Delete my data, and uninstalling asks whether to remove the folder too.

<br>

## Run from source

```powershell
npm install
npm start
npm test
```

`npm run dist` builds `dist/Polaris-Setup.exe`. The game-file exporter is built separately with the .NET SDK, see [tools/mapmine/README.md](tools/mapmine/README.md); the same pipeline can refresh the bundled `data/` from a shell:

```powershell
node tools/mapmine/pipeline.cjs --game "C:\Program Files\Epic Games\Fortnite" --out data --work tools/mapmine/work
```

<br>

## License

Polaris License 1.0, see [LICENSE](LICENSE): use it and share unmodified copies freely, do not modify or sell it. Bundled third-party components and their licenses are listed in [THIRD-PARTY.txt](THIRD-PARTY.txt).

<sub>Portions of the materials used are trademarks and/or copyrighted works of Epic Games, Inc. All rights reserved by Epic. This material is not official and is not endorsed by Epic. Polaris is free, non-commercial fan content under Epic's <a href="https://www.epicgames.com/site/en-US/fan-art-policy">Fan Content Policy</a>.</sub>
