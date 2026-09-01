PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS checkin_streak_baselines (
  owner_email TEXT PRIMARY KEY REFERENCES users(email) ON DELETE CASCADE,
  baseline_date TEXT NOT NULL,
  baseline_count INTEGER NOT NULL CHECK (baseline_count > 0),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO checkin_streak_baselines(owner_email,baseline_date,baseline_count)
SELECT email,'2026-08-12',67
FROM users
WHERE email='ldd756156663@gmail.com'
ON CONFLICT(owner_email) DO UPDATE SET
  baseline_date=excluded.baseline_date,
  baseline_count=excluded.baseline_count,
  updated_at=CURRENT_TIMESTAMP;

PRAGMA optimize;
