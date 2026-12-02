const checkInForm = document.getElementById('checkin-form');
const studentNameInput = document.getElementById('student-name');
const studentIdInput = document.getElementById('student-id');
const autoIdBadge = document.getElementById('auto-id-badge');
const statusBox = document.getElementById('checkin-status');
const submitBtn = document.getElementById('checkin-submit-btn');
const sessionInfoEl = document.getElementById('session-info');

const STORAGE_KEY_BY_NAME = 'qr_attendance_student_ids_v1';
const STORAGE_KEY_LAST_NAME = 'qr_attendance_last_student_name_v1';

const params = new URLSearchParams(window.location.search);
const sessionId = (params.get('sessionId') || '').trim();
const token = (params.get('token') || '').trim();

let loadedSessionText = '';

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

function formatCleanName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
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
  const cleanName = formatCleanName(rawName);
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

function setSessionText(text, isLoaded = false) {
  if (!sessionInfoEl) return;
  if (isLoaded) {
    loadedSessionText = text;
  }
  sessionInfoEl.textContent = text;
}

async function loadSessionDetails() {
  if (!sessionId) {
    setSessionText('Сессия ID табылмады. Экрандағы QR-кодты қайта сканерлеңіз.', false);
    return;
  }

  if (!loadedSessionText) {
    setSessionText('Сессия деректері жүктелуде...', false);
  }

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/attendance`, {
      cache: 'no-store'
    });
    const data = await res.json();

    if (!res.ok || !data.session) {
      if (!loadedSessionText) {
        setSessionText(data.error || 'Сессия деректерін алу мүмкін болмады.', false);
      }
      return;
    }

    const courseName = data.session.course_name || 'Пән көрсетілмеген';
    const groupName = data.session.group_name || 'Топ көрсетілмеген';
    const statusLabel = data.session.is_active ? 'Белсенді' : 'Аяқталған';
    setSessionText(`Пән: ${courseName} | Топ: ${groupName} (${statusLabel})`, true);
  } catch (err) {
    if (!loadedSessionText) {
      setSessionText('Сессия деректерін жүктеу кезінде желі қатесі шықты.', false);
    }
  }
}

function showStatus(message, isError = false) {
  if (!statusBox) return;
  statusBox.textContent = message;
  statusBox.classList.remove('hidden', 'error', 'success');
  statusBox.classList.add(isError ? 'error' : 'success');

  if (loadedSessionText && sessionInfoEl && sessionInfoEl.textContent !== loadedSessionText) {
    sessionInfoEl.textContent = loadedSessionText;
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

    const cleanName = studentNameInput ? formatCleanName(studentNameInput.value) : '';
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
        showStatus(`Белгіленді! ${data.message || 'Сабаққа қатысуыңыз тіркелді.'} (ID: ${assignedId})`, false);
      }

      await loadSessionDetails();
    } catch (err) {
      showStatus('Серверге қосылу мүмкін болмады.', true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}

loadSessionDetails();
initSavedStudent();
