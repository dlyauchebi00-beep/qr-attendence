const createSessionForm = document.getElementById('create-session-form');
const courseNameInput = document.getElementById('course-name');
const groupNameSelect = document.getElementById('group-name');
const openSessionBtn = document.getElementById('open-session-btn');
const qrSection = document.getElementById('qr-section');
const qrCanvas = document.getElementById('qr-canvas');
const activeSessionLabel = document.getElementById('active-session-label');
const countdownEl = document.getElementById('countdown');
const closeSessionBtn = document.getElementById('close-session-btn');
const exportCsvLink = document.getElementById('export-csv-link');
const attendanceCountEl = document.getElementById('attendance-count');
const attendanceTbody = document.getElementById('attendance-tbody');
const teacherStatusEl = document.getElementById('teacher-status');
const rosterContainer = document.getElementById('roster-container');

let currentSessionId = null;
let expiresAtUnix = null;
let tokenRefreshInterval = null;
let countdownInterval = null;
let attendancePollInterval = null;

function showTeacherMessage(msg, isError = false) {
  if (!teacherStatusEl) return;
  teacherStatusEl.textContent = msg;
  teacherStatusEl.classList.remove('hidden', 'error', 'success');
  teacherStatusEl.classList.add(isError ? 'error' : 'success');
}

function updateCountdownText() {
  if (!countdownEl || !expiresAtUnix) return;
  const nowUnix = Math.floor(Date.now() / 1000);
  const remaining = Math.max(0, expiresAtUnix - nowUnix);
  countdownEl.textContent = `${remaining} сек`;
}

async function renderQrCode(qrUrl) {
  if (!qrCanvas) return;

  if (window.QRCode && typeof window.QRCode.toCanvas === 'function') {
    await window.QRCode.toCanvas(qrCanvas, qrUrl, {
      width: 240,
      margin: 2
    });
    return;
  }

  // Егер сыртқы QR кітапханасы баяу жүктелсе, резервті сурет/сілтеме көрсету
  const ctx = qrCanvas.getContext('2d');
  if (ctx) {
    qrCanvas.width = 240;
    qrCanvas.height = 80;
    ctx.clearRect(0, 0, 240, 80);
    ctx.fillStyle = '#0f172a';
    ctx.font = '12px sans-serif';
    ctx.fillText('QR сілтемесі дайын:', 12, 26);
    ctx.fillStyle = '#2563eb';
    ctx.fillText(qrUrl.slice(0, 34) + '...', 12, 50);
  }
}

async function fetchAndRenderQr() {
  if (!currentSessionId) return;

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(currentSessionId)}/token`, {
      cache: 'no-store'
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = {};
    }

    if (!res.ok) {
      showTeacherMessage(data.error || 'QR-код токенін алу мүмкін болмады.', true);
      return;
    }

    expiresAtUnix = data.expiresAtUnix;
    updateCountdownText();

    const qrUrl = `${window.location.origin}/student.html?sessionId=${encodeURIComponent(currentSessionId)}&token=${encodeURIComponent(data.token)}`;
    await renderQrCode(qrUrl);
  } catch (err) {
    showTeacherMessage('QR-кодты жаңарту кезінде желі қатесі шықты.', true);
  }
}

async function fetchAttendanceList() {
  if (!currentSessionId) return;

  try {
    const res = await fetch(`/api/sessions/${encodeURIComponent(currentSessionId)}/attendance`, {
      cache: 'no-store'
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch (_) {
      data = {};
    }

    if (!res.ok || !Array.isArray(data.records)) return;

    if (attendanceCountEl) {
      attendanceCountEl.textContent = data.records.length;
    }

    if (!attendanceTbody) return;

    if (data.records.length === 0) {
      attendanceTbody.innerHTML = '<tr><td colspan="5">Әзірге ешкім белгіленген жоқ</td></tr>';
      return;
    }

    attendanceTbody.innerHTML = data.records
      .map((rec, index) => {
        const timeStr = new Date(rec.marked_at).toLocaleTimeString('kk-KZ', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        });
        const statusText = rec.status || 'Уақытында';
        const statusStyle =
          statusText === 'Кешікті'
            ? 'color:#b91c1c;font-weight:700;'
            : 'color:#15803d;font-weight:700;';

        return `
          <tr>
            <td>${data.records.length - index}</td>
            <td>${rec.student_id}</td>
            <td>${rec.student_name} (${rec.group_name || '-'})</td>
            <td style="${statusStyle}">${statusText}</td>
            <td>${timeStr}</td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    console.error('Attendance fetch error:', err);
  }
}

