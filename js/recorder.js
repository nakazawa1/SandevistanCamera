import { recordingTypes, extensionFor } from './core.js';

export function createCanvasRecorder(canvas, bitrate, fps = 30) {
  if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
    throw new Error('このブラウザでは映像の録画に対応していません。静止画撮影、またはiPhoneの画面収録を利用してください。');
  }
  const stream = canvas.captureStream(fps);
  const types = recordingTypes(MediaRecorder);
  // isTypeSupported()は保証ではないため、コンストラクタも形式ごとに試す。
  for (const mimeType of [...types, '']) {
    try {
      const options = { videoBitsPerSecond: bitrate };
      if (mimeType) options.mimeType = mimeType;
      const recorder = new MediaRecorder(stream, options);
      return { recorder, stream };
    } catch { /* 次の形式へ */ }
  }
  stream.getTracks().forEach(track => track.stop());
  throw new Error('利用できる録画形式がありません。静止画撮影または端末の画面収録を利用してください。');
}

export class CanvasRecorder {
  constructor(canvas, onFinish, onState, onMessage) {
    this.canvas = canvas; this.onFinish = onFinish; this.onState = onState; this.onMessage = onMessage;
    this.running = false; this.finalizing = false;
  }
  start(bitrate, fps = 30, fpsMeasured = true) {
    if (this.running || this.finalizing) return;
    const { recorder, stream } = createCanvasRecorder(this.canvas, bitrate, fps);
    this.recorder = recorder; this.stream = stream; this.chunks = []; this.bytes = 0;
    this.frames = 0; this.lastFrameKey = undefined; this.stoppedAt = null;
    recorder.ondataavailable = ({ data }) => {
      if (data.size) { this.chunks.push(data); this.bytes += data.size; }
      if (this.bytes >= 180 * 1024 * 1024 && this.running) { this.onMessage('録画データが180 MBに達したため停止しました。'); this.stop(); }
    };
    recorder.onerror = () => { this.onMessage('録画中にエラーが発生しました。保存できたデータを確認してください。'); this.stop(); };
    recorder.onstop = () => {
      clearInterval(this.timer); this.running = false; this.finalizing = false;
      stream.getTracks().forEach(track => track.stop());
      const type = recorder.mimeType || this.chunks.find(chunk => chunk.type)?.type || 'video/webm';
      const blob = new Blob(this.chunks, { type }); this.chunks = [];
      this.onState(false, 0);
      const duration = ((this.stoppedAt || performance.now()) - this.started) / 1000;
      // エンコーダの公称FPSではなく、録画中に描画した異なる入力フレームを数える。
      const capturedFps = this.frames > 1 && duration > 0 ? (this.frames - 1) / duration : null;
      if (blob.size) this.onFinish({ blob, extension: extensionFor(type), kind: 'video', duration, capturedFps, fpsMeasured, speed: 1 });
      else this.onMessage('録画データが空です。数秒間撮影してから停止してください。');
    };
    this.started = performance.now();
    try { recorder.start(1000); }
    catch (error) { stream.getTracks().forEach(track => track.stop()); throw new Error(`録画を開始できませんでした: ${error.message}`); }
    this.running = true; this.onState(true, 0);
    this.timer = setInterval(() => {
      const elapsed = performance.now() - this.started;
      this.onState(true, elapsed);
      if (elapsed >= 120000) { this.onMessage('2分に達したため録画を停止しました。'); this.stop(); }
    }, 200);
  }
  noteFrame(key) {
    if (this.running && key !== this.lastFrameKey) { this.frames++; this.lastFrameKey = key; }
  }
  stop() {
    if (!this.running) return;
    this.stoppedAt = performance.now();
    this.running = false; this.finalizing = true; clearInterval(this.timer);
    if (this.recorder.state !== 'inactive') this.recorder.stop();
  }
}

