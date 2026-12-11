# Polaris

Windows desktop app (Electron) and unofficial companion for Fortnite: live Item Shop, full cosmetics database, player stats, a datamined map, a sprite collection tracker, the Infinite system and a patch-by-patch changelog. Live data comes from [fortnite-api.com](https://fortnite-api.com); map, sprite, Infinite and update data are read from the player's own installed game files by the app itself.

> Portions of the materials used are trademarks and/or copyrighted works of Epic Games, Inc. All rights reserved by Epic. This material is not official and is not endorsed by Epic. Polaris is free, non-commercial fan content under Epic's [Fan Content Policy](https://www.epicgames.com/site/en-US/fan-art-policy).

**Download:** [Polaris-Setup.exe](https://github.com/seek0999v2/Polaris/releases/latest/download/Polaris-Setup.exe), always the latest version. Run it over an existing install to update in place; your data is kept.

## Features
- **Item Shop**: today's shop grouped like in-game, with rotation countdown, NEW / BACK AFTER N DAYS / LAST DAY / discount badges, "last seen" per item, search and filters, total V-Bucks for everything.
- **Cosmetics**: all ~17k cosmetics with search, type, rarity and sort (newest, rarest = longest since in shop, most shop appearances, oldest season), plus source filters: added in the latest update, unreleased (in the files, never sold, not in today's shop), your wishlist, never in shop, in shop today. Detail view shows styles, intro season and full shop history.
- **Wishlist** (the ★ in the header): star any cosmetic; you get a Windows notification the day it returns to the shop. The app keeps running in the system tray so alerts work with the window closed.
- **Player Stats** (from Settings): lifetime or season stats per mode and per input (needs a free Fortnite-API key).
- **Map**: the game's own minimap texture with every marker read from the installed game files: guaranteed and possible chests (with the per-match spawn chance from the game's loot tables), Sprite chests, rare and Infinite chests, vaults, towers, ammo, NPC and boss spawns by name, cars, reboot vans, gas and service stations, vending machines, slurp, launch pads, ziplines, campfires, produce, fishing spots and more, drawn with the in-game icons. Smooth deep zoom, presets (Loot, Sprites, Healing, Mobility, NPCs), a settings panel (marker size, opacity, labels, grid, clustering, inertia), measure tool, pins, keyboard shortcuts.
- **Sprites**: every extractable sprite and variant with perk, per-level scaling, summon cost, Sprite Dust, chest odds, roaming tier and this season's unvault schedule, read from the game files. Tick what you own, star what you want; the collection is stored locally and can be exported or imported as JSON.
- **Updates**: every patch and hotfix, down to the numbers. Weapon stat changes per rarity (before → after, buff/nerf arrows), storm phase timings per mode, loot-pool weights (what left or joined the chests), Sprite values, game values, new weapons, island changes and the new cosmetics of each build, read from Epic's live hotfix payloads and the game files rather than from patch notes. A link opens Epic's own notes for the build.
- **Infinite**: the invasion system read from the game files. Pick an Infinite level 1–10 and see what an invader of that level brings into the lobby: max shield and overshield, which Infinite weapons and Infinite sprite variants enter the loot pool, how many towers and temples open, which POIs can turn Infinite. Real drop odds per source (tower pedestal, Infinite chests, Infinite POI chests, temple vault chests, floor loot) computed from the loot tier and package tables, every Infinite weapon with its stats against the Legendary version, the island with towers, temples, Infinite POIs and their effects, the invasion mechanics (tracking radius, storm split odds per mode, invaders per lobby) and the Infinite Royale rewards track.

## Run from source
```powershell
npm install
npm start
```

## Tests
```powershell
npm test
```

## Build the installer
```powershell
npm run dist
```
`dist/Polaris-Setup-<version>.exe` is Polaris itself in setup mode: a self-extracting exe that opens the Polaris-styled setup window (install location, shortcuts, license and disclaimer, progress, launch). It installs per user into `%LOCALAPPDATA%\Programs\Polaris`, no admin rights, and registers in Windows apps. Uninstalling from Windows apps runs the installed exe with `--uninstall`, which shows the same window and asks whether to also delete your data. Running a newer setup over an existing install updates in place and keeps your data. The self-contained exporter (`tools/mapmine/publish`, built as described in [tools/mapmine/README.md](tools/mapmine/README.md)) and the pipeline scripts ship under `resources/mapmine`. Run with `--setup` from source to see the setup window; set `POLARIS_SETUP_TEST=<folder>` to install into a scratch folder with a separate registry key.

## What updates by itself
Live from fortnite-api.com, refreshed every launch and every few minutes in the tray:
- Item shop, shop history, last-seen and prices
- Cosmetics database, including the "added in latest update" and "unreleased" filters
- Player stats, the current game build number, wishlist alerts

Read from the player's own Fortnite install by Polaris itself (`src/main/datamine.cjs` running `tools/mapmine/pipeline.cjs` with the bundled exporter):
- Map markers, the Sprites dataset, the Infinite dataset and the Updates changelog, plus any new sprite or weapon icons

The setup window finds the Fortnite folder (uninstall registry, Epic launcher records, then the usual folders on every drive), lets you pick it by hand, and after installing runs the first read right there, live, with the log on screen (skipped when the data on the PC already matches the installed build). Settings can change the folder later. Every five minutes Polaris looks at the installed build number and the game's cached hotfix payload; when either moves it waits for the game files to settle, makes sure Fortnite is not running, and re-reads the game at below-normal priority (about five minutes on a desktop). Each step of the result is sanity-checked before it replaces the previous data, failed steps keep the old data, and the copy bundled with the release is always the floor. Keys come from fortnite-api.com and type mappings from fortnitecentral.com; when the mappings host is unreachable the bundled mappings are used. Results live in `%APPDATA%\polaris-fortnite\mined\current`.

Polaris checks GitHub for a newer release every hour, downloads the installer in the background (Settings can turn that off), and lights up a green arrow in the header. One click runs the installer, which updates in place and restarts the app.

Run the same pipeline from a shell to refresh the bundled `data/` before a release:
```powershell
node tools/mapmine/pipeline.cjs --game "C:\Program Files\Epic Games\Fortnite" --out data --work tools/mapmine/work
npm test
```

## Your data
Everything Polaris stores lives in `%APPDATA%\polaris-fortnite` (settings, API key, wishlist, map pins, sprite collection, a short-lived API cache). Nothing is uploaded. Settings has "Open data folder" and "Delete my data" buttons.

## License
Polaris License 1.0, see [LICENSE](LICENSE): use it and share unmodified copies freely, do not modify or sell it. Bundled third-party components and their licenses are listed in [THIRD-PARTY.txt](THIRD-PARTY.txt).
