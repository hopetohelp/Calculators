// calc.hopetohelp.net — מגיש את האתר מ-GitHub Pages, ומפעיל את הצ׳אט עם צוות האתר (D1: calc-chat).
const ORIGIN = "https://hopetohelp.github.io/Calculators/compass/";
const ALLOWED = new Set(["https://calc.hopetohelp.net", "https://hopetohelp.github.io"]);
const MAX_TEXT = 4000, MAX_IMG = 1500000, PER_HOUR = 40;
// המייל היחיד שנכנס לתיבת הצ׳אט של הצוות. אפשר לשנות דרך משתנה OWNER_EMAIL ב-Worker.
const OWNER_EMAIL = "hopetohelp.il@gmail.com", OWNER_DAYS = 180;

const now = () => new Date().toISOString();
const H2I_SRC = "https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js";

async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function randHex(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, "0")).join(""); }
function cors(origin) {
  const h = { "access-control-allow-headers": "content-type, authorization, x-session", "access-control-allow-methods": "GET, POST, OPTIONS", "vary": "origin" };
  if (origin && ALLOWED.has(origin)) h["access-control-allow-origin"] = origin;
  return h;
}
function json(data, status, origin) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors(origin) } });
}
function bearer(req) { return (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim(); }
async function body(req) { try { return await req.json(); } catch (e) { return null; } }
function cleanText(t) { return typeof t === "string" ? t.replace(/\r\n?/g, "\n").trim().slice(0, MAX_TEXT) : ""; }
function cleanObj(o, max) {
  if (!o || typeof o !== "object") return null;
  const out = {};
  for (const [k, v] of Object.entries(o).slice(0, 20)) {
    if (typeof v === "number" && isFinite(v)) out[k.slice(0, 30)] = v;
    else if (typeof v === "string") out[k.slice(0, 30)] = v.slice(0, 300);
  }
  const s = JSON.stringify(out);
  return s.length > (max || 3000) ? null : s;
}
// גולש מחובר לחשבון: השיחה שלו שייכת לחשבון, ולכן מסתנכרנת בין המכשירים
async function userOf(env, token) {
  if (typeof token !== "string" || !/^[a-f0-9]{48,80}$/.test(token)) return null;
  const row = await env.DB.prepare("SELECT u.id, u.email, u.google_sub, u.pass FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires_at > ?").bind(await sha256("session:" + token), now()).first();
  return row || null;
}
async function userParticipant(id) { return sha256("user:" + id); }
async function participantFor(env, req, key) {
  const u = await userOf(env, req.headers.get("x-session") || "");
  if (u) return userParticipant(u.id);
  return visitorOf(key);
}
async function visitorOf(key) {
  if (typeof key !== "string" || !/^[a-f0-9]{32,64}$/.test(key)) return null;
  return await sha256("visitor:" + key);
}
async function ownerOk(env, req) {
  const t = bearer(req);
  if (!/^[a-f0-9]{40,80}$/.test(t)) return false;
  const row = await env.DB.prepare("SELECT 1 AS x FROM owner_tokens WHERE hash = ? AND kind = 'session' AND (expires_at IS NULL OR expires_at > ?)").bind(await sha256("owner:" + t), now()).first();
  return !!row;
}
async function limited(env, req) {
  const ip = await sha256("ip:" + (req.headers.get("cf-connecting-ip") || "?"));
  const hour = now().slice(0, 13);
  const r = await env.DB.prepare("INSERT INTO rate (ip, hour, n) VALUES (?, ?, 1) ON CONFLICT(ip, hour) DO UPDATE SET n = n + 1 RETURNING n").bind(ip, hour).first();
  return r && r.n > PER_HOUR;
}
function decodeImage(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const bin = atob(m[2]);
  if (bin.length > MAX_IMG) return "big";
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime: m[1], bytes };
}
async function threadMessages(env, participant, since) {
  const { results } = await env.DB.prepare("SELECT id, author, kind, text, point, page, image_id, via, created_at FROM messages WHERE participant = ? AND id > ? ORDER BY id LIMIT 500").bind(participant, since || 0).all();
  return (results || []).map((m) => ({ ...m, point: m.point ? JSON.parse(m.point) : null, page: m.page ? JSON.parse(m.page) : null }));
}

