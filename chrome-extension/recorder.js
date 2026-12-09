const PART_SIZE_BYTES = 5 * 1024 * 1024; // 5MB mínimo do R2 multipart

const statusBadge = document.getElementById('statusBadge');
const errorBox = document.getElementById('errorBox');
const setupSection = document.getElementById('setupSection');
const recordingSection = document.getElementById('recordingSection');
const doneSection = document.getElementById('doneSection');
const titleInput = document.getElementById('titleInput');
const modeSelect = document.getElementById('modeSelect');
const qualitySelect = document.getElementById('qualitySelect');
const micCheck = document.getElementById('micCheck');
const sysAudioCheck = document.getElementById('sysAudioCheck');
const startBtn = document.getElementById('startBtn');
const pauseBtn = document.getElementById('pauseBtn');
const stopBtn = document.getElementById('stopBtn');
const pipBtn = document.getElementById('pipBtn');
const newRecBtn = document.getElementById('newRecBtn');
const previewVideo = document.getElementById('previewVideo');
const timerDisplay = document.getElementById('timerDisplay');
const recIndicator = document.getElementById('recIndicator');
const uploadInfo = document.getElementById('uploadInfo');
const doneInfo = document.getElementById('doneInfo');

let authToken = '';
let apiBaseUrl = '';
let mediaRecorder = null;
let screenStream = null;
let micStream = null;
let audioCtx = null;
let sessionUuid = null;
let recordingState = 'idle';
let elapsedSeconds = 0;
let timerInterval = null;
let pipWindow = null;

let pendingBlobs = [];
let pendingBytes = 0;
let nextPartNumber = 1;
let uploadedParts = [];
let uploadedBytes = 0;
let uploadChain = Promise.resolve();

function buildDefaultTitle() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `Aula ${dd}/${mm} ${hh}:${min}`;
}

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.classList.add('hidden');
  errorBox.textContent = '';
}

async function setState(state) {
  recordingState = state;
  statusBadge.className = `badge ${state}`;
  statusBadge.textContent =
    state === 'recording'
      ? 'Gravando'
      : state === 'paused'
        ? 'Pausado'
        : state === 'uploading'
          ? 'Enviando'
          : 'Pronto';

  await chrome.runtime.sendMessage({ type: 'SET_RECORDING_STATE', state }).catch(() => {});
  updatePipWindow();
}

async function apiFetch(path, options = {}) {
  const res = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: `Bearer ${authToken}`,
      ...(options.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json.message || `Erro HTTP ${res.status}`);
  }
  return json;
}

async function uploadPart(blob, partNumber) {
  const presignRes = await apiFetch(`/recordings/sessions/${sessionUuid}/parts/presign`, {
    method: 'POST',
    body: JSON.stringify({ part_numbers: [partNumber] }),
  });
  const partInfo = (presignRes.data?.parts || [])[0];
  if (!partInfo?.upload_url) {
    throw new Error('Não foi possível obter URL de envio para o R2.');
  }

  const putRes = await fetch(partInfo.upload_url, {
    method: 'PUT',
    body: blob,
  });
  if (!putRes.ok) {
    throw new Error(`Falha ao enviar parte ${partNumber} ao R2 (HTTP ${putRes.status}).`);
  }

  const rawEtag = putRes.headers.get('ETag') || putRes.headers.get('etag');
  if (!rawEtag) {
    throw new Error('ETag não retornado pelo R2. Verifique ExposeHeaders: ["ETag"] no CORS.');
  }
  const etag = rawEtag.replace(/"/g, '');

  await apiFetch(`/recordings/sessions/${sessionUuid}/parts/ack`, {
    method: 'POST',
    body: JSON.stringify({
      part_number: partNumber,
      etag,
      size_bytes: blob.size,
      duration_seconds: elapsedSeconds,
    }),
  });

  uploadedParts.push({ part_number: partNumber, etag });
  uploadedBytes += blob.size;
  uploadInfo.textContent = `Salvo na nuvem: ${formatBytes(uploadedBytes)} (${uploadedParts.length} parte(s))`;
}

function enqueueFlush(force = false) {
  if (pendingBytes === 0) return;

  // Cloudflare R2 exige que todas as partes não-finais tenham exatamente PART_SIZE_BYTES
  while (pendingBytes >= PART_SIZE_BYTES) {
    const combined = new Blob(pendingBlobs, { type: mediaRecorder?.mimeType || 'video/webm' });
    const partBlob = combined.slice(0, PART_SIZE_BYTES, combined.type);
    const remainder = combined.slice(PART_SIZE_BYTES);
    pendingBlobs = remainder.size > 0 ? [remainder] : [];
    pendingBytes = remainder.size;
    const partNum = nextPartNumber++;

    uploadChain = uploadChain
      .then(() => uploadPart(partBlob, partNum))
      .catch((err) => showError(err.message));
  }

  if (force && pendingBytes > 0) {
    const finalBlob = new Blob(pendingBlobs, { type: mediaRecorder?.mimeType || 'video/webm' });
    pendingBlobs = [];
    pendingBytes = 0;
    const partNum = nextPartNumber++;

    uploadChain = uploadChain
      .then(() => uploadPart(finalBlob, partNum))
      .catch((err) => showError(err.message));
  }
}

function cleanupStreams() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  screenStream?.getTracks().forEach((t) => t.stop());
  micStream?.getTracks().forEach((t) => t.stop());
  screenStream = null;
  micStream = null;
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
  previewVideo.srcObject = null;
  if (pipWindow && !pipWindow.closed) {
    pipWindow.close();
    pipWindow = null;
  }
}

