const express = require('express');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

const TOKEN_SECRET = process.env.TOKEN_SECRET || 'qr-attendance-secret-key-2026';
const TOKEN_TTL_SECONDS = 120;
const TIME_ZONE = 'Asia/Almaty';

const GROUPS = ['SW-511b', 'SW-51b', 'SW-5b'];

const FIRST_NAMES = [
  'Әлихан', 'Аружан', 'Нұрсұлтан', 'Айдана', 'Ерасыл', 'Динара', 'Санжар', 'Мадина',
  'Данияр', 'Амина', 'Темірлан', 'Жансая', 'Бекзат', 'Інжу', 'Мирас', 'Томирис',
  'Алдияр', 'Назерке', 'Рамазан', 'Айзере', 'Бағдат', 'Кәусар', 'Сұлтан', 'Мәлика', 'Абылай'
];

const LAST_NAMES = [
  'Асқаров', 'Серікова', 'Төлегенов', 'Нұрланова', 'Омаров', 'Қасымова', 'Сәдуақасов',
  'Ермекова', 'Жұмағұлов', 'Байжанова', 'Ахметов', 'Кенжебекова', 'Мұхтаров', 'Тұрсынова',
  'Ибраев', 'Сағындықова', 'Әбдірахманов', 'Құдайбергенова', 'Дүйсенов', 'Болатова',
  'Смағұлов', 'Жақсылықова', 'Қайратов', 'Нәбиева', 'Тайманов'
];

function buildRoster() {
  const roster = [];
  GROUPS.forEach((groupName, gIdx) => {
    for (let i = 0; i < 25; i++) {
      const fullName = `${LAST_NAMES[(i + gIdx * 3) % LAST_NAMES.length]} ${FIRST_NAMES[(i + gIdx * 5) % FIRST_NAMES.length]}`;
      const codeNum = String((gIdx + 1) * 100 + (i + 1)).padStart(3, '0');
      const studentId = `STU-${groupName.replace(/[^A-Za-z0-9]/g, '')}-${codeNum}`;
      roster.push({
        studentId,
        studentName: fullName,
        groupName
      });
    }
  });
  return roster;
}

const STUDENT_ROSTER = buildRoster();

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

function normalizeName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function generateDeterministicId(normalizedName) {
  const hash = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(normalizedName.toLowerCase())
    .digest('hex');
  const num = (parseInt(hash.slice(0, 8), 16) % 900000) + 100000;
  return `STU-${num}`;
}

function findStudentInRoster(normalizedName) {
  const lower = normalizedName.toLowerCase();
  return STUDENT_ROSTER.find((s) => s.studentName.toLowerCase() === lower) || null;
}

function getLocalMinutesSinceMidnight(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);

  const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return hour * 60 + minute;
}

const SCHEDULE_PERIODS = [
  { name: '1-пар', start: 8 * 60, end: 9 * 60 + 35 },
  { name: '2-пар', start: 9 * 60 + 45, end: 11 * 60 + 20 },
  { name: '3-пар', start: 11 * 60 + 40, end: 13 * 60 + 15 }
];

