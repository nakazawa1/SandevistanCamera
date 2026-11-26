import { MODES, clamp, fitDimensions, timestampName, FrameRateMeter, slowMotionInfo } from './core.js';
import { EchoRenderer, makeCanvas, drawCover, getPalette } from './renderer.js';
import { PersonSegmenter } from './segmenter.js';
import { CanvasRecorder, exportSlowVideo } from './recorder.js';
import { drawDemo } from './demo.js';

const $ = id => document.getElementById(id);
const defaults = { active: false, ghostCount: 8, interval: 130, duration: 1800, opacity: 0.7, palette: 'spectrum', customColor: '#5cff94', glow: false, speedGate: true, sensitivity: 0.06, mode: 'standard', segResolution: 320, segHz: 15, showFps: true, slowSpeed: 1, targetFps: 30 };
const settings = { ...defaults };
try {
  const saved = JSON.parse(localStorage.getItem('sandevistan-settings-v2') || '{}');
  for (const [key, value] of Object.entries(saved)) if (key in settings && typeof value === typeof settings[key]) settings[key] = value;
} catch { /* プライベートブラウズ等で保存できなくても使える */ }
settings.active = false;
for (const [key, min, max] of [['ghostCount', 1, 20], ['interval', 50, 600], ['duration', 300, 5000], ['opacity', 0.1, 1], ['sensitivity', 0.02, 0.25], ['segHz', 5, 30]]) settings[key] = Number.isFinite(settings[key]) ? clamp(settings[key], min, max) : defaults[key];
if (!MODES[settings.mode]) settings.mode = 'standard';
if (!['spectrum', 'toxic', 'ultraviolet', 'custom'].includes(settings.palette)) settings.palette = 'spectrum';
if (!/^#[a-f0-9]{6}$/i.test(settings.customColor)) settings.customColor = defaults.customColor;
if (![192, 256, 320, 512].includes(settings.segResolution)) settings.segResolution = 320;
if (![1, 0.5, 0.25].includes(settings.slowSpeed)) settings.slowSpeed = 1;
if (![30, 60].includes(settings.targetFps)) settings.targetFps = 30;
settings.trailEdge = MODES[settings.mode].trailEdge;

const output = $('output'), video = $('cameraVideo');
const renderer = new EchoRenderer(output, settings);
const inferenceInput = makeCanvas();
let demoBackground = makeCanvas(), demoPerson = makeCanvas();
let source = null, cameraStream = null, facing = 'user', initializing = false;
let engine = null, engineReady = false, session = 0, pending = null, inferenceErrors = 0;
let animation = 0, lastDraw = 0, lastInference = -Infinity, lastVideoTime = -1, demoStart = 0;
let fpsSince = 0, drawn = 0, inferred = 0, lastHud = 0, lowFpsSeconds = 0;
let latestMedia = null, exporting = false, exportController = null, toastTimer;
const inputRate = new FrameRateMeter(), renderedRate = new FrameRateMeter();
let frameCallback = null, cameraFrameKey = 0, measuredFrames = false, cameraNominalFps = null;

function watchCameraFrames(token) {
  measuredFrames = typeof video.requestVideoFrameCallback === 'function';
  if (!measuredFrames) return;
  const arrived = (now, metadata) => {
    if (token !== session || source !== 'camera') return;
    cameraFrameKey = metadata.presentedFrames;
    inputRate.add(now, cameraFrameKey);
    frameCallback = video.requestVideoFrameCallback(arrived);
  };
  frameCallback = video.requestVideoFrameCallback(arrived);
}
function updateCaptureInfo(now = performance.now()) {
  const supported = typeof MediaRecorder !== 'undefined' && typeof output.captureStream === 'function';
  $('slowSpeed').disabled = !supported;
  $('captureNote').textContent = supported
    ? '音声なし · スロー再生は撮影後に適用 · 1クリップ最大2分'
    : '録画・スロー書き出し非対応です。静止画または端末の画面収録をご利用ください。';
  const inputFps = inputRate.rate(now), resultFps = renderedRate.rate(now);
  $('cameraFpsNote').textContent = source === 'camera'
    ? `入力 ${inputFps ? inputFps.toFixed(1) : '計測中'} FPS${measuredFrames ? '（実測）' : '（推定）'} / 描画した入力 ${resultFps ? resultFps.toFixed(1) : '計測中'} FPS / カメラ申告 ${cameraNominalFps ? cameraNominalFps.toFixed(1) : '不明'} FPS。要求値は保証されません。`
    : source === 'demo' ? 'デモは合成映像です。実カメラのFPSとは異なります。' : 'カメラを起動すると、入力と描画した入力のFPSを計測します。';
  $('slowNote').textContent = !supported ? 'この環境ではスロー動画を書き出せません。'
    : settings.slowSpeed === 1 ? '0.5× / 0.25×で低速再生・書き出し。60 FPS設定は対応カメラでのみ有効です。'
    : slowMotionInfo(resultFps, settings.slowSpeed, source === 'demo' || measuredFrames);
}

function notify(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6500);
}
function saveSettings() {
  try { const { active, trailEdge, ...persistent } = settings; localStorage.setItem('sandevistan-settings-v2', JSON.stringify(persistent)); } catch { /* 保存不可でも動作を継続 */ }
}
function status(message) { $('statusText').textContent = message; }
function timeLabel(ms) { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
const recorder = new CanvasRecorder(output, media => {
  setMedia(media); if (!document.hidden) openMedia(); updateControls();
}, (running, elapsed) => {
  $('recordTime').hidden = !running;
  $('recordTime').textContent = `● REC ${timeLabel(elapsed)}`;
  updateControls();
}, notify);

function updateControls() {
  const locked = recorder.running || recorder.finalizing || exporting;
  $('startCamera').disabled = initializing || locked;
  $('startCamera').innerHTML = initializing ? 'カメラを準備中…' : '<svg><use href="#i-camera"/></svg>カメラを起動';
  $('startDemo').disabled = initializing || locked;
  $('stopCamera').hidden = !source && !initializing;
  $('stopCamera').textContent = initializing ? '中止' : '停止';
  $('idleScreen').hidden = !!source;
  $('screenHud').hidden = !source; $('screenBottom').hidden = !source;
  $('snapshotButton').disabled = !source || exporting || recorder.finalizing;
  $('flipButton').disabled = source !== 'camera' || locked || initializing;
  $('recordButton').disabled = !source || exporting || recorder.finalizing;
  $('recordButton').classList.toggle('recording', recorder.running);
  $('recordButton').setAttribute('aria-label', recorder.running ? '録画停止' : '録画開始');
  $('recordLabel').textContent = recorder.finalizing ? '保存準備中' : recorder.running ? '停止' : '録画';
  $('galleryButton').disabled = !latestMedia || locked;
  $('effectButton').disabled = !source || initializing || exporting;
  $('effectButton').setAttribute('aria-pressed', String(settings.active));
  $('effectButton').querySelector('span').textContent = settings.active ? 'サンデヴィスタン解除' : 'サンデヴィスタン発動';
  $('effectBadge').textContent = settings.active ? 'SANDEVISTAN ACTIVE' : 'SANDEVISTAN READY';
  $('effectBadge').classList.toggle('active', settings.active);
  $('activationTitle').textContent = !source ? 'システム待機中' : settings.active ? '残像システム稼働中' : '通常カメラモード';
  $('sourceLabel').textContent = initializing && !source ? 'CONNECTING' : source === 'demo' ? 'SYNTHETIC DEMO' : source === 'camera' ? 'LIVE CAMERA' : 'CAMERA OFFLINE';
  $('liveDot').classList.toggle('live', !!source);
  $('fpsReadout').hidden = !settings.showFps;
  $('targetFps').disabled = locked || initializing;
  document.querySelectorAll('[data-mode]').forEach(button => { button.disabled = locked; button.setAttribute('aria-pressed', String(button.dataset.mode === settings.mode)); });
}

function configureDimensions() {
  if (recorder.running || recorder.finalizing) return;
  const sw = source === 'camera' ? video.videoWidth : 960, sh = source === 'camera' ? video.videoHeight : 540;
  if (!sw || !sh) return;
  const [w, h] = fitDimensions(sw, sh, MODES[settings.mode].edge);
  if (output.width !== w || output.height !== h) { renderer.resize(w, h); pending = null; }
  $('screen').style.setProperty('--camera-aspect', `${w}/${h}`);
  demoBackground.width = demoPerson.width = w; demoBackground.height = demoPerson.height = h;
  lastInference = -Infinity; lastVideoTime = -1;
}
function resetTiming() {
  lastDraw = 0; lastInference = -Infinity; fpsSince = performance.now(); drawn = inferred = 0; lastHud = 0; lowFpsSeconds = 0;
  inputRate.reset(); renderedRate.reset();
}
function stopSource(message = 'カメラを停止しました。') {
  session++; initializing = false;
  if (recorder.running) recorder.stop();
  cancelAnimationFrame(animation); animation = 0;
  if (frameCallback !== null) video.cancelVideoFrameCallback?.(frameCallback);
  frameCallback = null; cameraFrameKey = 0; cameraNominalFps = null; measuredFrames = false;
  engine?.close(); engine = null; engineReady = false; pending = null;
  cameraStream?.getTracks().forEach(track => { track.onended = null; track.stop(); }); cameraStream = null;
  video.pause(); video.srcObject = null; source = null; renderer.clear();
  $('screen').style.removeProperty('--camera-aspect'); $('fpsReadout').innerHTML = '— FPS <span>/ — AI</span>';
  resetTiming(); status(message); updateControls(); updateCaptureInfo();
}
async function initRecognition(token) {
  engineReady = false; inferenceErrors = 0;
  status('人物認識モデルを読み込んでいます…');
  const selected = new PersonSegmenter(data => {
    if (token !== session || selected !== engine || source !== 'camera') return;
    if (pending?.time === data.time && pending.w === output.width && pending.h === output.height) {
      renderer.setMask(data.alpha, data.width, data.height, data.time); inferred++; pending = null;
    }
    inferenceErrors = 0;
  }, error => {
    if (token !== session || selected !== engine) return;
    pending = null; inferenceErrors++;
    console.error('人物認識エラー:', error);
    if (inferenceErrors >= 3) {
      selected.close(); engineReady = false; settings.active = false; renderer.clear();
      status('人物認識が停止しました。「発動」で再試行できます。');
      notify('人物認識に失敗しました。軽量モードに変更して再度発動してください。'); updateControls();
    }
  });
  engine?.close(); engine = selected;
  try {
    await selected.init();
    if (token !== session || selected !== engine) { selected.close(); return; }
    engineReady = true;
    $('performanceNote').textContent = `描画${settings.targetFps} FPS上限 / 認識 ${settings.segHz} Hz / ${selected.backend}。重い場合は軽量モードを選択してください。`;
    status('横に移動したり、腕を動かすと、過去の姿が残ります。');
  } catch (error) {
    selected.close();
    if (token !== session || selected !== engine) return;
    settings.active = false; status('人物認識を利用できません。通常カメラは使用できます。');
    notify(`モデルの読み込みに失敗しました。vendor と models の配置を確認してください。${error.message}`); updateControls();
  }
}

async function startCamera(nextFacing = facing) {
  if (initializing || recorder.running || recorder.finalizing || exporting) return;
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    notify('カメラにはHTTPS接続が必要です。iPhoneではGitHub PagesのHTTPS URLをSafariで開いてください。PCではlocalhostが使えます。'); return;
  }
  stopSource('カメラへのアクセスを待っています…');
  initializing = true; facing = nextFacing; const token = session; updateControls();
  let acquired;
  try {
    acquired = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: settings.targetFps, max: settings.targetFps } },
    });
    if (token !== session) { acquired.getTracks().forEach(track => track.stop()); return; }
    cameraStream = acquired; video.srcObject = acquired;
    await video.play();
    if (token !== session) { acquired.getTracks().forEach(track => track.stop()); return; }
    source = 'camera'; initializing = false; settings.active = true;
    const track = acquired.getVideoTracks()[0];
    const trackSettings = track.getSettings?.() || {};
    const actualFacing = trackSettings.facingMode;
    if (actualFacing && actualFacing !== nextFacing) notify('要求した前後カメラが選べなかったため、利用可能なカメラを表示しています。');
    if (actualFacing) facing = actualFacing;
    cameraNominalFps = trackSettings.frameRate;
    track.onended = () => { if (token === session) { stopSource('カメラとの接続が切れました。'); notify('カメラを再起動してください。'); } };
    configureDimensions(); resetTiming(); watchCameraFrames(token); updateControls(); updateCaptureInfo(); animation = requestAnimationFrame(loop);
    await initRecognition(token);
  } catch (error) {
    acquired?.getTracks().forEach(track => track.stop());
    if (token !== session) return;
    stopSource('カメラを起動できませんでした。');
    const errors = {
      NotAllowedError: 'カメラの使用が許可されていません。SafariのWebサイト設定でカメラを許可してから再試行してください。',
      NotFoundError: '利用できるカメラが見つかりません。',
      NotReadableError: 'カメラを使用できません。他のアプリのカメラを閉じて再試行してください。',
      OverconstrainedError: 'カメラの設定に対応していません。別のカメラで試してください。',
    };
    notify(errors[error.name] || `カメラエラー: ${error.message}`);
  }
}
function startDemo() {
  if (initializing || recorder.running || recorder.finalizing || exporting) return;
  stopSource(); source = 'demo'; settings.active = true;
  configureDimensions(); resetTiming(); demoStart = performance.now();
  status('合成人物によるデモです。実際の認識品質はカメラで確認してください。');
  updateControls(); animation = requestAnimationFrame(loop);
}

