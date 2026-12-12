// בונה את dist/worker.js לבנייה של Cloudflare: worker.js, ואחריו תיבת הצוות (inbox.html) והדף עצמו (compass/index.html) כמחרוזות.
// זה אותו מבנה שהועלה ידנית עד עכשיו (worker.js + const INBOX_HTML), ועוד COMPASS_HTML כדי שהדף יתפרסם מכאן ולא מ-GitHub Pages.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const worker = readFileSync(join(here, "worker.js"), "utf8");
const inbox = readFileSync(join(here, "inbox.html"), "utf8");
const install = readFileSync(join(here, "install.html"), "utf8");
const compass = readFileSync(join(here, "..", "..", "compass", "index.html"), "utf8");
if (!compass.includes("<html")) throw new Error("compass/index.html נראה ריק");

mkdirSync(join(here, "dist"), { recursive: true });
const out = worker + "\nconst INBOX_HTML = " + JSON.stringify(inbox) + ";\n" + "const INSTALL_HTML = " + JSON.stringify(install) + ";\n" + "const COMPASS_HTML = " + JSON.stringify(compass) + ";\n";
writeFileSync(join(here, "dist", "worker.js"), out);
console.log(`dist/worker.js: ${out.length} תווים (דף ${compass.length}, תיבה ${inbox.length})`);
