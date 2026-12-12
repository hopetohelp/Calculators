-- Saved calculator scenarios (up to 10 per account). Only the base inputs are kept;
-- the browser recomputes on every open. Created on the calc-chat D1 database.
CREATE TABLE IF NOT EXISTS calc_scenarios (
  user_id INTEGER NOT NULL,
  slot INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 10),
  name TEXT NOT NULL,
  inputs TEXT NOT NULL,
  engine INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, slot)
);