function loop(now) {
  if (!source) return;
  animation = requestAnimationFrame(loop);
  // プレビュー中は重い認識と合成を休止し、端末の負荷と発熱を抑える。
  if ($('mediaDialog').open) return;
  if (now - lastDraw < 1000 / settings.targetFps - 1) return;
  lastDraw = now; drawn++;
  if (source === 'demo') {
    drawDemo(demoBackground, demoPerson, (now - demoStart) / 1000);
    if (now - lastInference >= 1000 / settings.segHz && settings.active) {
      renderer.capturePerson(demoBackground, now, demoPerson); lastInference = now; inferred++;
    }
    renderer.draw(demoBackground, now, false, demoPerson);
    renderedRate.add(now); recorder.noteFrame(now);
  } else if (video.readyState >= 2) {
    // 録画中の回転では出力サイズを固定。通常時はvideoの寸法変更に追従する。
    if (!recorder.running && !recorder.finalizing) {
      const [w, h] = fitDimensions(video.videoWidth, video.videoHeight, MODES[settings.mode].edge);
      if (w !== output.width || h !== output.height) configureDimensions();
    }
    if (settings.active && engineReady && !engine.busy && video.currentTime !== lastVideoTime && now - lastInference >= 1000 / settings.segHz) {
      lastInference = now; lastVideoTime = video.currentTime;
      drawCover(renderer.snapshot.getContext('2d'), video, output.width, output.height, facing === 'user');
      const [iw, ih] = fitDimensions(output.width, output.height, settings.segResolution);
      if (inferenceInput.width !== iw || inferenceInput.height !== ih) { inferenceInput.width = iw; inferenceInput.height = ih; }
      inferenceInput.getContext('2d').drawImage(renderer.snapshot, 0, 0, iw, ih);
      pending = { time: now, w: output.width, h: output.height };
      void engine.infer(inferenceInput, now);
    }
    renderer.draw(video, now, facing === 'user');
    const frameKey = measuredFrames ? cameraFrameKey : video.currentTime;
    renderedRate.add(now, frameKey); recorder.noteFrame(frameKey);
    if (!measuredFrames) inputRate.add(now, frameKey);
    if (pending && now - pending.time > 5000) {
      engine.close(); engineReady = false; pending = null; settings.active = false; renderer.clear(); updateControls();
      status('人物認識が応答しません。「発動」で再試行できます。'); notify('人物認識が停止しました。軽量モードで再試行してください。');
    }
  }
  if (now - lastHud > 250) {
    $('bufferLabel').textContent = `${String(renderer.ring.size).padStart(2, '0')} ECHOES`;
    $('trackingLabel').textContent = !settings.active ? 'エフェクト OFF' : source === 'camera' && !engineReady ? '認識エンジン準備中' : renderer.personFound ? 'PERSON TRACKED' : '人物を画面に入れてください';
    lastHud = now;
  }
  if (now - fpsSince >= 1000) {
    const seconds = (now - fpsSince) / 1000, fps = drawn / seconds;
    $('fpsReadout').innerHTML = `${Math.round(fps)} FPS <span>/ ${Math.round(inferred / seconds)} AI</span>`;
    lowFpsSeconds = fps < 24 ? lowFpsSeconds + 1 : 0;
    if (lowFpsSeconds === 5 && settings.mode !== 'light') notify('描画速度が低下しています。設定で「軽量」を選ぶと負荷を下げられます。');
    drawn = inferred = 0; fpsSince = now;
    updateCaptureInfo(now);
  }
}

