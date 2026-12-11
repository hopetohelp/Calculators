// הממשק של העוזר (Claude) לצ׳אט עם צוות האתר.
// עובד מול מסד D1 דרך ה-API של Cloudflare. אין כאן שום מפתח: הכול ממשתני סביבה.
//
//   CF_API_TOKEN    טוקן של Cloudflare עם הרשאת D1 Edit בלבד
//   CF_ACCOUNT_ID   מזהה החשבון
//   D1_DATABASE_ID  מזהה המסד של האתר
//
// שימוש:
//   node assistant.mjs new                        שיחות עם הודעות חדשות שלא טופלו
//   node assistant.mjs show <participant>         כל השיחה של גולש אחד
//   node assistant.mjs reply <participant> "טקסט" תשובה בשם הצוות (via = 'claude')
//   node assistant.mjs done <participant> <id> ["הערה"]   סימון שטופל עד הודעה <id>

const { CF_API_TOKEN: TOKEN, CF_ACCOUNT_ID: ACC, D1_DATABASE_ID: DB } = process.env;
if (!TOKEN || !ACC || !DB) { console.error("חסרים משתני סביבה: CF_API_TOKEN, CF_ACCOUNT_ID, D1_DATABASE_ID"); process.exit(2); }

async function q(sql, params = []) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/d1/database/${DB}/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ sql, params }),
  });
  const j = await r.json();
  if (!j.success) throw new Error(JSON.stringify(j.errors));
  return j.result[0].results;
}

const now = () => new Date().toISOString();
const [cmd, a, b, c] = process.argv.slice(2);

if (cmd === "new") {
  console.log(JSON.stringify(await q(`SELECT t.participant, t.updated_at, COALESCE(c.handled_id, 0) AS handled_id,
      (SELECT COUNT(*) FROM messages m WHERE m.participant = t.participant AND m.author = 'visitor' AND m.id > COALESCE(c.handled_id, 0)) AS new_count
    FROM threads t LEFT JOIN claude_notes c ON c.participant = t.participant
    WHERE t.status = 'open' AND EXISTS (SELECT 1 FROM messages m WHERE m.participant = t.participant AND m.author = 'visitor' AND m.id > COALESCE(c.handled_id, 0))
    ORDER BY t.updated_at`), null, 2));
} else if (cmd === "show" && a) {
  console.log(JSON.stringify(await q("SELECT id, author, kind, text, point, page, image_id, via, created_at FROM messages WHERE participant = ? ORDER BY id", [a]), null, 2));
} else if (cmd === "reply" && a && b) {
  const text = String(b).trim().slice(0, 4000);
  if (!text) { console.error("אין טקסט"); process.exit(2); }
  const at = now();
  await q("INSERT INTO messages (participant, author, kind, text, via, created_at) VALUES (?, 'owner', 'message', ?, 'claude', ?)", [a, text, at]);
  await q("UPDATE threads SET updated_at = ? WHERE participant = ?", [at, a]);
  console.log("נשלח");
} else if (cmd === "done" && a && b) {
  await q(`INSERT INTO claude_notes (participant, handled_id, note, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(participant) DO UPDATE SET handled_id = excluded.handled_id, note = excluded.note, updated_at = excluded.updated_at`, [a, Number(b) || 0, c || null, now()]);
  console.log("סומן");
} else {
  console.error("פקודות: new | show <participant> | reply <participant> \"טקסט\" | done <participant> <id> [\"הערה\"]");
  process.exit(2);
}