async function startRecording() {
  clearError();
  const stored = await chrome.storage.local.get(['authToken', 'apiBaseUrl']);
  authToken = stored.authToken || '';
  apiBaseUrl = (stored.apiBaseUrl || '').replace(/\/+$/, '');

  if (!authToken || !apiBaseUrl) {
    showError('Sessão expirada. Faça login novamente pelo ícone da extensão.');
    return;
  }

  const mode = modeSelect.value;
  const quality = qualitySelect.value;
  const maxW = quality === '1080p' ? 1920 : 1280;
  const maxH = quality === '1080p' ? 1080 : 720;

  try {
    // Chama getDisplayMedia primeiro para manter a ativação transitória do clique
    if (mode === 'screen') {
      screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 }, width: { ideal: maxW }, height: { ideal: maxH } },
        audio: sysAudioCheck.checked,
      });

      if (micCheck.checked) {
        micStream = await navigator.mediaDevices
          .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false })
          .catch(() => null);
      }
    } else {
      screenStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: maxW }, height: { ideal: maxH }, frameRate: { ideal: 30, max: 30 } },
        audio: micCheck.checked,
      });
    }

    // Mixa áudio via Web Audio API (createMediaStreamDestination)
    const tracks = [...screenStream.getVideoTracks()];
    const sysAudio = screenStream.getAudioTracks();
    const micAudio = micStream?.getAudioTracks() || [];

    if (sysAudio.length > 0 || micAudio.length > 0) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      if (sysAudio.length > 0) {
        audioCtx.createMediaStreamSource(new MediaStream([sysAudio[0]])).connect(dest);
      }
      if (micAudio.length > 0) {
        audioCtx.createMediaStreamSource(new MediaStream([micAudio[0]])).connect(dest);
      }
      const mixed = dest.stream.getAudioTracks()[0];
      if (mixed) tracks.push(mixed);
    }

    const combinedStream = new MediaStream(tracks);
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';

    const title = titleInput.value.trim() || buildDefaultTitle();
    const sessionRes = await apiFetch('/recordings/sessions', {
      method: 'POST',
      body: JSON.stringify({
        filename: `${title}.webm`,
        title,
        mime_type: 'video/webm',
        mode,
        source: 'chrome_extension',
        quality,
      }),
    });

    sessionUuid = sessionRes.data?.uuid || sessionRes.uuid;
    if (!sessionUuid) {
      throw new Error('Servidor não retornou UUID da sessão de gravação.');
    }

    pendingBlobs = [];
    pendingBytes = 0;
    nextPartNumber = 1;
    uploadedParts = [];
    uploadedBytes = 0;
    uploadChain = Promise.resolve();
    elapsedSeconds = 0;

    mediaRecorder = new MediaRecorder(combinedStream, {
      mimeType,
      videoBitsPerSecond: quality === '1080p' ? 4_000_000 : 2_500_000,
    });

    mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        pendingBlobs.push(ev.data);
        pendingBytes += ev.data.size;
        enqueueFlush(false);
      }
    };

    const videoTrack = screenStream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener('ended', () => {
        if (recordingState === 'recording' || recordingState === 'paused') {
          void stopRecording();
        }
      });
    }

    previewVideo.srcObject = combinedStream;
    mediaRecorder.start(5000);

    timerInterval = setInterval(() => {
      if (recordingState === 'recording') {
        elapsedSeconds++;
        timerDisplay.textContent = formatDuration(elapsedSeconds);
        updatePipWindow();
      }
    }, 1000);

    setupSection.classList.add('hidden');
    doneSection.classList.add('hidden');
    recordingSection.classList.remove('hidden');
    await setState('recording');
  } catch (err) {
    cleanupStreams();
    showError(err.message || 'Erro ao iniciar gravação.');
    await setState('idle');
  }
}

