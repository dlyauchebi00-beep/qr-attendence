const sessionForm = document.getElementById('session-form');
const courseInput = document.getElementById('course-name');
const groupInput = document.getElementById('group-name');
const createError = document.getElementById('create-error');

const createSessionCard = document.getElementById('create-session-card');
const activeSessionPanel = document.getElementById('active-session-panel');
const sessionTitle = document.getElementById('session-title');
const sessionMeta = document.getElementById('session-meta');
const qrImage = document.getElementById('qr-image');
const qrPlaceholder = document.getElementById('qr-placeholder');
const qrCountdown = document.getElementById('qr-countdown');
const refreshQrBtn = document.getElementById('refresh-qr-btn');
const closeSessionBtn = document.getElementById('close-session-btn');
const exportCsvLink = document.getElementById('export-csv-link');
const attendanceCount = document.getElementById('attendance-count');
const attendanceTbody = document.getElementById('attendance-tbody');

let currentSessionId = null;
let tokenRefreshInterval = null;
let countdownInterval = null;
let attendancePollInterval = null;
let currentExpiresAtUnix = 0;

function showCreateError(msg) {
  createError.textContent = msg;
  createError.classList.remove('hidden');
}

function hideCreateError() {
  createError.classList.add('hidden');
}

async function fetchAndRenderQr() {
  if (!currentSessionId) return;

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(currentSessionId)}/token`);
    const data = await res.json();

    if (!res.ok) {
      qrPlaceholder.textContent = data.error || 'QR-кодты алу мүмкін болмады.';
      qrImage.classList.add('hidden');
      return;
    }

    currentExpiresAtUnix = data.expiresAtUnix;

    const studentUrl = new URL('/student.html', window.location.origin);
    studentUrl.searchParams.set('sessionId', currentSessionId);
    studentUrl.searchParams.set('token', data.token);

    const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(studentUrl.toString())}`;
    qrImage.src = qrApiUrl;
    qrImage.classList.remove('hidden');
    qrPlaceholder.classList.add('hidden');
    updateCountdownText();
  } catch (err) {
    qrPlaceholder.textContent = 'Желі қатесі.';
  }
}

function updateCountdownText() {
  if (!currentExpiresAtUnix) return;
  const nowUnix = Math.floor(Date.now() / 1000);
  const remaining = Math.max(0, currentExpiresAtUnix - nowUnix);
  qrCountdown.textContent = `Кодтың жаңаруына: ${remaining} сек`;
}

async function fetchAttendanceList() {
  if (!currentSessionId) return;

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(currentSessionId)}/attendance`);
    const data = await res.json();
    if (!res.ok) return;

    const records = data.records || [];
    attendanceCount.textContent = String(records.length);

    if (records.length === 0) {
      attendanceTbody.innerHTML = `<tr><td colspan="3" style="color: var(--muted);">Әзірге ешкім белгіленген жоқ.</td></tr>`;
      return;
    }

    attendanceTbody.innerHTML = records.map((r) => `
      <tr>
        <td>${escapeHtml(r.student_id)}</td>
        <td>${escapeHtml(r.student_name)}</td>
        <td>${escapeHtml(new Date(r.marked_at).toLocaleTimeString())}</td>
      </tr>
    `).join('');
  } catch (err) {
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

sessionForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  hideCreateError();

  const courseName = courseInput.value.trim();
  const groupName = groupInput.value.trim();

  try {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ courseName, groupName })
    });

    const data = await res.json();
    if (!res.ok) {
      showCreateError(data.error || 'Сессия ашу мүмкін болмады.');
      return;
    }

    currentSessionId = data.sessionId;
    sessionTitle.textContent = `${data.courseName} (${data.groupName})`;
    sessionMeta.textContent = `Сессия ID: ${data.sessionId}`;
    exportCsvLink.href = `/api/sessions/${encodeURIComponent(currentSessionId)}/export.csv`;

    createSessionCard.classList.add('hidden');
    activeSessionPanel.classList.remove('hidden');

    await fetchAndRenderQr();
    await fetchAttendanceList();

    tokenRefreshInterval = setInterval(fetchAndRenderQr, 120000);
    countdownInterval = setInterval(updateCountdownText, 1000);
    attendancePollInterval = setInterval(fetchAttendanceList, 3000);
  } catch (err) {
    showCreateError('Серверге қосылу мүмкін болмады.');
  }
});

refreshQrBtn.addEventListener('click', fetchAndRenderQr);

closeSessionBtn.addEventListener('click', async () => {
  if (!currentSessionId) return;
  await fetch(`/api/sessions/${encodeURIComponent(currentSessionId)}/close`, { method: 'POST' });

  clearInterval(tokenRefreshInterval);
  clearInterval(countdownInterval);
  clearInterval(attendancePollInterval);

  qrCountdown.textContent = 'Сессия аяқталды.';
  refreshQrBtn.disabled = true;
  closeSessionBtn.disabled = true;
});
