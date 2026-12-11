-- צ׳אט עם צוות האתר (חובה)
CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT, participant TEXT NOT NULL, author TEXT NOT NULL CHECK(author IN ('visitor','owner')), kind TEXT NOT NULL DEFAULT 'message', text TEXT NOT NULL DEFAULT '', point TEXT, page TEXT, image_id INTEGER, created_at TEXT NOT NULL, via TEXT);
CREATE INDEX ix_messages_participant ON messages(participant, id);
CREATE TABLE images(id INTEGER PRIMARY KEY AUTOINCREMENT, participant TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE threads(participant TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', owner_seen_id INTEGER NOT NULL DEFAULT 0);
CREATE TABLE owner_tokens(hash TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('invite','session')), created_at TEXT NOT NULL, expires_at TEXT, label TEXT);
CREATE TABLE rate(ip TEXT NOT NULL, hour TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(ip, hour));
CREATE TABLE owner_auth(email TEXT PRIMARY KEY, pass TEXT, setup_until TEXT, updated_at TEXT);
CREATE TABLE claude_notes(participant TEXT PRIMARY KEY, handled_id INTEGER NOT NULL DEFAULT 0, note TEXT, updated_at TEXT);

-- פתיחת הכניסה לתיבה: המייל של מקווה לעזור, והחלון לקביעת סיסמה בכניסה הראשונה (48 שעות)
-- INSERT INTO owner_auth VALUES ('hopetohelp.il@gmail.com', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+48 hours'), NULL);

-- חשבונות והיסטוריית חישובים (רשות; השרת עובד גם בלעדיהם כל עוד לא קוראים ל-/api/account)
CREATE TABLE users(id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, pass TEXT, google_sub TEXT UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE user_sessions(hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE INDEX user_sessions_user ON user_sessions(user_id);
CREATE TABLE google_links(hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, sub TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE calc_history(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, tab TEXT NOT NULL, state TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
CREATE INDEX calc_history_user ON calc_history(user_id, created_at);