// ---------- חשבונות גולשים: מייל וסיסמה, כניסה עם גוגל, תרחישים שמורים במחשבון ----------
const PBKDF2_ITER = 100000, SESSION_DAYS = 180, SCENARIO_SLOTS = 10;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
function b64u(bytes) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function unb64u(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
async function pbkdf2(password, salt, iter) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, k, 256));
}
async function hashPassword(password) {
  const salt = new Uint8Array(16); crypto.getRandomValues(salt);
  return "pbkdf2$" + PBKDF2_ITER + "$" + b64u(salt) + "$" + b64u(await pbkdf2(password, salt, PBKDF2_ITER));
}
async function checkPassword(password, stored) {
  if (typeof stored !== "string" || typeof password !== "string") return false;
  const [kind, iter, salt, hash] = stored.split("$");
  if (kind !== "pbkdf2") return false;
  const got = await pbkdf2(password, unb64u(salt), Number(iter)), want = unb64u(hash);
  if (got.length !== want.length) return false;
  let d = 0; for (let i = 0; i < got.length; i++) d |= got[i] ^ want[i];
  return d === 0;
}
function cleanEmail(e) { e = typeof e === "string" ? e.trim().toLowerCase() : ""; return EMAIL_RE.test(e) ? e : null; }
function okPassword(p) { return typeof p === "string" && p.length >= 8 && p.length <= 200; }
async function tooMany(env, req, what, max) {
  const ip = await sha256("ip:" + what + ":" + (req.headers.get("cf-connecting-ip") || "?"));
  const r = await env.DB.prepare("INSERT INTO rate (ip, hour, n) VALUES (?, ?, 1) ON CONFLICT(ip, hour) DO UPDATE SET n = n + 1 RETURNING n").bind(ip, now().slice(0, 13)).first();
  return r && r.n > max;
}
async function newSession(env, userId) {
  const token = randHex(32), t = Date.now();
  await env.DB.prepare("INSERT INTO user_sessions (hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)").bind(await sha256("session:" + token), userId, new Date(t).toISOString(), new Date(t + SESSION_DAYS * 86400000).toISOString()).run();
  return token;
}
// שיחה שהתחילה לפני הכניסה עוברת לחשבון
async function adoptChat(env, key, userId) {
  const from = await visitorOf(key);
  if (!from) return;
  const to = await userParticipant(userId), at = now();
  await env.DB.batch([
    env.DB.prepare("UPDATE messages SET participant = ? WHERE participant = ?").bind(to, from),
    env.DB.prepare("UPDATE images SET participant = ? WHERE participant = ?").bind(to, from),
    env.DB.prepare("DELETE FROM threads WHERE participant = ?").bind(from),
    env.DB.prepare("DELETE FROM claude_notes WHERE participant = ?").bind(from),
    env.DB.prepare("INSERT INTO threads (participant, created_at, updated_at, status) SELECT ?, ?, ?, 'open' WHERE EXISTS (SELECT 1 FROM messages WHERE participant = ?) ON CONFLICT(participant) DO UPDATE SET updated_at = excluded.updated_at").bind(to, at, at, to),
  ]);
}
async function signedIn(env, userId, b, origin, extra) {
  if (b && b.key) { try { await adoptChat(env, b.key, userId); } catch (e) {} }
  const u = await env.DB.prepare("SELECT email, google_sub, pass FROM users WHERE id = ?").bind(userId).first();
  return json({ ok: true, token: await newSession(env, userId), user: { email: u.email, google: !!u.google_sub, password: !!u.pass }, ...(extra || {}) }, 200, origin);
}
// אימות טוקן של גוגל (Sign in with Google) מול המפתחות הציבוריים של גוגל
let googleKeys = null, googleKeysAt = 0;
async function verifyGoogle(env, credential) {
  const aud = env.GOOGLE_CLIENT_ID;
  if (!aud || typeof credential !== "string") return null;
  const parts = credential.split(".");
  if (parts.length !== 3) return null;
  const head = JSON.parse(new TextDecoder().decode(unb64u(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(unb64u(parts[1])));
  if (head.alg !== "RS256") return null;
  if (!googleKeys || Date.now() - googleKeysAt > 3600000) {
    const r = await fetch("https://www.googleapis.com/oauth2/v3/certs", { cf: { cacheTtl: 3600 } });
    googleKeys = (await r.json()).keys || []; googleKeysAt = Date.now();
  }
  const jwk = googleKeys.find((k) => k.kid === head.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64u(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) return null;
  if (claims.aud !== aud) return null;
  if (claims.iss !== "accounts.google.com" && claims.iss !== "https://accounts.google.com") return null;
  if (!claims.exp || claims.exp * 1000 < Date.now()) return null;
  if (!claims.sub || !claims.email || claims.email_verified !== true) return null;
  return { sub: String(claims.sub), email: String(claims.email).toLowerCase() };
}
function cleanScenario(o) {
  if (!o || typeof o !== "object") return null;
  const name = cleanText(o.name).replace(/\s+/g, " ").slice(0, 60);
  const inputs = cleanState(o.inputs);
  const engine = Number(o.engine);
  if (!name || !inputs || !(Number.isInteger(engine) && engine > 0 && engine < 1000)) return null;
  return { name, inputs, engine };
}
async function scenarioList(env, userId) {
  const { results } = await env.DB.prepare("SELECT slot, name, inputs, engine, updated_at FROM calc_scenarios WHERE user_id = ? ORDER BY slot").bind(userId).all();
  return (results || []).map((r) => ({ ...r, inputs: JSON.parse(r.inputs) }));
}
async function freeSlot(env, userId) {
  const { results } = await env.DB.prepare("SELECT slot FROM calc_scenarios WHERE user_id = ?").bind(userId).all();
  const used = new Set((results || []).map((r) => r.slot));
  for (let i = 1; i <= SCENARIO_SLOTS; i++) if (!used.has(i)) return i;
  return 0;
}
function cleanState(o) {
  if (!o || typeof o !== "object") return null;
  const s = JSON.stringify(o);
  return s.length > 4000 ? null : s;
}
async function account(req, env, p, origin) {
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405, origin);
  const b = (await body(req)) || {};
  if (p === "/api/account/config") return json({ ok: true, google_client_id: env.GOOGLE_CLIENT_ID || null }, 200, origin);

  if (p === "/api/account/register") {
    const email = cleanEmail(b.email);
    if (!email) return json({ ok: false, error: "email" }, 400, origin);
    if (!okPassword(b.password)) return json({ ok: false, error: "password" }, 400, origin);
    if (await tooMany(env, req, "register", 10)) return json({ ok: false, error: "rate" }, 429, origin);
    const exists = await env.DB.prepare("SELECT id, pass FROM users WHERE email = ?").bind(email).first();
    if (exists) return json({ ok: false, error: "exists" }, 409, origin);
    const r = await env.DB.prepare("INSERT INTO users (email, pass, created_at) VALUES (?, ?, ?) RETURNING id").bind(email, await hashPassword(b.password), now()).first();
    return signedIn(env, r.id, b, origin);
  }
  if (p === "/api/account/login") {
    const email = cleanEmail(b.email);
    if (!email || typeof b.password !== "string") return json({ ok: false, error: "wrong" }, 400, origin);
    if (await tooMany(env, req, "login", 20) || await tooMany(env, req, "login-" + email, 10)) return json({ ok: false, error: "rate" }, 429, origin);
    const u = await env.DB.prepare("SELECT id, pass FROM users WHERE email = ?").bind(email).first();
    if (!u || !u.pass || !(await checkPassword(b.password, u.pass))) return json({ ok: false, error: u && !u.pass ? "google_only" : "wrong" }, 401, origin);
    return signedIn(env, u.id, b, origin);
  }
  if (p === "/api/account/google") {
    if (await tooMany(env, req, "google", 30)) return json({ ok: false, error: "rate" }, 429, origin);
    const g = await verifyGoogle(env, b.credential);
    if (!g) return json({ ok: false, error: env.GOOGLE_CLIENT_ID ? "google" : "google_off" }, 401, origin);
    let u = await env.DB.prepare("SELECT id FROM users WHERE google_sub = ?").bind(g.sub).first();
    if (u) return signedIn(env, u.id, b, origin);
    const byMail = await env.DB.prepare("SELECT id, pass FROM users WHERE email = ?").bind(g.email).first();
    if (byMail && byMail.pass) {
      // המייל כבר רשום עם סיסמה: מבקשים את הסיסמה פעם אחת כדי לחבר את גוגל
      const link = randHex(24);
      await env.DB.prepare("INSERT INTO google_links (hash, user_id, sub, expires_at) VALUES (?, ?, ?, ?)").bind(await sha256("glink:" + link), byMail.id, g.sub, new Date(Date.now() + 15 * 60000).toISOString()).run();
      return json({ ok: false, error: "need_password", link, email: g.email }, 200, origin);
    }
    if (byMail) { await env.DB.prepare("UPDATE users SET google_sub = ? WHERE id = ?").bind(g.sub, byMail.id).run(); return signedIn(env, byMail.id, b, origin); }
    const r = await env.DB.prepare("INSERT INTO users (email, google_sub, created_at) VALUES (?, ?, ?) RETURNING id").bind(g.email, g.sub, now()).first();
    return signedIn(env, r.id, b, origin);
  }
  if (p === "/api/account/google-link") {
    if (await tooMany(env, req, "glink", 10)) return json({ ok: false, error: "rate" }, 429, origin);
    const h = await sha256("glink:" + (typeof b.link === "string" ? b.link : ""));
    const l = await env.DB.prepare("SELECT user_id, sub FROM google_links WHERE hash = ? AND expires_at > ?").bind(h, now()).first();
    if (!l) return json({ ok: false, error: "expired" }, 400, origin);
    const u = await env.DB.prepare("SELECT id, pass FROM users WHERE id = ?").bind(l.user_id).first();
    if (!u || !(await checkPassword(b.password, u.pass))) return json({ ok: false, error: "wrong" }, 401, origin);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET google_sub = ? WHERE id = ?").bind(l.sub, u.id),
      env.DB.prepare("DELETE FROM google_links WHERE hash = ?").bind(h),
    ]);
    return signedIn(env, u.id, b, origin, { linked: true });
  }

  // מכאן והלאה: רק למחוברים
  const token = req.headers.get("x-session") || "";
  const u = await userOf(env, token);
  if (!u) return json({ ok: false, error: "auth" }, 401, origin);
  if (p === "/api/account/me") return json({ ok: true, user: { email: u.email, google: !!u.google_sub, password: !!u.pass } }, 200, origin);
  if (p === "/api/account/logout") {
    await env.DB.prepare("DELETE FROM user_sessions WHERE hash = ?").bind(await sha256("session:" + token)).run();
    return json({ ok: true }, 200, origin);
  }
  if (p === "/api/account/password") {
    if (!okPassword(b.new_password)) return json({ ok: false, error: "password" }, 400, origin);
    if (u.pass && !(await checkPassword(b.password, u.pass))) return json({ ok: false, error: "wrong" }, 401, origin);
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET pass = ? WHERE id = ?").bind(await hashPassword(b.new_password), u.id),
      env.DB.prepare("DELETE FROM user_sessions WHERE user_id = ? AND hash <> ?").bind(u.id, await sha256("session:" + token)),
    ]);
    return json({ ok: true }, 200, origin);
  }
  if (p === "/api/account/delete") {
    if (u.pass && !(await checkPassword(b.password, u.pass))) return json({ ok: false, error: "wrong" }, 401, origin);
    const part = await userParticipant(u.id);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM calc_history WHERE user_id = ?").bind(u.id),
      env.DB.prepare("DELETE FROM calc_scenarios WHERE user_id = ?").bind(u.id),
      env.DB.prepare("DELETE FROM user_sessions WHERE user_id = ?").bind(u.id),
      env.DB.prepare("DELETE FROM google_links WHERE user_id = ?").bind(u.id),
      env.DB.prepare("DELETE FROM messages WHERE participant = ?").bind(part),
      env.DB.prepare("DELETE FROM images WHERE participant = ?").bind(part),
      env.DB.prepare("DELETE FROM threads WHERE participant = ?").bind(part),
      env.DB.prepare("DELETE FROM claude_notes WHERE participant = ?").bind(part),
      env.DB.prepare("DELETE FROM users WHERE id = ?").bind(u.id),
    ]);
    return json({ ok: true }, 200, origin);
  }
  // תרחישים שמורים: רק נתוני הבסיס של החישוב (סכומים, תקופות), עד 10 לכל חשבון.
  // החישוב עצמו לא נשמר: הדפדפן מחשב מחדש בכל פתיחה, לפי גרסת המנוע שנשמרה לידו.
  if (p === "/api/account/scenarios") return json({ ok: true, items: await scenarioList(env, u.id), max: SCENARIO_SLOTS }, 200, origin);
  if (p === "/api/account/scenarios/save") {
    const it = cleanScenario(b);
    if (!it) return json({ ok: false, error: "bad" }, 400, origin);
    let slot = Number(b.slot);
    if (!(Number.isInteger(slot) && slot >= 1 && slot <= SCENARIO_SLOTS)) {
      slot = await freeSlot(env, u.id);
      if (!slot) return json({ ok: false, error: "full", items: await scenarioList(env, u.id), max: SCENARIO_SLOTS }, 409, origin);
    }
    await env.DB.prepare("INSERT INTO calc_scenarios (user_id, slot, name, inputs, engine, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, slot) DO UPDATE SET name = excluded.name, inputs = excluded.inputs, engine = excluded.engine, updated_at = excluded.updated_at")
      .bind(u.id, slot, it.name, it.inputs, it.engine, now()).run();
    return json({ ok: true, slot, items: await scenarioList(env, u.id), max: SCENARIO_SLOTS }, 200, origin);
  }
  if (p === "/api/account/scenarios/import") {
    const list = Array.isArray(b.items) ? b.items.slice(0, SCENARIO_SLOTS * 2) : [];
    let saved = 0, skipped = 0;
    for (const raw of list) {
      const it = cleanScenario(raw);
      if (!it) { skipped++; continue; }
      const slot = await freeSlot(env, u.id);
      if (!slot) { skipped++; continue; }
      await env.DB.prepare("INSERT INTO calc_scenarios (user_id, slot, name, inputs, engine, updated_at) VALUES (?, ?, ?, ?, ?, ?)").bind(u.id, slot, it.name, it.inputs, it.engine, now()).run();
      saved++;
    }
    return json({ ok: true, saved, skipped, items: await scenarioList(env, u.id), max: SCENARIO_SLOTS }, 200, origin);
  }
  if (p === "/api/account/scenarios/delete") {
    await env.DB.prepare("DELETE FROM calc_scenarios WHERE user_id = ? AND slot = ?").bind(u.id, Number(b.slot)).run();
    return json({ ok: true, items: await scenarioList(env, u.id), max: SCENARIO_SLOTS }, 200, origin);
  }
  return json({ ok: false, error: "not_found" }, 404, origin);
}

