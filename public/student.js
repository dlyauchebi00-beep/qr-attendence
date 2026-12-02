const checkinForm = document.getElementById('checkin-form');
const studentIdInput = document.getElementById('student-id');
const studentNameInput = document.getElementById('student-name');
const sessionIdInput = document.getElementById('session-id');
const tokenInput = document.getElementById('token');
const sessionStatus = document.getElementById('session-status');
const submitBtn = document.getElementById('submit-btn');
const resultBox = document.getElementById('result-box');

const startScanBtn = document.getElementById('start-scan-btn');
const stopScanBtn = document.getElementById('stop-scan-btn');

let html5QrCode = null;

function showResult(type, message) {
  resultBox.className = `alert ${type}`;
  resultBox.textContent = message;
  resultBox.classList.remove('hidden');
}

function applyUrlOrQrData(rawText) {
  try {
    const parsedUrl = new URL(rawText);
    const sId = parsedUrl.searchParams.get('sessionId');
    const tok = parsedUrl.searchParams.get('token');

    if (sId && tok) {
      sessionIdInput.value = sId;
      tokenInput.value = tok;
      sessionStatus.textContent = `Сессия анықталды: ${sId}`;
      return true;
    }
  } catch (e) {
  }
  return false;
}

const params = new URLSearchParams(window.location.search);
const initialSessionId = params.get('sessionId');
const initialToken = params.get('token');

if (initialSessionId && initialToken) {
  sessionIdInput.value = initialSessionId;
  tokenInput.value = initialToken;
  sessionStatus.textContent = `Сессия анықталды: ${initialSessionId}`;
} else {
  sessionStatus.textContent = 'QR-кодты сканерлеңіз немесе оқытушы берген сілтемемен кіріңіз.';
}

const savedStudentId = localStorage.getItem('student_id');
const savedStudentName = localStorage.getItem('student_name');
if (savedStudentId) studentIdInput.value = savedStudentId;
if (savedStudentName) studentNameInput.value = savedStudentName;

startScanBtn.addEventListener('click', async () => {
  if (!window.Html5Qrcode) {
    showResult('error', 'QR сканер кітапханасы жүктелмеді.');
    return;
  }

  try {
    html5QrCode = new Html5Qrcode('qr-reader');
    await html5QrCode.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      async (decodedText) => {
        const ok = applyUrlOrQrData(decodedText);
        if (ok) {
          showResult('success', 'QR-код оқылды! Енді мәліметтеріңізді растап, батырманы басыңыз.');
          await stopScanner();
        }
      },
      () => {}
    );

    startScanBtn.classList.add('hidden');
    stopScanBtn.classList.remove('hidden');
  } catch (err) {
    showResult('error', 'Камераны қосу мүмкін болмады. Браузер рұқсатын және HTTPS қосылымын тексеріңіз.');
  }
});

async function stopScanner() {
  if (html5QrCode && html5QrCode.isScanning) {
    await html5QrCode.stop();
    await html5QrCode.clear();
  }
  stopScanBtn.classList.add('hidden');
  startScanBtn.classList.remove('hidden');
}

stopScanBtn.addEventListener('click', stopScanner);

checkinForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const sessionId = sessionIdInput.value.trim();
  const token = tokenInput.value.trim();
  const studentId = studentIdInput.value.trim();
  const studentName = studentNameInput.value.trim();

  if (!sessionId || !token) {
    showResult('error', 'Белсенді QR-код табылмады. Жаңа QR-кодты сканерлеңіз.');
    return;
  }

  submitBtn.disabled = true;

  try {
    const res = await fetch('/api/attendance/check-in', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, token, studentId, studentName })
    });

    const data = await res.json();
    if (!res.ok) {
      showResult('error', data.error || 'Белгілену сәтсіз аяқталды.');
      submitBtn.disabled = false;
      return;
    }

    localStorage.setItem('student_id', studentId);
    localStorage.setItem('student_name', studentName);

    showResult(
      'success',
      `${data.message} (${data.record.course_name} — ${data.record.group_name})`
    );
  } catch (err) {
    showResult('error', 'Сервермен байланыс үзілді.');
  } finally {
    submitBtn.disabled = false;
  }
});
