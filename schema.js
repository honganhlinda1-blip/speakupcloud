// Cấu trúc bảng D1. Worker tự tạo bảng nếu chưa có (CREATE TABLE IF NOT EXISTS).
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS items (
    id TEXT PRIMARY KEY,
    grade INTEGER NOT NULL,
    cefr TEXT NOT NULL,
    theme TEXT NOT NULL,
    module TEXT NOT NULL,
    question TEXT NOT NULL,
    data TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'approved',
    source TEXT NOT NULL DEFAULT 'seed',
    reviewed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_items_filter ON items (status, grade, cefr, theme, module)`,
  `CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student TEXT NOT NULL,
    class_code TEXT NOT NULL DEFAULT '',
    item_id TEXT NOT NULL,
    grade INTEGER,
    cefr TEXT,
    theme TEXT,
    module TEXT,
    transcript TEXT NOT NULL,
    duration_sec INTEGER,
    mode TEXT NOT NULL DEFAULT 'ai',
    fluency REAL,
    vocabulary REAL,
    grammar REAL,
    content REAL,
    pronunciation REAL,
    overall REAL,
    band TEXT,
    result TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts (class_code, student, created_at)`,
  `CREATE TABLE IF NOT EXISTS usage (
    student_key TEXT NOT NULL,
    day TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (student_key, day)
  )`,
  `CREATE TABLE IF NOT EXISTS gen_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    grade INTEGER,
    cefr TEXT,
    theme TEXT,
    module TEXT,
    added INTEGER NOT NULL DEFAULT 0,
    ok INTEGER NOT NULL DEFAULT 1,
    message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
];