function syncSettings() {
  const fields = [['ghostCount', 1, '体'], ['interval', 1, ' ms'], ['duration', 1, ' s'], ['opacity', 100, '%'], ['sensitivity', 100, '%'], ['segHz', 1, ' Hz']];
  for (const [id, multiplier, suffix] of fields) {
    $(id).value = settings[id] * multiplier;
    $(id + 'Value').textContent = id === 'duration' ? `${(settings.duration / 1000).toFixed(1)} s` : `${Math.round(settings[id] * multiplier)}${suffix}`;
    $(id).style.setProperty('--fill', `${(Number($(id).value) - Number($(id).min)) / (Number($(id).max) - Number($(id).min)) * 100}%`);
  }
  for (const id of ['glow', 'speedGate', 'showFps']) $(id).checked = settings[id];
  for (const id of ['palette', 'customColor', 'segResolution', 'slowSpeed', 'targetFps']) $(id).value = settings[id];
  $('palettePreview').replaceChildren(...getPalette(settings).map(color => { const span = document.createElement('span'); span.style.background = color; return span; }));
  updateControls(); updateCaptureInfo();
}
for (const id of ['ghostCount', 'interval', 'duration', 'opacity', 'sensitivity', 'segHz']) {
  $(id).addEventListener('input', () => {
    const n = Number($(id).value); settings[id] = ['opacity', 'sensitivity'].includes(id) ? n / 100 : n;
    if (id === 'sensitivity') renderer.gate.reset();
    renderer.ring.prune(performance.now(), settings.duration, settings.ghostCount);
    syncSettings(); saveSettings();
  });
}
for (const id of ['glow', 'speedGate', 'showFps']) $(id).addEventListener('change', () => { settings[id] = $(id).checked; syncSettings(); saveSettings(); });
for (const id of ['palette', 'customColor', 'segResolution', 'slowSpeed']) $(id).addEventListener('change', () => {
  settings[id] = ['segResolution', 'slowSpeed'].includes(id) ? Number($(id).value) : $(id).value;
  if (id === 'customColor') settings.palette = 'custom';
  syncSettings(); saveSettings(); updateMediaInfo();
});
$('targetFps').addEventListener('change', () => {
  if (recorder.running || recorder.finalizing || exporting) return;
  settings.targetFps = Number($('targetFps').value); saveSettings();
  if (source === 'camera') void startCamera();
  else { resetTiming(); updateCaptureInfo(); }
});
document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => {
  if (recorder.running || recorder.finalizing || exporting) return;
  settings.mode = button.dataset.mode; const mode = MODES[settings.mode];
  settings.segResolution = mode.segmentation; settings.segHz = mode.hz; settings.trailEdge = mode.trailEdge;
  renderer.clear(); if (source) configureDimensions(); syncSettings(); saveSettings();
}));
$('resetSettings').addEventListener('click', () => {
  if (recorder.running || recorder.finalizing || exporting) { notify('録画・書き出しの終了後に設定をリセットできます。'); return; }
  const active = settings.active; Object.assign(settings, defaults, { active, trailEdge: MODES.standard.trailEdge });
  renderer.clear(); if (source) configureDimensions(); syncSettings(); saveSettings(); updateMediaInfo(); notify('設定を初期値に戻しました。');
});
function setPanel(open) {
  $('settingsPanel').hidden = !open;
  $('settingsButton').setAttribute('aria-expanded', String(open));
  $('settingsButton').setAttribute('aria-label', open ? '設定を閉じる' : '設定を開く');
  $('panelBackdrop').hidden = !open || window.innerWidth > 760;
  if (window.innerWidth <= 760) document.body.style.overflow = open ? 'hidden' : '';
}
$('settingsButton').addEventListener('click', () => setPanel($('settingsPanel').hidden));
$('closeSettings').addEventListener('click', () => { setPanel(false); $('settingsButton').focus(); });
$('panelBackdrop').addEventListener('click', () => setPanel(false));
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('settingsPanel').hidden) setPanel(false); });
window.addEventListener('resize', () => { $('panelBackdrop').hidden = $('settingsPanel').hidden || window.innerWidth > 760; if (window.innerWidth > 760) document.body.style.overflow = ''; });
$('startCamera').addEventListener('click', () => void startCamera());
$('startDemo').addEventListener('click', startDemo);
$('stopCamera').addEventListener('click', () => stopSource());
$('flipButton').addEventListener('click', () => void startCamera(facing === 'user' ? 'environment' : 'user'));
$('effectButton').addEventListener('click', () => {
  settings.active = !settings.active; renderer.clear(); updateControls();
  if (source === 'camera' && settings.active && !engineReady) void initRecognition(session);
});
$('recordButton').addEventListener('click', () => {
  if (recorder.running) { recorder.stop(); updateControls(); }
  else { try { recorder.start(MODES[settings.mode].bitrate, settings.targetFps, source === 'demo' || measuredFrames); } catch (error) { notify(error.message); } }
});
$('snapshotButton').addEventListener('click', () => {
  $('screenFlash').classList.remove('flash'); void $('screenFlash').offsetWidth; $('screenFlash').classList.add('flash');
  output.toBlob(blob => { if (!blob) { notify('静止画を作成できませんでした。'); return; } setMedia({ blob, extension: 'png', kind: 'image' }); if (!recorder.running) openMedia(); else notify('静止画を撮影しました。録画後にプレビューから確認できます。'); }, 'image/png');
});