async function api(req, env, url, origin) {
  const p = url.pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (origin && !ALLOWED.has(origin)) return json({ ok: false, error: "origin" }, 403, origin);

  // ---- גולש: שליחה וקריאה של השיחה שלו (מזוהה במפתח אקראי שנשמר במכשיר)
  if (p === "/api/chat/send" && req.method === "POST") {
    const b = await body(req);
    const participant = await participantFor(env, req, b && b.key);
    if (!participant) return json({ ok: false, error: "key" }, 400, origin);
    const text = cleanText(b.text);
    const kind = b.kind === "bug" ? "bug" : "message";
    const point = cleanObj(b.point, 2000);
    const page = cleanObj(b.page, 2000);
    let img = null;
    if (b.image) { img = decodeImage(b.image); if (img === "big") return json({ ok: false, error: "image_too_big" }, 413, origin); if (!img) return json({ ok: false, error: "image" }, 400, origin); }
    if (!text && !img && !point) return json({ ok: false, error: "empty" }, 400, origin);
    if (await limited(env, req)) return json({ ok: false, error: "rate" }, 429, origin);
    const at = now();
    let imageId = null;
    if (img) {
      const r = await env.DB.prepare("INSERT INTO images (participant, mime, data, created_at) VALUES (?, ?, ?, ?) RETURNING id").bind(participant, img.mime, img.bytes, at).first();
      imageId = r.id;
    }
    const m = await env.DB.prepare("INSERT INTO messages (participant, author, kind, text, point, page, image_id, created_at) VALUES (?, 'visitor', ?, ?, ?, ?, ?, ?) RETURNING id").bind(participant, kind, text, point, page, imageId, at).first();
    await env.DB.prepare("INSERT INTO threads (participant, created_at, updated_at, status) VALUES (?, ?, ?, 'open') ON CONFLICT(participant) DO UPDATE SET updated_at = excluded.updated_at, status = 'open'").bind(participant, at, at).run();
    return json({ ok: true, id: m.id, image_id: imageId, created_at: at }, 200, origin);
  }
  if (p === "/api/chat/thread" && req.method === "POST") {
    const b = await body(req);
    const participant = await participantFor(env, req, b && b.key);
    if (!participant) return json({ ok: false, error: "key" }, 400, origin);
    return json({ ok: true, messages: await threadMessages(env, participant, Number(b.since) || 0) }, 200, origin);
  }
  if (p === "/api/chat/delete" && req.method === "POST") {
    const b = await body(req);
    const participant = await participantFor(env, req, b && b.key);
    if (!participant) return json({ ok: false, error: "key" }, 400, origin);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM messages WHERE participant = ?").bind(participant),
      env.DB.prepare("DELETE FROM images WHERE participant = ?").bind(participant),
      env.DB.prepare("DELETE FROM threads WHERE participant = ?").bind(participant),
      env.DB.prepare("DELETE FROM claude_notes WHERE participant = ?").bind(participant),
    ]);
    return json({ ok: true }, 200, origin);
  }
  const im = /^\/api\/chat\/img\/(\d+)$/.exec(p);
  if (im && req.method === "GET") {
    const t = bearer(req);
    let row = null;
    if (await ownerOk(env, req)) row = await env.DB.prepare("SELECT mime, data FROM images WHERE id = ?").bind(Number(im[1])).first();
    else { const participant = (await participantFor(env, req, t));  if (participant) row = await env.DB.prepare("SELECT mime, data FROM images WHERE id = ? AND participant = ?").bind(Number(im[1]), participant).first(); }
    if (!row) return json({ ok: false, error: "not_found" }, 404, origin);
    return new Response(new Uint8Array(row.data), { headers: { "content-type": row.mime, "cache-control": "private, max-age=86400", ...cors(origin) } });
  }

  if (p.startsWith("/api/account/")) return account(req, env, p, origin);

  // ---- צוות האתר: כניסה למייל של הצוות בלבד, עם סיסמה. בכניסה הראשונה קובעים סיסמה,
  // ורק בחלון הזמן שנפתח לכך (owner_auth.setup_until). אחר כך החלון נסגר.
  if (p === "/api/owner/login" && req.method === "POST") {
    if (await tooMany(env, req, "owner-login", 10)) return json({ ok: false, error: "rate" }, 429, origin);
    const b = await body(req) || {};
    const email = cleanEmail(b.email), owner = (env.OWNER_EMAIL || OWNER_EMAIL).toLowerCase();
    if (!email || email !== owner || typeof b.password !== "string") return json({ ok: false, error: "bad_login" }, 401, origin);
    const row = await env.DB.prepare("SELECT pass, setup_until FROM owner_auth WHERE email = ?").bind(owner).first();
    if (!row) return json({ ok: false, error: "bad_login" }, 401, origin);
    if (!row.pass) {
      if (!row.setup_until || row.setup_until < now()) return json({ ok: false, error: "setup_closed" }, 403, origin);
      if (!b.setup) return json({ ok: false, error: "setup_needed" }, 200, origin);
      if (!okPassword(b.password)) return json({ ok: false, error: "weak" }, 400, origin);
      const set = await env.DB.prepare("UPDATE owner_auth SET pass = ?, setup_until = NULL, updated_at = ? WHERE email = ? AND pass IS NULL").bind(await hashPassword(b.password), now(), owner).run();
      if (!set.meta || !set.meta.changes) return json({ ok: false, error: "bad_login" }, 401, origin);
      await env.DB.prepare("DELETE FROM owner_tokens").run();
    } else if (!(await checkPassword(b.password, row.pass))) {
      return json({ ok: false, error: "bad_login" }, 401, origin);
    }
    const token = randHex(32), t = Date.now();
    await env.DB.prepare("INSERT INTO owner_tokens (hash, kind, created_at, expires_at, label) VALUES (?, 'session', ?, ?, ?)")
      .bind(await sha256("owner:" + token), new Date(t).toISOString(), new Date(t + OWNER_DAYS * 86400000).toISOString(), (b.label || "מכשיר").toString().slice(0, 60)).run();
    return json({ ok: true, token }, 200, origin);
  }
  if (p.startsWith("/api/owner/")) {
    if (!(await ownerOk(env, req))) return json({ ok: false, error: "unauthorized" }, 401, origin);
    if (p === "/api/owner/threads" && req.method === "GET") {
      const { results } = await env.DB.prepare(`SELECT t.participant, t.status, t.updated_at, t.owner_seen_id,
          (SELECT COUNT(*) FROM messages m WHERE m.participant = t.participant) AS total,
          (SELECT COUNT(*) FROM messages m WHERE m.participant = t.participant AND m.author = 'visitor' AND m.id > t.owner_seen_id) AS unread,
          (SELECT COUNT(*) FROM messages m WHERE m.participant = t.participant AND m.kind = 'bug') AS bugs,
          (SELECT text FROM messages m WHERE m.participant = t.participant ORDER BY id DESC LIMIT 1) AS last_text,
          (SELECT author FROM messages m WHERE m.participant = t.participant ORDER BY id DESC LIMIT 1) AS last_author
        FROM threads t ORDER BY t.updated_at DESC LIMIT 200`).all();
      return json({ ok: true, threads: results || [] }, 200, origin);
    }
    if (p === "/api/owner/thread" && req.method === "POST") {
      const b = await body(req);
      const participant = b && typeof b.participant === "string" ? b.participant : "";
      const msgs = await threadMessages(env, participant, 0);
      const last = msgs.length ? msgs[msgs.length - 1].id : 0;
      await env.DB.prepare("UPDATE threads SET owner_seen_id = ? WHERE participant = ?").bind(last, participant).run();
      return json({ ok: true, messages: msgs }, 200, origin);
    }
    if (p === "/api/owner/reply" && req.method === "POST") {
      const b = await body(req);
      const participant = b && typeof b.participant === "string" ? b.participant : "";
      const text = cleanText(b && b.text);
      if (!text) return json({ ok: false, error: "empty" }, 400, origin);
      const exists = await env.DB.prepare("SELECT 1 AS x FROM threads WHERE participant = ?").bind(participant).first();
      if (!exists) return json({ ok: false, error: "not_found" }, 404, origin);
      const at = now();
      const m = await env.DB.prepare("INSERT INTO messages (participant, author, kind, text, created_at) VALUES (?, 'owner', 'message', ?, ?) RETURNING id").bind(participant, text, at).first();
      await env.DB.prepare("UPDATE threads SET updated_at = ?, owner_seen_id = ? WHERE participant = ?").bind(at, m.id, participant).run();
      return json({ ok: true, id: m.id, created_at: at }, 200, origin);
    }
    if (p === "/api/owner/status" && req.method === "POST") {
      const b = await body(req);
      const st = b && b.status === "done" ? "done" : "open";
      await env.DB.prepare("UPDATE threads SET status = ? WHERE participant = ?").bind(st, b && b.participant || "").run();
      return json({ ok: true }, 200, origin);
    }
    if (p === "/api/owner/password" && req.method === "POST") {
      const b = await body(req) || {}, owner = (env.OWNER_EMAIL || OWNER_EMAIL).toLowerCase();
      const row = await env.DB.prepare("SELECT pass FROM owner_auth WHERE email = ?").bind(owner).first();
      if (!row || !row.pass || typeof b.old !== "string" || !(await checkPassword(b.old, row.pass))) return json({ ok: false, error: "bad_password" }, 403, origin);
      if (!okPassword(b.password)) return json({ ok: false, error: "weak" }, 400, origin);
      await env.DB.prepare("UPDATE owner_auth SET pass = ?, updated_at = ? WHERE email = ?").bind(await hashPassword(b.password), now(), owner).run();
      await env.DB.prepare("DELETE FROM owner_tokens WHERE kind = 'session' AND hash != ?").bind(await sha256("owner:" + bearer(req))).run();
      return json({ ok: true }, 200, origin);
    }
    if (p === "/api/owner/logout" && req.method === "POST") {
      await env.DB.prepare("DELETE FROM owner_tokens WHERE hash = ?").bind(await sha256("owner:" + bearer(req))).run();
      return json({ ok: true }, 200, origin);
    }
  }
  return json({ ok: false, error: "not_found" }, 404, origin);
}