function startSessionIntervals() {
  clearInterval(tokenRefreshInterval);
  clearInterval(countdownInterval);
  clearInterval(attendancePollInterval);

  tokenRefreshInterval = setInterval(fetchAndRenderQr, 120000);
  countdownInterval = setInterval(updateCountdownText, 1000);
  attendancePollInterval = setInterval(fetchAttendanceList, 3000);
}

async function loadRosterPreview() {
  if (!rosterContainer) return;
  try {
    const res = await fetch('/api/meta', { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.roster) || !Array.isArray(data.groups)) return;

    rosterContainer.innerHTML = data.groups
      .map((grp) => {
        const list = data.roster
          .filter((s) => s.groupName === grp)
          .map((s) => `<li>${s.studentName}</li>`)
          .join('');
        return `
          <div class="roster-col">
            <strong>${grp} (25)</strong>
            <ul>${list}</ul>
          </div>
        `;
      })
      .join('');
  } catch (_) {
    rosterContainer.textContent = 'Тізімді жүктеу мүмкін болмады.';
  }
}

if (createSessionForm) {
  createSessionForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const courseName = courseNameInput ? courseNameInput.value.trim() : '';
    const groupName = groupNameSelect ? groupNameSelect.value.trim() : 'SW-511b';

    if (!courseName) {
      showTeacherMessage('Пән атауын міндетті түрде енгізіңіз.', true);
      return;
    }

    if (openSessionBtn) openSessionBtn.disabled = true;

    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseName, groupName })
      });

      const rawText = await res.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch (_) {
        data = {};
      }

      if (!res.ok || !data.sessionId) {
        showTeacherMessage(data.error || `Сессия ашу қатесі (${res.status}).`, true);
        return;
      }

      currentSessionId = data.sessionId;
      if (qrSection) qrSection.classList.remove('hidden');
      if (activeSessionLabel) {
        activeSessionLabel.textContent = `Белсенді сессия — Пән: ${data.courseName} | Топ: ${data.groupName}`;
      }
      if (exportCsvLink) {
        exportCsvLink.href = `/api/sessions/${encodeURIComponent(currentSessionId)}/export.csv`;
      }

      showTeacherMessage('Сабақ сессиясы сәтті ашылды! QR-кодты экраннан көрсетіңіз.', false);

      await fetchAndRenderQr();
      await fetchAttendanceList();
      startSessionIntervals();
    } catch (err) {
      showTeacherMessage('Серверге байланысу мүмкін болмады. Бетті жаңартып қайта көріңіз.', true);
    } finally {
      if (openSessionBtn) openSessionBtn.disabled = false;
    }
  });
}

if (closeSessionBtn) {
  closeSessionBtn.addEventListener('click', async () => {
    if (!currentSessionId) return;

    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(currentSessionId)}/close`, {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok) {
        showTeacherMessage(data.error || 'Сессияны жабу мүмкін болмады.', true);
        return;
      }

      clearInterval(tokenRefreshInterval);
      clearInterval(countdownInterval);
      showTeacherMessage('Сессия жабылды.', false);
      await fetchAttendanceList();
    } catch (err) {
      showTeacherMessage('Сессияны жабу кезінде қате шықты.', true);
    }
  });
}

loadRosterPreview();
