const Database = require('better-sqlite3');
const path = require('path');

const dbPath = path.join(__dirname, 'attendance.db');
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    course_name TEXT NOT NULL,
    group_name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    student_name TEXT NOT NULL,
    group_name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Уақытында',
    marked_at TEXT NOT NULL,
    UNIQUE(session_id, student_id)
  );
`);

const attendanceColumns = db.prepare(`PRAGMA table_info(attendance)`).all().map((c) => c.name);
if (!attendanceColumns.includes('group_name')) {
  db.exec(`ALTER TABLE attendance ADD COLUMN group_name TEXT NOT NULL DEFAULT 'SW-511b'`);
}
if (!attendanceColumns.includes('status')) {
  db.exec(`ALTER TABLE attendance ADD COLUMN status TEXT NOT NULL DEFAULT 'Уақытында'`);
}

module.exports = db;
