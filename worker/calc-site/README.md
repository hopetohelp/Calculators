# calc.hopetohelp.net worker

Serves `compass/` from GitHub Pages at calc.hopetohelp.net and runs the site chat and accounts:

- `/api/chat/*` – visitor messages, bug reports with a marked spot, screenshots, and `delete` (the visitor removes their own conversation). D1 `calc-chat`.
- `/api/owner/*` and `/inbox` – the team inbox. Sign-in is email + password, and only `OWNER_EMAIL` (the HopeToHelp address) is accepted. The password is set at the first sign-in, only while `owner_auth.setup_until` is in the future; sessions last 180 days, password change drops the other sessions, and sign-in is limited to 10 tries an hour. No secret lives in this repo.
- `/api/account/*` – email + password accounts (PBKDF2), sessions in header `x-session`, synced calculation history, and Google sign-in that switches on when a `GOOGLE_CLIENT_ID` plain-text binding is set. A Google account whose email is already registered must confirm the password once to link.
- `/lib/h2i.js` – the screenshot library, served from this domain so the page loads no third-party script.
- A daily cron (`17 3 * * *`) deletes chat older than 12 months, rate rows older than 2 days and expired sessions.

Tables: messages, images, threads, owner_tokens, owner_auth, rate, claude_notes, users, user_sessions, google_links, calc_scenarios (see scenarios.sql), and calc_history (old automatic history, no longer used).

## Publishing

Every push to `claude/economic-data-files-nu2bak` publishes the Worker through Cloudflare Workers Builds, from this folder (`worker/calc-site`):

- build: `node scripts/shabbat-guard.mjs && node build.mjs`
- deploy: `npx wrangler@4 deploy` (settings in `wrangler.toml`: D1 `DB`, the daily cron, the custom domain; `GOOGLE_CLIENT_ID` stays as set in the dashboard)

`build.mjs` writes `dist/worker.js`: `worker.js`, then `inbox.html` as `const INBOX_HTML`, then `compass/index.html` as `const COMPASS_HTML`, so the page itself is published from here too. Without `COMPASS_HTML` (a manual upload of `worker.js` + `INBOX_HTML`, as before) the Worker still loads the page from GitHub Pages.

Shabbat: `scripts/shabbat-guard.mjs` stops the build from Friday 16:00 to Saturday 20:00, Israel time, so nothing is published then. A push in that window is published by the next push or by running the build again.

The assistant (Claude) reads and answers the chat straight from D1; see `site-kit/chat/assistant/`.
