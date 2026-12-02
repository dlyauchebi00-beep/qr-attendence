const checkInForm = document.getElementById('checkin-form');
const studentNameInput = document.getElementById('student-name');
const studentGroupSelect = document.getElementById('student-group');
const studentIdInput = document.getElementById('student-id');
const autoIdBadge = document.getElementById('auto-id-badge');
const statusBox = document.getElementById('checkin-status');
const submitBtn = document.getElementById('checkin-submit-btn');
const sessionInfoEl = document.getElementById('session-info');

const STORAGE_KEY_BY_NAME = 'qr_attendance_student_profile_v2';
const STORAGE_KEY_LAST_NAME = 'qr_attendance_last_student_name_v2';

const params = new URLSearchParams(window.location.search);
const sessionId = (params.get('sessionId') || '').trim();
const token = (params.get('token') || '').trim();

let loadedSessionText = '';
let lookupTimer = null;

function formatCleanName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function normalizeNameKey(name) {
  return formatCleanName(name).toLowerCase();
}

function loadProfileMap() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_BY_NAME);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveProfileMap(map) {
  try {
    localStorage.setItem(STORAGE_KEY_BY_NAME, JSON.stringify(map));
  } catch (err) {
  }
}

function fallbackDeterministicId(cleanName) {
  let hash = 2166136261;
  const str = cleanName.toLowerCase();
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = (Math.abs(hash) % 900000) + 100000;
  return `STU-${num}`;
}

function applyStudentDisplay({ id, groupName, noteText }) {
  if (studentIdInput) {
    studentIdInput.value = id || '';
    studentIdInput.readOnly = true;
  }
  if (studentGroupSelect && groupName) {
    const exists = Array.from(studentGroupSelect.options).some((opt) => opt.value === groupName);
    if (exists) {
      studentGroupSelect.value = groupName;
    }
  }
  if (autoIdBadge) {
    autoIdBadge.textContent = noteText || 'Аты-жөнді жазғанда ID мен топ автоматты шығады';
  }
}

async function resolveStudentProfile(rawName) {
  const cleanName = formatCleanName(rawName);
  const key = normalizeNameKey(cleanName);

  if (key.length < 2) {
    applyStudentDisplay({
      id: '',
      groupName: '',
      noteText: 'Аты-жөнді жазғанда ID мен топ автоматты шығады'
    });
    return null;
  }

  const map = loadProfileMap();
  if (map[key] && map[key].id) {
    applyStudentDisplay({
      id: map[key].id,
      groupName: map[key].groupName || (studentGroupSelect ? studentGroupSelect.value : 'SW-511b'),
      noteText: `Сақталған ID: ${map[key].id} | Топ: ${map[key].groupName || 'SW-511b'}`
    });
  } else {
    const tempId = fallbackDeterministicId(cleanName);
    applyStudentDisplay({
      id: tempId,
      groupName: studentGroupSelect ? studentGroupSelect.value : 'SW-511b',
      noteText: `ID: ${tempId} | Топ тексерілуде...`
    });
  }

  try {
    const res = await fetch(`/api/students/lookup?name=${encodeURIComponent(cleanName)}`, {
      cache: 'no-store'
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.student) {
        const currentKey = normalizeNameKey(studentNameInput ? studentNameInput.value : '');
        if (currentKey !== key) {
          return data.student;
        }

        const resolvedId = data.student.studentId;
        const resolvedGroup = data.student.groupName || (studentGroupSelect ? studentGroupSelect.value : 'SW-511b');

        map[key] = {
          id: resolvedId,
          groupName: resolvedGroup
        };
        saveProfileMap(map);

        applyStudentDisplay({
          id: resolvedId,
          groupName: resolvedGroup,
          noteText: data.student.fromRoster
            ? `Тізімнен табылды — ID: ${resolvedId} | Топ: ${resolvedGroup}`
            : `ID: ${resolvedId} | Топ: ${resolvedGroup}`
        });

        return {
          studentId: resolvedId,
          groupName: resolvedGroup
        };
      }
    }
  } catch (err) {
  }

  const currentMap = loadProfileMap();
  const finalId = (currentMap[key] && currentMap[key].id) || fallbackDeterministicId(cleanName);
  const finalGroup = (currentMap[key] && currentMap[key].groupName) || (studentGroupSelect ? studentGroupSelect.value : 'SW-511b');

  currentMap[key] = { id: finalId, groupName: finalGroup };
  saveProfileMap(currentMap);

  return {
    studentId: finalId,
    groupName: finalGroup
  };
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
      resolveStudentProfile(lastName);
    }
  } catch (err) {
  }
}

if (studentNameInput) {
  studentNameInput.addEventListener('input', () => {
    clearTimeout(lookupTimer);
    lookupTimer = setTimeout(() => {
      resolveStudentProfile(studentNameInput.value);
    }, 180);
  });

  studentNameInput.addEventListener('blur', () => {
    clearTimeout(lookupTimer);
    resolveStudentProfile(studentNameInput.value);
  });
}

if (studentGroupSelect && studentNameInput) {
  studentGroupSelect.addEventListener('change', () => {
    const cleanName = formatCleanName(studentNameInput.value);
    const key = normalizeNameKey(cleanName);
    if (!key) return;
    const map = loadProfileMap();
    const existingId = (map[key] && map[key].id) || fallbackDeterministicId(cleanName);
    map[key] = {
      id: existingId,
      groupName: studentGroupSelect.value
    };
    saveProfileMap(map);
    applyStudentDisplay({
      id: existingId,
      groupName: studentGroupSelect.value,
      noteText: `ID: ${existingId} | Топ: ${studentGroupSelect.value}`
    });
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

    const profile = await resolveStudentProfile(cleanName);
    const assignedId =
      (profile && profile.studentId) ||
      (studentIdInput && studentIdInput.value) ||
      fallbackDeterministicId(cleanName);
    const assignedGroup =
      (profile && profile.groupName) ||
      (studentGroupSelect && studentGroupSelect.value) ||
      'SW-511b';

    try {
      localStorage.setItem(STORAGE_KEY_LAST_NAME, cleanName);
      const map = loadProfileMap();
      map[normalizeNameKey(cleanName)] = { id: assignedId, groupName: assignedGroup };
      saveProfileMap(map);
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
          studentName: cleanName,
          groupName: assignedGroup
        })
      });

      const data = await res.json();
      if (!res.ok) {
        showStatus(data.error || 'Белгілену сәтсіз аяқталды.', true);
      } else {
        const badgeStatus = data.record && data.record.status ? ` [${data.record.status}]` : '';
        showStatus(
          `${data.message || 'Белгіленді!'}${badgeStatus} (ID: ${assignedId}, Топ: ${assignedGroup})`,
          false
        );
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
