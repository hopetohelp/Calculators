# calc.hopetohelp.net worker

Serves `compass/` from GitHub Pages at calc.hopetohelp.net and runs the site chat:

- `/api/chat/*` – visitor messages, bug reports with a marked spot, screenshots (D1 `calc-chat`).
- `/api/owner/*` and `/inbox` – the owner's inbox. Sign-in is by a one-time link; no secret lives in this repo.

`worker.js` is deployed with `inbox.html` appended as `const INBOX_HTML = <json string>;`, with a D1 binding `DB`.
