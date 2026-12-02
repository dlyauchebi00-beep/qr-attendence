const checkInForm = document.getElementById('checkin-form');
const studentNameInput = document.getElementById('student-name');
const studentIdInput = document.getElementById('student-id');
const autoIdBadge = document.getElementById('auto-id-badge');
const statusBox = document.getElementById('checkin-status');
const submitBtn = document.getElementById('checkin-submit-btn');

const sessionInfoEl =
  document.getElementById('session-info') ||
  document.getElementById('session-details') ||
  document.getElementById('session-meta');

const STORAGE_KEY_BY_NAME = 'qr_attendance_student_ids_v1';
const STORAGE_KEY_LAST_NAME = 'qr_attendance_last_student_name_v1';

const params = new URLSearchParams(window.location.search);
const sessionId = params.get('sessionId') || '';
const token = params.get('token') || '';

function loadIdMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_BY_NAME);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveIdMap(map) {
  try {
    localStorage.setItem(STORAGE_KEY_BY_NAME, JSON.stringify(map));
  } catch (err) {
  }
}

function normalizeNameKey(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function generateStudentId() {
  const randomNum = Math.floor(100000 + Math.random() * 900000);
  return `STU-${randomNum}`;
}

function setStudentIdDisplay(id, isExisting = false) {
  if (studentIdInput) {
    studentIdInput.value = id;
    studentIdInput.readOnly = true;
  }
  if (autoIdBadge) {
    autoIdBadge.textContent = id
      ? (isExisting ? `Сақталған ID: ${id}` : `Жаңа ID берілді: ${id}`)
      : 'Аты-жөнді жазғанда ID автоматты шығады';
  }
}

function syncIdForName(rawName, createIfMissing = true) {
  const cleanName = String(rawName || '').trim().replace(/\s+/g, ' ');
  const key = normalizeNameKey(cleanName);

  if (!key) {
    setStudentIdDisplay('', false);
    return '';
  }

  const map = loadIdMap();
  if (map[key]) {
    setStudentIdDisplay(map[key], true);
    return map[key];
  }

  if (!createIfMissing) {
    setStudentIdDisplay('', false);
    return '';
  }

  const newId = generateStudentId();
  map[key] = newId;
  saveIdMap(map);
  setStudentIdDisplay(newId, false);
  return newId;
}

function showStatus(message, isError = false) {
  if (!statusBox) return;
  statusBox.textContent = message;
  statusBox.classList.remove('hidden', 'error', 'success');
  statusBox.classList.add(isError ? 'error' : 'success');
}

function setSessionText(text) {
  if (sessionInfoEl) {
    sessionInfoEl.textContent = text;
  }
}

async function loadSessionDetails() {
  if (!sessionId) {
    setSessionText('Сессия ID табылмады. QR-кодты қайта сканерлеңіз.');
    return;
  }

  setSessionText('Сессия деректері жүктелуде...');

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/attendance`);
    const data = await res.json();

    if (!res.ok || !data.session) {
      setSessionText(data.error || 'Сессия деректерін алу мүмкін болмады.');
      return;
    }

    const { course_name, group_name, is_active } = data.session;
    const statusText = is_active ? 'Белсенді' : 'Аяқталған';
    setSessionText(`Пән: ${course_name} | Топ: ${group_name} (${statusText})`);
  } catch (err) {
    setSessionText('Сессия деректерін жүктеу кезінде желі қатесі шықты.');
  }
}

function initSavedStudent() {
  try {
    const lastName = localStorage.getItem(STORAGE_KEY_LAST_NAME);
    if (lastName && studentNameInput) {
      studentNameInput.value = lastName;
      syncIdForName(lastName, true);
    }
  } catch (err) {
  }
}

if (studentNameInput) {
  studentNameInput.addEventListener('input', () => {
    const val = studentNameInput.value.trim();
    if (val.length >= 2) {
      syncIdForName(val, true);
    } else {
      syncIdForName(val, false);
    }
  });

  studentNameInput.addEventListener('blur', () => {
    const val = studentNameInput.value.trim();
    if (val.length >= 2) {
      syncIdForName(val, true);
    }
  });
}

if (checkInForm) {
  checkInForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const cleanName = studentNameInput ? studentNameInput.value.trim().replace(/\s+/g, ' ') : '';
    if (cleanName.length < 2) {
      showStatus('Аты-жөніңізді толық және дұрыс енгізіңіз.', true);
      return;
    }

    const assignedId = syncIdForName(cleanName, true);

    try {
      localStorage.setItem(STORAGE_KEY_LAST_NAME, cleanName);
    } catch (err) {
    }

    if (!sessionId || !token) {
      showStatus('QR-код сілтемесі толық емес. Экрандағы QR-кодты қайта сканерлеңіз.', true);
      return;
    }

    if (submitBtn) submitBtn.disabled = true;

    try {
      const res = await fetch('/api/attendance/check-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          token,
          studentId: assignedId,
          studentName: cleanName
        })
      });

      const data = await res.json();
      if (!res.ok) {
        showStatus(data.error || 'Белгілену сәтсіз аяқталды.', true);
      } else {
        showStatus(`${data.message || 'Сабаққа қатысуыңыз тіркелді!'} (ID: ${assignedId})`, false);
      }
    } catch (err) {
      showStatus('Серверге қосылу мүмкін болмады.', true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

loadSessionDetails();
initSavedStudent();
