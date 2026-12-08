import type { RecorderState } from './types';

export interface FloatingPipState {
  state: RecorderState;
  elapsedSeconds: number;
  cameraStream?: MediaStream | null;
}

export interface FloatingPipHandle {
  update: (data: FloatingPipState) => void;
  close: () => void;
}

function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function isDocumentPipSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.documentPictureInPicture && typeof window.documentPictureInPicture.requestWindow === 'function')
  );
}

/**
 * Abre uma mini janela flutuante sempre no topo (Document Picture-in-Picture)
 * com controles de Pausar/Retomar, Concluir e preview opcional da webcam.
 */
export async function openFloatingPipControls(
  initial: FloatingPipState,
  callbacks: {
    onTogglePause: () => void;
    onStop: () => void;
    onClose?: () => void;
  }
): Promise<FloatingPipHandle | null> {
  if (!isDocumentPipSupported() || !window.documentPictureInPicture) {
    return null;
  }

  const pipWin = await window.documentPictureInPicture.requestWindow({
    width: 320,
    height: initial.cameraStream ? 220 : 140,
  });

  const doc = pipWin.document;
  doc.title = 'Gravando aula — EADControl';

  const style = doc.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
    body {
      margin: 0;
      padding: 12px;
      background: #09090b;
      color: #fafafa;
      display: flex;
      flex-direction: column;
      gap: 10px;
      height: 100vh;
      justify-content: space-between;
      user-select: none;
    }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    .badge { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; letter-spacing: .04em; }
    .dot { width: 9px; height: 9px; border-radius: 999px; background: #ef4444; }
    .dot.paused { background: #f59e0b; }
    .timer { font-variant-numeric: tabular-nums; font-size: 20px; font-weight: 700; }
    .cam-wrap { flex: 1; display: flex; align-items: center; justify-content: center; overflow: hidden; border-radius: 10px; background: #18181b; }
    video { width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
    .actions { display: flex; gap: 8px; }
    button {
      flex: 1;
      border: 0;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-pause { background: #27272a; color: #fafafa; }
    .btn-pause:hover { background: #3f3f46; }
    .btn-stop { background: #dc2626; color: #ffffff; }
    .btn-stop:hover { background: #b91c1c; }
  `;
  doc.head.appendChild(style);

  const top = doc.createElement('div');
  top.className = 'top';

  const badge = doc.createElement('div');
  badge.className = 'badge';
  const dot = doc.createElement('span');
  dot.className = 'dot';
  const statusText = doc.createElement('span');
  statusText.textContent = 'REC';
  badge.append(dot, statusText);

  const timerEl = doc.createElement('div');
  timerEl.className = 'timer';
  timerEl.textContent = formatClock(initial.elapsedSeconds);
  top.append(badge, timerEl);
  doc.body.appendChild(top);

  let videoEl: HTMLVideoElement | null = null;
  if (initial.cameraStream && initial.cameraStream.getVideoTracks().length > 0) {
    const camWrap = doc.createElement('div');
    camWrap.className = 'cam-wrap';
    videoEl = doc.createElement('video');
    videoEl.srcObject = initial.cameraStream;
    videoEl.muted = true;
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    camWrap.appendChild(videoEl);
    doc.body.appendChild(camWrap);
  }

  const actions = doc.createElement('div');
  actions.className = 'actions';

  const pauseBtn = doc.createElement('button');
  pauseBtn.className = 'btn-pause';
  pauseBtn.type = 'button';
  pauseBtn.textContent = initial.state === 'paused' ? 'Retomar' : 'Pausar';
  pauseBtn.onclick = () => callbacks.onTogglePause();

  const stopBtn = doc.createElement('button');
  stopBtn.className = 'btn-stop';
  stopBtn.type = 'button';
  stopBtn.textContent = 'Concluir';
  stopBtn.onclick = () => {
    callbacks.onStop();
    try {
      pipWin.close();
    } catch {
      // ignora
    }
  };

  actions.append(pauseBtn, stopBtn);
  doc.body.appendChild(actions);

  const handlePageHide = () => {
    callbacks.onClose?.();
  };
  pipWin.addEventListener('pagehide', handlePageHide);

  return {
    update: (data: FloatingPipState) => {
      if (pipWin.closed) return;
      timerEl.textContent = formatClock(data.elapsedSeconds);
      const isPaused = data.state === 'paused';
      dot.className = isPaused ? 'dot paused' : 'dot';
      statusText.textContent = isPaused ? 'PAUSADO' : 'REC';
      pauseBtn.textContent = isPaused ? 'Retomar' : 'Pausar';
      if (videoEl && data.cameraStream && videoEl.srcObject !== data.cameraStream) {
        videoEl.srcObject = data.cameraStream;
      }
    },
    close: () => {
      pipWin.removeEventListener('pagehide', handlePageHide);
      if (videoEl) {
        videoEl.srcObject = null;
      }
      if (!pipWin.closed) {
        pipWin.close();
      }
    },
  };
}
