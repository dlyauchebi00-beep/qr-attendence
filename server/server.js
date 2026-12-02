const express = require('express');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

const TOKEN_SECRET = process.env.TOKEN_SECRET || 'change-this-secret-key-in-production';
const TOKEN_TTL_SECONDS = 120;

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

function normalizeStudentName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function generateDeterministicId(normalizedName) {
  const hash = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(normalizedName.toLowerCase())
    .digest('hex');
  const num = parseInt(hash.slice(0, 8), 16) % 900000 + 100000;
  return `STU-${num}`;
}

function generateSignedToken(sessionId, expiresAtUnix) {
  const payload = `${sessionId}.${expiresAtUnix}`;
  const signature = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('hex');
  return `${expiresAtUnix}.${signature}`;
}

function verifySignedToken(sessionId, token) {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'Токен көрсетілмеген.' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Токен форматы қате.' };
  }

  const expiresAtUnix = Number(parts[0]);
  const signature = parts[1];

  if (!Number.isFinite(expiresAtUnix)) {
    return { valid: false, reason: 'Токен уақыты қате.' };
  }

  const nowUnix = Math.floor(Date.now() / 1000);
  if (nowUnix > expiresAtUnix) {
    return { valid: false, reason: 'QR-кодтың уақыты өтіп кеткен. Экрандағы жаңа кодты сканерлеңіз.' };
  }

  const payload = `${sessionId}.${expiresAtUnix}`;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(payload)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: 'Токен қолтаңбасы жарамсыз.' };
  }

  return { valid: true };
}

app.post('/api/sessions', (req, res) => {
  const { courseName, groupName } = req.body || {};

  if (!courseName || !courseName.trim() || !groupName || !groupName.trim()) {
    return res.status(400).json({ error: 'Пән атауы мен топты міндетті түрде енгізіңіз.' });
  }

  const sessionId = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  const stmt = db.prepare(`
    INSERT INTO sessions (id, course_name, group_name, created_at, is_active)
    VALUES (?, ?, ?, ?, 1)
  `);
  stmt.run(sessionId, courseName.trim(), groupName.trim(), createdAt);

  return res.status(201).json({
    sessionId,
    courseName: courseName.trim(),
    groupName: groupName.trim(),
    createdAt,
    isActive: true
  });
});

app.get('/api/sessions/:sessionId/token', (req, res) => {
  const { sessionId } = req.params;
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);

  if (!session) {
    return res.status(404).json({ error: 'Сессия табылмады.' });
  }

  if (!session.is_active) {
    return res.status(400).json({ error: 'Бұл сабақ сессиясы аяқталған.' });
  }

  const nowUnix = Math.floor(Date.now() / 1000);
  const expiresAtUnix = nowUnix + TOKEN_TTL_SECONDS;
  const token = generateSignedToken(sessionId, expiresAtUnix);

  return res.json({
    sessionId,
    token,
    expiresAtUnix,
    ttlSeconds: TOKEN_TTL_SECONDS
  });
});

app.post('/api/sessions/:sessionId/close', (req, res) => {
  const { sessionId } = req.params;
  const result = db.prepare('UPDATE sessions SET is_active = 0 WHERE id = ?').run(sessionId);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Сессия табылмады.' });
  }

  return res.json({ ok: true, message: 'Сессия жабылды.' });
});

app.get('/api/sessions/:sessionId/attendance', (req, res) => {
  const { sessionId } = req.params;
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);

  if (!session) {
    return res.status(404).json({ error: 'Сессия табылмады.' });
  }

  const records = db.prepare(`
    SELECT id, student_id, student_name, marked_at
    FROM attendance
    WHERE session_id = ?
    ORDER BY id DESC
  `).all(sessionId);

  return res.json({ session, records });
});

app.get('/api/sessions/:sessionId/export.csv', (req, res) => {
  const { sessionId } = req.params;
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);

  if (!session) {
    return res.status(404).send('Сессия табылмады');
  }

  const records = db.prepare(`
    SELECT student_id, student_name, marked_at
    FROM attendance
    WHERE session_id = ?
    ORDER BY id ASC
  `).all(sessionId);

  const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['Student ID', 'Full Name', 'Marked At', 'Course', 'Group'].map(escapeCsv).join(',')
  ];

  for (const r of records) {
    lines.push(
      [r.student_id, r.student_name, r.marked_at, session.course_name, session.group_name]
        .map(escapeCsv)
        .join(',')
    );
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="attendance-${sessionId}.csv"`);
  return res.send(csvContent);
});

app.post('/api/attendance/check-in', (req, res) => {
  const { sessionId, token, studentName } = req.body || {};

  if (!sessionId || !studentName) {
    return res.status(400).json({ error: 'Сессия мен аты-жөні міндетті.' });
  }

  const cleanStudentName = normalizeStudentName(studentName);
  if (cleanStudentName.length < 2) {
    return res.status(400).json({ error: 'Аты-жөніңізді дұрыс енгізіңіз.' });
  }

  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Сабақ сессиясы табылмады.' });
  }

  if (!session.is_active) {
    return res.status(400).json({ error: 'Бұл сабақ сессиясы аяқталған.' });
  }

  const tokenCheck = verifySignedToken(sessionId, token);
  if (!tokenCheck.valid) {
    return res.status(401).json({ error: tokenCheck.reason });
  }

  // 1. Осы аты-жөнге бұрын ID берілген-берілмегенін базадан іздеу, болмаса тұрақты 1 ID жасау
  const previousRecord = db.prepare(`
    SELECT student_id FROM attendance WHERE LOWER(TRIM(student_name)) = LOWER(?) LIMIT 1
  `).get(cleanStudentName);

  const assignedStudentId = previousRecord
    ? previousRecord.student_id
    : generateDeterministicId(cleanStudentName);

  // 2. Осы сессияда дәл осы ID немесе осы аты-жөн бұрын белгіленген бе — тексеру
  const existingInSession = db.prepare(`
    SELECT id, student_id, student_name, marked_at
    FROM attendance
    WHERE session_id = ?
      AND (student_id = ? OR LOWER(TRIM(student_name)) = LOWER(?))
    LIMIT 1
  `).get(sessionId, assignedStudentId, cleanStudentName);

  if (existingInSession) {
    return res.status(409).json({
      error: `«${cleanStudentName}» (${existingInSession.student_id}) бұл сабақта ${new Date(existingInSession.marked_at).toLocaleTimeString()} уақытында әлдеқашан белгіленген. Қайта кіруге болмайды!`
    });
  }

  const markedAt = new Date().toISOString();

  try {
    db.prepare(`
      INSERT INTO attendance (session_id, student_id, student_name, marked_at)
      VALUES (?, ?, ?, ?)
    `).run(sessionId, assignedStudentId, cleanStudentName, markedAt);

    return res.status(201).json({
      ok: true,
      message: 'Сабаққа қатысуыңыз сәтті тіркелді!',
      record: {
        student_id: assignedStudentId,
        student_name: cleanStudentName,
        marked_at: markedAt,
        course_name: session.course_name,
        group_name: session.group_name
      }
    });
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'Бұл студент осы сессияда әлдеқашан белгіленген. Қайта кіруге болмайды!' });
    }
    console.error('Check-in error:', err);
    return res.status(500).json({ error: 'Серверде қате шықты.' });
  }
});

app.listen(PORT, () => {
  console.log(`Сервер іске қосылды: http://localhost:${PORT}`);
});
