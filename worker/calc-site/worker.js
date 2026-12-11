// calc.hopetohelp.net — מגיש את האתר מ-GitHub Pages, ומפעיל את הצ׳אט עם בעל האתר (D1: calc-chat).
const ORIGIN = "https://hopetohelp.github.io/Calculators/compass/";
const ALLOWED = new Set(["https://calc.hopetohelp.net", "https://hopetohelp.github.io"]);
const MAX_TEXT = 4000, MAX_IMG = 1500000, PER_HOUR = 40;

const now = () => new Date().toISOString();
async function sha256(s) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function randHex(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, "0")).join(""); }
function cors(origin) {
  const h = { "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "GET, POST, OPTIONS", "vary": "origin" };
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
async function visitorOf(key) {
  if (typeof key !== "string" || !/^[a-f0-9]{32,64}$/.test(key)) return null;
  return await sha256("visitor:" + key);
}
async function ownerOk(env, req) {
  const t = bearer(req);
  if (!/^[a-f0-9]{40,80}$/.test(t)) return false;
  const row = await env.DB.prepare("SELECT 1 AS x FROM owner_tokens WHERE hash = ? AND kind = 'session'").bind(await sha256("owner:" + t)).first();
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

async function api(req, env, url, origin) {
  const p = url.pathname;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (origin && !ALLOWED.has(origin)) return json({ ok: false, error: "origin" }, 403, origin);

  // ---- גולש: שליחה וקריאה של השיחה שלו (מזוהה במפתח אקראי שנשמר במכשיר)
  if (p === "/api/chat/send" && req.method === "POST") {
    const b = await body(req);
    const participant = await visitorOf(b && b.key);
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
    const participant = await visitorOf(b && b.key);
    if (!participant) return json({ ok: false, error: "key" }, 400, origin);
    return json({ ok: true, messages: await threadMessages(env, participant, Number(b.since) || 0) }, 200, origin);
  }
  const im = /^\/api\/chat\/img\/(\d+)$/.exec(p);
  if (im && req.method === "GET") {
    const t = bearer(req);
    let row = null;
    if (await ownerOk(env, req)) row = await env.DB.prepare("SELECT mime, data FROM images WHERE id = ?").bind(Number(im[1])).first();
    else { const participant = await visitorOf(t); if (participant) row = await env.DB.prepare("SELECT mime, data FROM images WHERE id = ? AND participant = ?").bind(Number(im[1]), participant).first(); }
    if (!row) return json({ ok: false, error: "not_found" }, 404, origin);
    return new Response(new Uint8Array(row.data), { headers: { "content-type": row.mime, "cache-control": "private, max-age=86400", ...cors(origin) } });
  }

  // ---- בעל האתר: כניסה בקישור חד-פעמי, ואז מפתח מכשיר
  if (p === "/api/owner/claim" && req.method === "POST") {
    const b = await body(req);
    const code = b && typeof b.code === "string" ? b.code : "";
    if (!/^[a-f0-9]{32,80}$/.test(code)) return json({ ok: false, error: "code" }, 400, origin);
    const h = await sha256("invite:" + code);
    const row = await env.DB.prepare("DELETE FROM owner_tokens WHERE hash = ? AND kind = 'invite' AND (expires_at IS NULL OR expires_at > ?) RETURNING label").bind(h, now()).first();
    if (!row) return json({ ok: false, error: "used_or_expired" }, 403, origin);
    const token = randHex(32);
    await env.DB.prepare("INSERT INTO owner_tokens (hash, kind, created_at, label) VALUES (?, 'session', ?, ?)").bind(await sha256("owner:" + token), now(), (b.label || "מכשיר").toString().slice(0, 60)).run();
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
    if (p === "/api/owner/invite" && req.method === "POST") {
      const code = randHex(24);
      const exp = new Date(Date.now() + 24 * 3600e3).toISOString();
      await env.DB.prepare("INSERT INTO owner_tokens (hash, kind, created_at, expires_at, label) VALUES (?, 'invite', ?, ?, 'invite')").bind(await sha256("invite:" + code), now(), exp).run();
      return json({ ok: true, link: url.origin + "/inbox#claim=" + code, expires_at: exp }, 200, origin);
    }
    if (p === "/api/owner/logout" && req.method === "POST") {
      await env.DB.prepare("DELETE FROM owner_tokens WHERE hash = ?").bind(await sha256("owner:" + bearer(req))).run();
      return json({ ok: true }, 200, origin);
    }
  }
  return json({ ok: false, error: "not_found" }, 404, origin);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");
    if (url.pathname.startsWith("/api/")) {
      try { return await api(request, env, url, origin); }
      catch (e) { return json({ ok: false, error: "server" }, 500, origin); }
    }
    if (url.pathname === "/inbox") {
      return new Response(INBOX_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" } });
    }
    if (url.pathname !== "/" && url.pathname !== "/index.html") {
      return Response.redirect(url.origin + "/", 301);
    }
    const r = await fetch(ORIGIN, { cf: { cacheTtl: 300, cacheEverything: true } });
    const h = new Headers(r.headers);
    h.set("content-type", "text/html; charset=utf-8");
    h.set("cache-control", "public, max-age=300");
    h.delete("x-github-request-id");
    return new Response(r.body, { status: r.status, headers: h });
  }
};
