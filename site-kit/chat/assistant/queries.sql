-- שאילתות של העוזר (Claude) לצ׳אט עם צוות האתר. מריצים על מסד D1 של האתר.
-- הערכים בסוגריים מרובעים מתחלפים בפרמטרים (?), לא בהדבקה לתוך הטקסט.

-- 1. שיחות עם הודעות חדשות של גולשים שהעוזר עוד לא טיפל בהן
SELECT t.participant, t.status, t.updated_at,
       COALESCE(c.handled_id, 0) AS handled_id,
       (SELECT COUNT(*) FROM messages m WHERE m.participant = t.participant AND m.author = 'visitor' AND m.id > COALESCE(c.handled_id, 0)) AS new_count
FROM threads t LEFT JOIN claude_notes c ON c.participant = t.participant
WHERE t.status = 'open'
  AND EXISTS (SELECT 1 FROM messages m WHERE m.participant = t.participant AND m.author = 'visitor' AND m.id > COALESCE(c.handled_id, 0))
ORDER BY t.updated_at;

-- 2. כל השיחה של גולש אחד (כולל תשובות קודמות של הצוות ושל העוזר)
SELECT id, author, kind, text, point, page, image_id, via, created_at
FROM messages WHERE participant = ? ORDER BY id;

-- 3. תשובה של העוזר בשם הצוות (מופיעה לגולש עם הכיתוב "Claude, העוזר של צוות האתר")
INSERT INTO messages (participant, author, kind, text, via, created_at)
VALUES (?, 'owner', 'message', ?, 'claude', ?);
UPDATE threads SET updated_at = ? WHERE participant = ?;

-- 4. סימון שהעוזר טיפל עד הודעה מסוימת (handled_id = המזהה של הודעת הגולש האחרונה שנקראה)
INSERT INTO claude_notes (participant, handled_id, note, updated_at) VALUES (?, ?, ?, ?)
ON CONFLICT(participant) DO UPDATE SET handled_id = excluded.handled_id, note = excluded.note, updated_at = excluded.updated_at;