// ניקוי יומי: הודעות ותמונות נמחקות אחרי 12 חודשים, מונה ההצפה אחרי יומיים
async function cleanup(env) {
  const day = 86400000, t = Date.now();
  const year = new Date(t - 365 * day).toISOString(), two = new Date(t - 2 * day).toISOString();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM messages WHERE created_at < ?").bind(year),
    env.DB.prepare("DELETE FROM images WHERE created_at < ?").bind(year),
    env.DB.prepare("DELETE FROM threads WHERE participant NOT IN (SELECT DISTINCT participant FROM messages)"),
    env.DB.prepare("DELETE FROM claude_notes WHERE participant NOT IN (SELECT participant FROM threads)"),
    env.DB.prepare("DELETE FROM rate WHERE hour < ?").bind(two.slice(0, 13)),
    env.DB.prepare("DELETE FROM user_sessions WHERE expires_at < ?").bind(new Date(t).toISOString()),
    env.DB.prepare("DELETE FROM google_links WHERE expires_at < ?").bind(new Date(t).toISOString()),
    env.DB.prepare("DELETE FROM owner_tokens WHERE expires_at IS NOT NULL AND expires_at < ?").bind(new Date(t).toISOString()),
  ]);
}

// ---------- קבצי ההתקנה (R2) ----------
// הקבצים שמורים בדלי R2 שמחובר כ-env.DOWNLOADS. כל עוד הדלי לא מחובר, הכתובות האלה עונות שאין גרסה זמינה.
// android/latest.json  {versionCode, versionName, minSdk, size}   android/calc.apk
// windows/latest.yml (של electron-updater)   windows/Calc-Setup-<גרסה>.exe   ו-.blockmap שלו
const WIN_FILE = /^(latest\.yml|Calc-Setup-\d{1,4}\.\d{1,4}\.\d{1,4}\.exe(\.blockmap)?)$/;
function noFile() { return new Response("not found", { status: 404, headers: { "cache-control": "no-store", "x-robots-tag": "noindex" } }); }
async function r2json(env, key) {
  try { const o = await env.DOWNLOADS.get(key); return o ? JSON.parse(await o.text()) : null; } catch (e) { return null; }
}
async function windowsLatest(env) {
  try {
    const o = await env.DOWNLOADS.get("windows/latest.yml");
    if (!o) return null;
    const t = await o.text();
    const v = (t.match(/^version:\s*([\d.]+)\s*$/m) || [])[1];
    const f = (t.match(/^path:\s*(\S+)\s*$/m) || [])[1];
    if (!v || !f || !WIN_FILE.test(f)) return null;
    const head = await env.DOWNLOADS.head("windows/" + f);
    return head ? { version: v, file: f, size: head.size } : null;
  } catch (e) { return null; }
}
function serveFile(o, name, type) {
  const h = new Headers();
  h.set("content-type", type);
  h.set("content-length", String(o.size));
  h.set("cache-control", "no-store");
  h.set("x-robots-tag", "noindex");
  h.set("x-content-type-options", "nosniff");
  if (name) h.set("content-disposition", 'attachment; filename="' + name + '"');
  return new Response(o.body, { headers: h });
}
async function downloads(request, env, url) {
  const p = url.pathname;
  const mine = p === "/api/downloads" || p === "/api/android/latest" || p.startsWith("/download/") || p.startsWith("/updates/");
  if (!mine) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("", { status: 405, headers: { allow: "GET, HEAD" } });
  const has = env && env.DOWNLOADS && typeof env.DOWNLOADS.get === "function";
  if (p === "/api/downloads") {
    const out = { android: null, windows: null };
    if (has) {
      const a = await r2json(env, "android/latest.json");
      if (a && a.versionName) out.android = { version: String(a.versionName), size: Number(a.size) || null };
      const w = await windowsLatest(env);
      if (w) out.windows = { version: w.version, size: w.size };
    }
    return json(out, 200, null);
  }
  if (p === "/api/android/latest") {
    const a = has ? await r2json(env, "android/latest.json") : null;
    if (!a || !Number.isInteger(a.versionCode)) return json({ ok: false }, 404, null);
    return json({ versionCode: a.versionCode, versionName: String(a.versionName || ""), minSdk: Number(a.minSdk) || 23 }, 200, null);
  }
  if (!has) return noFile();
  if (p === "/download/android") {
    const o = await env.DOWNLOADS.get("android/calc.apk");
    return o ? serveFile(o, "calc-hopetohelp.apk", "application/vnd.android.package-archive") : noFile();
  }
  if (p === "/download/windows") {
    const w = await windowsLatest(env);
    const o = w ? await env.DOWNLOADS.get("windows/" + w.file) : null;
    return o ? serveFile(o, w.file, "application/octet-stream") : noFile();
  }
  if (p.startsWith("/updates/windows/")) {
    const f = p.slice("/updates/windows/".length);
    if (!WIN_FILE.test(f)) return noFile();
    const o = await env.DOWNLOADS.get("windows/" + f);
    if (!o) return noFile();
    return serveFile(o, null, f.endsWith(".yml") ? "text/yaml; charset=utf-8" : "application/octet-stream");
  }
  return noFile();
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(cleanup(env)); },
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    const dl = await downloads(request, env, url);
    if (dl) return dl;
    if (url.pathname.startsWith("/api/")) {
      try { return await api(request, env, url, origin); }
      catch (e) { return json({ ok: false, error: "server" }, 500, origin); }
    }
    if (url.pathname === "/lib/h2i.js") {
      // ספריית צילום המסך מוגשת מכאן, כדי שהגולש לא יפנה לאתר צד שלישי
      const r = await fetch(H2I_SRC, { cf: { cacheTtl: 2592000, cacheEverything: true } });
      if (!r.ok) return new Response("", { status: 502 });
      return new Response(r.body, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=604800", "access-control-allow-origin": "*", "x-content-type-options": "nosniff" } });
    }
    if (url.pathname === "/install") {
      // חנות ההתקנה: אין אליה קישור מהאתר והיא לא נכנסת למנועי חיפוש
      return new Response(INSTALL_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" } });
    }
    if (url.pathname === "/inbox") {
      return new Response(INBOX_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
    }
    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      return Response.redirect(url.origin + "/", 301);
    }
    // בבנייה של Cloudflare (build.mjs) הדף compass/index.html נכנס לתוך ה-Worker כ-COMPASS_HTML.
    // בלי בנייה (העלאה ידנית של worker.js) הדף נטען מ-GitHub Pages כמו קודם.
    const r = typeof COMPASS_HTML === "string"
      ? new Response(COMPASS_HTML, { status: 200 })
      : await fetch(ORIGIN, { cf: { cacheTtl: 300, cacheEverything: true } });
    const h = new Headers(r.headers);
    h.set("content-type", "text/html; charset=utf-8");
    h.set("cache-control", "public, max-age=300");
    h.delete("x-github-request-id");
    h.set("referrer-policy", "strict-origin-when-cross-origin");
    h.set("x-content-type-options", "nosniff");
    h.set("permissions-policy", "geolocation=(), camera=(), microphone=(), interest-cohort=()");
    return new Response(r.body, { status: r.status, headers: h });
  }
};
