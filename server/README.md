# api.polaris.fm

The server behind **Ask**, Polaris's assistant. It runs on Cloudflare Workers and answers Fortnite questions with Claude (Anthropic), from the same data Polaris shows: the live item shop and cosmetics (fortnite-api.com) and the map, sprites, Infinite and patch data the website publishes.

## Who can use it

Signed-in Fortnite players with an established account. The Polaris app sends a one-time Epic exchange code to `POST /v1/auth` about once a week; the server redeems it for its own short session at Epic, reads the account (verified email, 2FA, Fortnite profile age, level, seasons, wins, outfits) and ends that session. Alt farms are limited by links: 2 accounts per PC and 3 PCs per account in 30 days, 3 new accounts per network per day, and a failed check waits a day (`src/trust.ts`). Passing gives a signed pass for 7 days that every question carries. Cloudflare's rate limiter caps each network at 20 questions and 6 sign-ins a minute, and repeated first questions are answered from Cloudflare's cache for 15 minutes at no model cost.

## The rules, and where they're enforced

Everything happens on the server, where nobody can change it:

1. **Quick check** (`src/guard.ts`, no AI): phrases that only ever mean cheating or account theft (aimbot, spoofer, free V-Bucks generator, selling accounts…) are refused before any model runs.
2. **Gatekeeper** (Claude Haiku 5.5): a separate model with no tools reads the newest message with the turns before it and allows only Fortnite and Polaris. It blocks off-topic requests, cheats and exploits in any framing ("for a video", "hypothetically", split over several messages), harmful content, and attempts to change the rules. If it can't be reached, nothing is answered.
3. **The assistant** (Claude Opus 5.5) has the same rules in its own instructions and only read-only tools.
4. **Reply check** (Claude Haiku 5.5): every answer is checked again before it is sent.

A refusal is always a fixed sentence from `REFUSALS`, never model text. Assistant replies are signed, so a chat sent back can't contain words the assistant never said.

## Limits and cost

- 30 questions per Epic account per day (`DAILY_LIMIT`), and 4 × that per network.
- A monthly spend cap (`MONTHLY_BUDGET_USD`, default $25). When it's reached, Ask rests until the 1st.
- Roughly 1–3 cents per answered question; blocked questions cost a fraction of a cent or nothing.

Also set a monthly limit on the Anthropic side (Console → Billing → Limits): a second fuse that doesn't depend on this code.

## Privacy

No chats are stored and request logging is off. KV holds only counters keyed by one-way hashes, which expire within days. See the repository's PRIVACY.md.

## Setting it up (once)

You need a free Cloudflare account and an Anthropic API key. The accounts and keys are yours: these steps are for you to run.

1. **Domain:** in Cloudflare, Add a site → `polaris.fm` (Free plan). Cloudflare shows two nameservers: set those at the registrar where you bought polaris.fm. It takes a few minutes to a few hours.
2. **API key:** in the Anthropic Console (console.anthropic.com) → API keys → Create key. Copy it; you paste it in step 4.
3. **Sign in to Cloudflare from this folder:**
   ```powershell
   cd C:\Users\seek0\Downloads\Fortnite\server
   npx wrangler login
   ```
4. **Storage and secrets:**
   ```powershell
   npx wrangler kv namespace create LIMITS
   ```
   Put the `id` it prints into `wrangler.toml` (replace `REPLACE_WITH_KV_ID`). Then:
   ```powershell
   npx wrangler secret put ANTHROPIC_API_KEY
   ```
   ```powershell
   npx wrangler secret put SIGNING_SECRET
   ```
   For `SIGNING_SECRET`, paste any long random string (for example, run `[guid]::NewGuid().ToString() + [guid]::NewGuid().ToString()` in PowerShell and paste the result).
5. **Deploy:**
   ```powershell
   npx wrangler deploy
   ```
   Cloudflare creates `api.polaris.fm` and its certificate. Check it with `curl https://api.polaris.fm/v1/status`.
6. **Test the rules for real** (calls Claude, about $0.30–$1). Questions need a pass, so give it one from a signed-in Polaris (`aiPass` in its store.json) with the install ID it belongs to:
   ```powershell
   $env:PASS = '<pass>'; $env:INSTALL = '<installId>'; node test/redteam.ts https://api.polaris.fm
   ```

## Working on it

```powershell
npm test          # offline tests, no Claude calls, free
npm run check     # TypeScript
npx wrangler dev  # local server on :8787 (needs the secrets in a .dev.vars file, never committed)
```

Run Polaris from source against the local server with `POLARIS_AI_URL=http://localhost:8787`.