function evaluateAttendanceStatus(date = new Date()) {
  const mins = getLocalMinutesSinceMidnight(date);

  for (const period of SCHEDULE_PERIODS) {
    if (mins > period.start && mins <= period.end) {
      return {
        status: 'Кешікті',
        periodName: period.name,
        isDuringClass: true
      };
    }
    if (mins === period.start) {
      return {
        status: 'Уақытында',
        periodName: period.name,
        isDuringClass: true
      };
    }
  }

  return {
    status: 'Уақытында',
    periodName: 'Үзіліс / Кестеден тыс',
    isDuringClass: false
  };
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
    return { valid: false, reason: 'QR-кодтың уақыты өтіп кеткен. Жаңа QR-кодты сканерлеңіз.' };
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

app.get('/api/health', (req, res) => {
  res.json({ ok: true, groups: GROUPS, timeZone: TIME_ZONE });
});

app.get('/api/meta', (req, res) => {
  res.json({
    groups: GROUPS,
    schedule: [
      { period: '1-пар', time: '08:00 - 09:35', breakInside: '08:45 - 08:50 (5 мин)' },
      { period: 'Үзіліс', time: '09:35 - 09:45', breakInside: '10 мин' },
      { period: '2-пар', time: '09:45 - 11:20', breakInside: '10:30 - 10:35 (5 мин)' },
      { period: 'Үзіліс', time: '11:20 - 11:40', breakInside: '20 мин' },
      { period: '3-пар', time: '11:40 - 13:15', breakInside: '12:25 - 12:30 (5 мин)' }
    ],
    roster: STUDENT_ROSTER
  });
});

app.get('/api/students/lookup', (req, res) => {
  const q = normalizeName(req.query.name || '');
  if (!q) {
    return res.json({ found: false, student: null, groups: GROUPS });
  }

  const rosterMatch = findStudentInRoster(q);
  if (rosterMatch) {
    return res.json({
      found: true,
      student: {
        studentId: rosterMatch.studentId,
        studentName: rosterMatch.studentName,
        groupName: rosterMatch.groupName,
        fromRoster: true
      }
    });
  }

  const dbMatch = db.prepare(`
    SELECT student_id, student_name, group_name
    FROM attendance
    WHERE LOWER(TRIM(student_name)) = LOWER(?)
    LIMIT 1
  `).get(q);

  if (dbMatch) {
    return res.json({
      found: true,
      student: {
        studentId: dbMatch.student_id,
        studentName: dbMatch.student_name,
        groupName: dbMatch.group_name,
        fromRoster: false
      }
    });
  }

  return res.json({
    found: false,
    student: {
      studentId: generateDeterministicId(q),
      studentName: q,
      groupName: GROUPS[0],
      fromRoster: false
    }
  });
});

app.post('/api/sessions', (req, res) => {
  try {
    const body = req.body || {};
    const courseName = normalizeName(body.courseName || body.course_name || '');
    const groupName = normalizeName(body.groupName || body.group_name || GROUPS[0]);

    if (!courseName) {
      return res.status(400).json({ error: 'Пән атауын міндетті түрде енгізіңіз.' });
    }

    const validGroup = GROUPS.includes(groupName) ? groupName : GROUPS[0];
    const sessionId = crypto.randomUUID();
    const createdAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO sessions (id, course_name, group_name, created_at, is_active)
      VALUES (?, ?, ?, ?, 1)
    `).run(sessionId, courseName, validGroup, createdAt);

    return res.status(201).json({
      sessionId,
      courseName,
      groupName: validGroup,
      createdAt,
      isActive: true
    });
  } catch (err) {
    console.error('Create session error:', err);
    return res.status(500).json({ error: 'Сессия ашу кезінде сервер қатесі шықты.' });
  }
});

app.get('/api/sessions/:sessionId/token', (req, res) => {
  try {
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
  } catch (err) {
    console.error('Token error:', err);
    return res.status(500).json({ error: 'Токен генерациялау қатесі.' });
  }
});

app.post('/api/sessions/:sessionId/close', (req, res) => {
  try {
    const { sessionId } = req.params;
    const result = db.prepare('UPDATE sessions SET is_active = 0 WHERE id = ?').run(sessionId);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Сессия табылмады.' });
    }

    return res.json({ ok: true, message: 'Сессия жабылды.' });
  } catch (err) {
    console.error('Close session error:', err);
    return res.status(500).json({ error: 'Сессияны жабу кезінде қате шықты.' });
  }
});

app.get('/api/sessions/:sessionId/attendance', (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);

    if (!session) {
      return res.status(404).json({ error: 'Сессия табылмады.' });
    }

    const records = db.prepare(`
      SELECT id, student_id, student_name, group_name, status, marked_at
      FROM attendance
      WHERE session_id = ?
      ORDER BY id DESC
    `).all(sessionId);

    return res.json({ session, records });
  } catch (err) {
    console.error('Attendance get error:', err);
    return res.status(500).json({ error: 'Қатысу тізімін алу кезінде қате шықты.' });
  }
});

app.get('/api/sessions/:sessionId/export.csv', (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);

    if (!session) {
      return res.status(404).send('Сессия табылмады');
    }

    const records = db.prepare(`
      SELECT student_id, student_name, group_name, status, marked_at
      FROM attendance
      WHERE session_id = ?
      ORDER BY id ASC
    `).all(sessionId);

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Student ID', 'Full Name', 'Group', 'Status', 'Marked At', 'Course', 'Session Group']
        .map(escapeCsv)
        .join(',')
    ];

    for (const r of records) {
      lines.push(
        [r.student_id, r.student_name, r.group_name, r.status, r.marked_at, session.course_name, session.group_name]
          .map(escapeCsv)
          .join(',')
      );
    }

    const csvContent = '\uFEFF' + lines.join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="attendance-${sessionId}.csv"`);
    return res.send(csvContent);
  } catch (err) {
    console.error('CSV export error:', err);
    return res.status(500).send('CSV экспорт қатесі');
  }
});

