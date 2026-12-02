CREATE TABLE IF NOT EXISTS exams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  question_ids TEXT NOT NULL DEFAULT '[]',
  pass_score INTEGER NOT NULL DEFAULT 60,
  deadline INTEGER NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all',
  assignee_ids TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exams_deadline ON exams(deadline);
ALTER TABLE runs ADD COLUMN exam_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_runs_exam ON runs(exam_id, user_id);