function setMedia(media) {
  // 同時に保持する撮影データは1件。前のBlob URLを解放する。
  $('previewVideo').pause(); $('previewVideo').removeAttribute('src'); $('previewImage').removeAttribute('src');
  if (latestMedia?.url) URL.revokeObjectURL(latestMedia.url);
  latestMedia = { ...media, url: URL.createObjectURL(media.blob), name: timestampName(media.extension) };
  $('saveMedia').href = latestMedia.url; $('saveMedia').download = latestMedia.name;
  $('previewVideo').hidden = media.kind !== 'video'; $('previewImage').hidden = media.kind !== 'image';
  if (media.kind === 'video') { $('previewVideo').src = latestMedia.url; $('previewVideo').load(); }
  else $('previewImage').src = latestMedia.url;
  updateMediaInfo(); updateControls();
}
function updateMediaInfo() {
  if (!latestMedia) return;
  const media = latestMedia, megabytes = (media.blob.size / 1024 / 1024).toFixed(1);
  const speed = media.speed && media.speed !== 1 ? 1 : settings.slowSpeed;
  $('previewVideo').playbackRate = speed;
  $('mediaTitle').textContent = media.kind === 'video' ? '動画プレビュー' : '静止画プレビュー';
  $('mediaInfo').textContent = media.kind === 'video'
    ? `${media.extension.toUpperCase()} · ${megabytes} MB · ${Math.round(media.duration)}秒 · ${media.speed !== 1 ? `${media.speed}× 書き出し済み` : speed !== 1 ? `${speed}× 再生中（保存は元の速度）` : '通常速度'}`
    : `PNG · ${megabytes} MB`;
  $('mediaFpsInfo').hidden = media.kind !== 'video';
  $('mediaFpsInfo').textContent = media.kind === 'video' ? slowMotionInfo(media.capturedFps, media.speed !== 1 ? media.speed : speed, media.fpsMeasured) : '';
  $('exportSlow').hidden = media.kind !== 'video' || media.speed !== 1 || settings.slowSpeed === 1 || exporting;
  $('exportSlow').textContent = `${settings.slowSpeed}× のスロー動画を書き出す`;
  $('saveMedia').hidden = exporting; $('shareMedia').disabled = exporting;
  $('cancelExport').hidden = !exporting; $('closeMedia').disabled = exporting;
}
function openMedia() {
  if (!latestMedia || recorder.running || recorder.finalizing || exporting) return;
  if (window.innerWidth <= 760) setPanel(false);
  updateMediaInfo();
  if (!$('mediaDialog').open) $('mediaDialog').showModal();
}
$('galleryButton').addEventListener('click', openMedia);
$('closeMedia').addEventListener('click', () => $('mediaDialog').close());
$('mediaDialog').addEventListener('close', () => { $('previewVideo').pause(); renderer.clear(); resetTiming(); });
$('mediaDialog').addEventListener('cancel', event => { if (exporting) event.preventDefault(); });
$('shareMedia').addEventListener('click', async () => {
  if (!latestMedia || exporting) return;
  const file = new File([latestMedia.blob], latestMedia.name, { type: latestMedia.blob.type.split(';')[0] });
  if (!navigator.share || !navigator.canShare?.({ files: [file] })) { notify('この環境ではファイル共有に対応していません。「保存」を利用してください。'); return; }
  try { await navigator.share({ files: [file], title: 'Sandevistan Camera' }); }
  catch (error) { if (error.name !== 'AbortError') notify('共有できませんでした。「保存」を利用してください。'); }
});
$('saveMedia').addEventListener('click', () => { if (/iPad|iPhone|iPod/.test(navigator.userAgent)) notify('ファイルにダウンロードします。写真アプリへ保存する場合は「共有」を使用してください。'); });
$('exportSlow').addEventListener('click', async () => {
  if (!latestMedia || exporting) return;
  const original = latestMedia, speed = settings.slowSpeed;
  if (original.kind !== 'video' || original.speed !== 1 || speed === 1) return;
  $('previewVideo').pause(); stopSource('スロー動画の書き出し中はカメラを停止します。');
  exporting = true; exportController = new AbortController(); updateMediaInfo(); updateControls();
  $('mediaInfo').textContent = 'スロー動画を書き出しています… 0%';
  try {
    const result = await exportSlowVideo(original, speed, progress => { $('mediaInfo').textContent = `スロー動画を書き出しています… ${Math.round(progress * 100)}%（画面を開いたままお待ちください）`; }, exportController.signal);
    exporting = false; setMedia(result); notify('スロー動画を書き出しました。この動画を保存・共有できます。');
  } catch (error) { exporting = false; if (error.name !== 'AbortError') notify(error.message); else notify('書き出しを中止しました。元の動画は保持しています。'); }
  finally { exporting = false; exportController = null; updateMediaInfo(); updateControls(); }
});
$('cancelExport').addEventListener('click', () => exportController?.abort());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { exportController?.abort(); if (source || initializing) stopSource('画面を離れたため停止しました。カメラを再起動できます。'); }
});
window.addEventListener('pagehide', () => { exportController?.abort(); if (source || initializing) stopSource(); });
video.addEventListener('loadedmetadata', () => { if (source === 'camera') configureDimensions(); });

syncSettings(); setPanel(window.innerWidth > 1000); updateCaptureInfo();
