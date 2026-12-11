# calc.hopetohelp.net worker

Serves `compass/` from GitHub Pages at calc.hopetohelp.net and runs the site chat and accounts:

- `/api/chat/*` – visitor messages, bug reports with a marked spot, screenshots, and `delete` (the visitor removes their own conversation). D1 `calc-chat`.
- `/api/owner/*` and `/inbox` – the owner's inbox. Sign-in is by a one-time link; no secret lives in this repo.
- `/api/account/*` – email + password accounts (PBKDF2), sessions in header `x-session`, synced calculation history, and Google sign-in that switches on when a `GOOGLE_CLIENT_ID` plain-text binding is set. A Google account whose email is already registered must confirm the password once to link.
- `/lib/h2i.js` – the screenshot library, served from this domain so the page loads no third-party script.
- A daily cron (`17 3 * * *`) deletes chat older than 12 months, rate rows older than 2 days and expired sessions.

Tables: messages, images, threads, owner_tokens, rate, claude_notes, users, user_sessions, google_links, calc_history.

`worker.js` is deployed with `inbox.html` appended as `const INBOX_HTML = <json string>;`, with a D1 binding `DB`.