app.post('/api/attendance/check-in', (req, res) => {
  try {
    const { sessionId, token, studentName, groupName } = req.body || {};

    if (!sessionId || !studentName) {
      return res.status(400).json({ error: 'Сессия мен аты-жөні міндетті.' });
    }

    const cleanStudentName = normalizeName(studentName);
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

    const rosterMatch = findStudentInRoster(cleanStudentName);
    const previousRecord = db.prepare(`
      SELECT student_id, group_name FROM attendance WHERE LOWER(TRIM(student_name)) = LOWER(?) LIMIT 1
    `).get(cleanStudentName);

    const assignedStudentId = rosterMatch
      ? rosterMatch.studentId
      : previousRecord
        ? previousRecord.student_id
        : generateDeterministicId(cleanStudentName);

    const requestedGroup = normalizeName(groupName);
    const assignedGroupName = rosterMatch
      ? rosterMatch.groupName
      : previousRecord
        ? previousRecord.group_name
        : GROUPS.includes(requestedGroup)
          ? requestedGroup
          : session.group_name;

    const existingInSession = db.prepare(`
      SELECT id, student_id, student_name, group_name, status, marked_at
      FROM attendance
      WHERE session_id = ?
        AND (student_id = ? OR LOWER(TRIM(student_name)) = LOWER(?))
      LIMIT 1
    `).get(sessionId, assignedStudentId, cleanStudentName);

    if (existingInSession) {
      return res.status(409).json({
        error: `«${cleanStudentName}» (${existingInSession.student_id}) бұл сабақта әлдеқашан белгіленген. Қайта кіруге болмайды!`
      });
    }

    const now = new Date();
    const markedAt = now.toISOString();
    const timing = evaluateAttendanceStatus(now);

    db.prepare(`
      INSERT INTO attendance (session_id, student_id, student_name, group_name, status, marked_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(sessionId, assignedStudentId, cleanStudentName, assignedGroupName, timing.status, markedAt);

    return res.status(201).json({
      ok: true,
      message:
        timing.status === 'Кешікті'
          ? 'Белгіленді — сабақ уақытында кіргендіктен «Кешікті» деп тіркелді!'
          : 'Белгіленді — «Уақытында» деп тіркелді!',
      record: {
        student_id: assignedStudentId,
        student_name: cleanStudentName,
        group_name: assignedGroupName,
        status: timing.status,
        period_name: timing.periodName,
        marked_at: markedAt,
        course_name: session.course_name
      }
    });
  } catch (err) {
    if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({
        error: 'Бұл студент осы сессияда әлдеқашан белгіленген. Қайта кіруге болмайды!'
      });
    }
    console.error('Check-in error:', err);
    return res.status(500).json({ error: 'Серверде қате шықты.' });
  }
});

app.listen(PORT, () => {
  console.log(`Сервер іске қосылды: http://localhost:${PORT}`);
});