async function togglePause() {
  if (!mediaRecorder) return;
  if (recordingState === 'recording') {
    mediaRecorder.pause();
    recIndicator.textContent = '❚❚ PAUSA';
    recIndicator.style.color = '#fbbf24';
    pauseBtn.textContent = 'Retomar (Alt+Shift+P)';
    await setState('paused');
  } else if (recordingState === 'paused') {
    mediaRecorder.resume();
    recIndicator.textContent = '● REC';
    recIndicator.style.color = '#fb7185';
    pauseBtn.textContent = 'Pausar (Alt+Shift+P)';
    await setState('recording');
  }
}

async function stopRecording() {
  if (!mediaRecorder || (recordingState !== 'recording' && recordingState !== 'paused')) return;

  await setState('uploading');
  stopBtn.disabled = true;
  pauseBtn.disabled = true;
  uploadInfo.textContent = 'Finalizando envio para o Cloudflare R2...';

  try {
    await new Promise((resolve) => {
      mediaRecorder.onstop = resolve;
      mediaRecorder.stop();
    });

    enqueueFlush(true);
    await uploadChain;

    await apiFetch(`/recordings/sessions/${sessionUuid}/complete`, {
      method: 'POST',
      body: JSON.stringify({
        duration_seconds: Math.max(1, elapsedSeconds),
        title: titleInput.value.trim() || buildDefaultTitle(),
        parts: uploadedParts,
      }),
    });

    cleanupStreams();
    recordingSection.classList.add('hidden');
    doneSection.classList.remove('hidden');
    doneInfo.textContent = `Duração: ${formatDuration(elapsedSeconds)} • Enviado: ${formatBytes(uploadedBytes)}. Já disponível na Mediateca!`;
    await setState('idle');
  } catch (err) {
    cleanupStreams();
    showError(err.message || 'Erro ao finalizar gravação.');
    await setState('idle');
  } finally {
    stopBtn.disabled = false;
    pauseBtn.disabled = false;
  }
}

async function openPip() {
  if (!('documentPictureInPicture' in window)) {
    showError('Seu navegador não suporta janela flutuante (Document Picture-in-Picture). Use os atalhos Alt+Shift+P e Alt+Shift+S.');
    return;
  }
  if (pipWindow && !pipWindow.closed) return;

  pipWindow = await window.documentPictureInPicture.requestWindow({
    width: 280,
    height: 76,
  });

  pipWindow.document.body.style.cssText =
    'margin:0;background:#0f172a;color:#f8fafc;font-family:sans-serif;display:flex;align-items:center;justify-content:space-between;padding:10px 12px;height:100vh;box-sizing:border-box;';

  const timeEl = pipWindow.document.createElement('span');
  timeEl.id = 'pipTime';
  timeEl.style.cssText = 'font-family:monospace;font-weight:700;font-size:15px;';
  timeEl.textContent = formatDuration(elapsedSeconds);

  const actions = pipWindow.document.createElement('div');
  actions.style.cssText = 'display:flex;gap:6px;';

  const pBtn = pipWindow.document.createElement('button');
  pBtn.id = 'pipPause';
  pBtn.textContent = recordingState === 'paused' ? 'Retomar' : 'Pausar';
  pBtn.style.cssText = 'background:#334155;color:#fff;border:none;border-radius:6px;padding:6px 10px;cursor:pointer;font-weight:600;font-size:12px;';
  pBtn.onclick = () => void togglePause();

  const sBtn = pipWindow.document.createElement('button');
  sBtn.textContent = 'Concluir';
  sBtn.style.cssText = 'background:#e11d48;color:#fff;border:none;border-radius:6px;padding:6px 10px;cursor:pointer;font-weight:600;font-size:12px;';
  sBtn.onclick = () => void stopRecording();

  actions.append(pBtn, sBtn);
  pipWindow.document.body.append(timeEl, actions);
}

function updatePipWindow() {
  if (!pipWindow || pipWindow.closed) return;
  const timeEl = pipWindow.document.getElementById('pipTime');
  const pBtn = pipWindow.document.getElementById('pipPause');
  if (timeEl) timeEl.textContent = formatDuration(elapsedSeconds);
  if (pBtn) pBtn.textContent = recordingState === 'paused' ? 'Retomar' : 'Pausar';
}

// Recebe atalhos globais do service worker
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'COMMAND') {
    if (message.command === 'toggle-pause') void togglePause();
    if (message.command === 'stop-recording') void stopRecording();
  }
});

startBtn.addEventListener('click', () => void startRecording());
pauseBtn.addEventListener('click', () => void togglePause());
stopBtn.addEventListener('click', () => void stopRecording());
pipBtn.addEventListener('click', () => void openPip());
newRecBtn.addEventListener('click', () => {
  doneSection.classList.add('hidden');
  setupSection.classList.remove('hidden');
  titleInput.value = buildDefaultTitle();
});

titleInput.value = buildDefaultTitle();