// 撮影済み映像を低速再生し、専用Canvasから再録画する。補間フレームは生成しない。
export async function exportSlowVideo(media, speed, onProgress, signal) {
  const source = document.createElement('video'); source.muted = true; source.playsInline = true; source.preload = 'auto';
  // Safariでも描画されるよう、画面外の要素として接続する。
  source.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none'; document.body.append(source);
  const url = URL.createObjectURL(media.blob); source.src = url;
  let recording, stream, raf, watchdog, failed = false;
  const chunks = [];
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('動画の読み込みがタイムアウトしました。')), 15000);
      const abort = () => finish(new DOMException('中止しました', 'AbortError'));
      const finish = error => { clearTimeout(timer); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(); };
      source.onloadedmetadata = () => finish(); source.onerror = () => finish(new Error('動画を読み込めませんでした。'));
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
    const canvas = document.createElement('canvas'); canvas.width = source.videoWidth; canvas.height = source.videoHeight;
    const ctx = canvas.getContext('2d', { alpha: false }); ctx.fillRect(0, 0, canvas.width, canvas.height);
    ({ recorder: recording, stream } = createCanvasRecorder(canvas, 4500000));
    source.playbackRate = speed; source.loop = false;
    // 元動画がすでにスローの場合は二重変換を避けるため呼び出し側で制御する。
    const completed = new Promise((resolve, reject) => {
      let bytes = 0, lastTime = -1, lastChange = performance.now();
      const stop = () => { if (recording.state !== 'inactive') recording.stop(); };
      const abort = () => { failed = true; stop(); reject(new DOMException('中止しました', 'AbortError')); };
      signal?.addEventListener('abort', abort, { once: true });
      recording.ondataavailable = ({ data }) => {
        if (data.size) { chunks.push(data); bytes += data.size; }
        if (bytes > 220 * 1024 * 1024) { failed = true; stop(); reject(new Error('書き出し容量が上限を超えました。短い動画で試してください。')); }
      };
      recording.onstop = () => { signal?.removeEventListener('abort', abort); if (!failed) resolve(); };
      recording.onerror = () => { failed = true; stop(); reject(new Error('スロー書き出しに失敗しました。')); };
      source.onended = () => { if (source.readyState >= 2) ctx.drawImage(source, 0, 0); stop(); };
      source.onerror = () => { failed = true; stop(); reject(new Error('動画の再生に失敗しました。')); };
      const duration = Number.isFinite(source.duration) ? source.duration : media.duration;
      const tick = () => {
        if (recording.state === 'inactive') return;
        if (source.readyState >= 2) ctx.drawImage(source, 0, 0);
        onProgress(Math.min(1, source.currentTime / duration));
        if (source.currentTime !== lastTime) { lastTime = source.currentTime; lastChange = performance.now(); }
        if (performance.now() - lastChange > 15000) { failed = true; stop(); reject(new Error('動画の再生が停止したため書き出しを中止しました。')); return; }
        raf = requestAnimationFrame(tick);
      };
      recording.start(1000); raf = requestAnimationFrame(tick);
      watchdog = setTimeout(() => { failed = true; stop(); reject(new Error('書き出しがタイムアウトしました。')); }, (duration / speed + 25) * 1000);
      if (signal?.aborted) abort();
    });
    // play()の失敗・中止が先に発生しても、別Promiseの未処理拒否を残さない。
    completed.catch(() => {});
    try { await source.play(); } catch { failed = true; if (recording.state !== 'inactive') recording.stop(); throw new Error('低速再生を開始できませんでした。プレビューを再生してからもう一度試してください。'); }
    await completed;
    const type = recording.mimeType || chunks[0]?.type || 'video/webm';
    const blob = new Blob(chunks, { type });
    if (!blob.size) throw new Error('書き出しデータが空です。');
    return { blob, extension: extensionFor(type), kind: 'video', duration: media.duration / speed, capturedFps: media.capturedFps, fpsMeasured: media.fpsMeasured, speed };
  } finally {
    clearTimeout(watchdog); cancelAnimationFrame(raf); source.pause();
    if (recording?.state !== 'inactive') recording?.stop();
    stream?.getTracks().forEach(track => track.stop()); source.removeAttribute('src'); source.load(); source.remove(); URL.revokeObjectURL(url);
  }
}
