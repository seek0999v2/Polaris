# Security

Polaris is a free desktop app that installs without admin rights and can, if you choose, connect to your Epic account. It works fully without signing in; the connection only adds your own locker. Account-stealing malware looks similar from the outside, so this page sets out what Polaris does, how to check the file you downloaded, and how to report a problem.

## Check your download

Every installer since v0.3.4 is built by GitHub Actions from the public source in this repository ([the workflow](.github/workflows/release.yml)). Nothing is built on a personal PC, and anyone can trace the exe back to the exact commit it came from.

**1. The checksum.** Each release lists the SHA-256 of `Polaris-Setup.exe` (in `SHA256SUMS.txt`, and next to the file on the release page). In PowerShell:

```powershell
Get-FileHash .\Polaris-Setup.exe -Algorithm SHA256
```

The hash must match exactly.

**2. The build provenance.** GitHub signs a record of which workflow run, commit and repository produced the file. With the [GitHub CLI](https://cli.github.com):

```powershell
gh attestation verify .\Polaris-Setup.exe --repo seek0999v2/Polaris
```

It passes only for a file GitHub built from this repository.

**3. A second opinion.** Upload the file to [VirusTotal](https://www.virustotal.com), or search for its SHA-256 there.

The installer is not code-signed yet, so Windows SmartScreen warns about it ("Windows protected your PC" → More info → Run anyway). A signature only says who published a file. The checks above say what is inside it and where it came from.

## What Polaris does to keep you safe

- **Signing in is optional.** Everything except your own locker works without it.
- **Your Epic password never reaches Polaris.** Sign-in happens on Epic's own website: you type a short code there, and Epic hands Polaris a sign-in for this PC.
- **The sign-in is encrypted.** It is stored with Windows' data protection for your user account (Electron `safeStorage`). If Windows can't encrypt it, Polaris doesn't keep it at all. **Disconnect** in Settings revokes it on Epic's side.
- **It only reads your account.** Polaris reads your locker, quests, sprites, purchase history and career. It has no code that equips, buys, refunds, gifts or changes anything. One thing to know: the sign-in Epic issues can do whatever the game itself can do. Polaris limiting itself to reading is a choice made in its code, which is all public here.
- **The Epic sign-in goes only to Epic.** It is sent to `*.epicgames.com` addresses fixed in the code, and never to a redirect or another host.
- **Updates are verified.** An update is only downloaded from this repository's GitHub releases, and only runs if its SHA-256 matches the hash GitHub publishes for that file. The check runs after the download and again right before it starts. Nothing installs without your click.
- **The app's pages can't reach your system.**
  - Every page runs isolated from Node.js, with a Content Security Policy that blocks inline and remote scripts.
  - No window can navigate to a website.
  - Every request from a page to the app is refused unless it comes from Polaris's own files.
  - Only `https` links open, and they open in your browser.
- **No telemetry.** Polaris sends no analytics, crash reports or usage data anywhere. [PRIVACY.md](PRIVACY.md) lists every server it talks to and why.
- **Every source is public.** All of Polaris's own code is in this repository, unminified. The game-file reader is built from the open-source [CUE4Parse](https://github.com/FabianFG/CUE4Parse) at a pinned commit ([tools/mapmine/CUE4PARSE_COMMIT](tools/mapmine/CUE4PARSE_COMMIT)).
- **Automated checks.** [CodeQL](.github/workflows/codeql.yml) scans the code on every change. Dependabot watches the dependencies and the build actions, which are pinned to exact commits.

## What it changes on your PC

Everything is for your user only; nothing needs administrator rights.

| What | Where | Why |
|---|---|---|
| The app | `%LOCALAPPDATA%\Programs\Polaris` | Where setup installs it (you can pick another empty folder) |
| Your data | `%APPDATA%\polaris-fortnite` | Settings, wishlist, collection, the encrypted Epic sign-in, data read from your game, a web cache |
| Apps entry | `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Polaris` | So it shows in Windows apps and can be uninstalled from there |
| Shortcuts | Desktop and Start menu | Optional, ticked in setup |
| Start with Windows | `HKCU\...\CurrentVersion\Run` value `Polaris` | Starts in the tray for shop and update alerts. On by default, switch off in Settings |

Uninstalling removes all of it, and asks whether to delete your data too. The program folder is removed by a short script in `%TEMP%` that waits for Polaris to close first, because a running program can't delete itself.

## Reporting a vulnerability

Please report security problems privately through [GitHub's private vulnerability reporting](https://github.com/seek0999v2/Polaris/security/advisories/new) rather than in a public issue. Include what you found, how to reproduce it and the version. You'll get an answer within a few days, and a fixed release as soon as one is ready.

Only the latest release is supported. Polaris updates itself, so a fix reaches everyone quickly.
