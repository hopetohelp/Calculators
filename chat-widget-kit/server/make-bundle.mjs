// מצרף את תיבת הדואר לקוד השרת: node make-bundle.mjs > bundle.js
import { readFileSync } from "node:fs";
const dir = new URL(".", import.meta.url);
const worker = readFileSync(new URL("worker.js", dir), "utf8");
const inbox = readFileSync(new URL("inbox.html", dir), "utf8");
process.stdout.write(worker + "\nconst INBOX_HTML = " + JSON.stringify(inbox) + ";\n");
