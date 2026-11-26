// DOMに依存しない残像管理・動き判定。時刻はすべて単調増加するミリ秒。
export const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
export const MODES = {
  high: { edge: 1280, segmentation: 512, hz: 20, trailEdge: 768, bitrate: 7000000 },
  standard: { edge: 960, segmentation: 320, hz: 15, trailEdge: 640, bitrate: 4500000 },
  light: { edge: 640, segmentation: 256, hz: 10, trailEdge: 480, bitrate: 2500000 },
};
export const PALETTES = {
  spectrum: ['#ae48ff', '#6256ff', '#2585ff', '#00dfee', '#51ff8a'],
  toxic: ['#115f5d', '#009f88', '#00d8b0', '#4eff81', '#c7ff47'],
  ultraviolet: ['#522ee5', '#8747ff', '#c745ef', '#ee60c3', '#53dfff'],
};

export function fitDimensions(width, height, edge) {
  const ratio = Math.min(1, edge / Math.max(width, height));
  return [Math.max(2, Math.round(width * ratio / 2) * 2), Math.max(2, Math.round(height * ratio / 2) * 2)];
}

// 上書き・期限切れで必ずGPU/Canvas資源を解放する固定長リングバッファ。
export class FrameRing {
  constructor(capacity = 20, release = (f) => f.image?.close?.()) {
    this.slots = new Array(capacity); this.capacity = capacity;
    this.head = 0; this.size = 0; this.release = release;
  }
  push(frame) {
    if (this.size === this.capacity) this.release(this.slots[this.head]);
    else this.size++;
    this.slots[this.head] = frame;
    this.head = (this.head + 1) % this.capacity;
  }
  *values() {
    const start = (this.head - this.size + this.capacity) % this.capacity;
    for (let i = 0; i < this.size; i++) yield this.slots[(start + i) % this.capacity];
  }
  prune(now, duration, maxCount = this.capacity) {
    while (this.size) {
      const index = (this.head - this.size + this.capacity) % this.capacity;
      const frame = this.slots[index];
      if (now - frame.time < duration && this.size <= maxCount) break;
      this.release(frame); this.slots[index] = undefined; this.size--;
    }
  }
  clear() { for (const f of this.values()) this.release(f); this.slots.fill(undefined); this.head = 0; this.size = 0; }
}

// 低解像度のマスクと人物領域の輝度のみ比較。背景の点滅は速度に数えない。
export function motionDifference(previous, current) {
  if (!previous || previous.alpha.length !== current.alpha.length) return { change: 1, speed: 0 };
  let maskDiff = 0, textureDiff = 0, union = 0, common = 0;
  for (let i = 0; i < current.alpha.length; i++) {
    const a = previous.alpha[i] > 127, b = current.alpha[i] > 127;
    if (a || b) { union++; if (a !== b) maskDiff++; }
    if (a && b) { textureDiff += Math.abs(current.luma[i] - previous.luma[i]) / 255; common++; }
  }
  const change = union < 8 ? 0 : maskDiff / union + (common ? textureDiff / common * 0.55 : 0);
  const dt = Math.max(16, current.time - previous.time) / 1000;
  return { change, speed: change / dt };
}

export class MotionGate {
  constructor() { this.reset(); }
  reset() { this.last = null; this.lastSaved = null; this.lastTime = -Infinity; this.speed = 0; }
  accept(sample, settings) {
    const motion = motionDifference(this.last, sample);
    this.speed = this.last ? this.speed * 0.5 + motion.speed * 0.5 : 0;
    this.last = sample;
    const displacement = motionDifference(this.lastSaved, sample).change;
    // 静止時は速度連動OFFでも重複を抑える。速度連動ONでは速度の下限も判定。
    const interval = settings.speedGate
      ? settings.interval * clamp(0.75 / Math.max(this.speed, 0.15), 0.45, 2.5)
      : settings.interval;
    if (sample.time - this.lastTime < interval) return false;
    if (this.lastSaved && displacement < settings.sensitivity) return false;
    if (settings.speedGate && this.lastSaved && this.speed < settings.sensitivity * 2) return false;
    this.lastSaved = sample; this.lastTime = sample.time; return true;
  }
}

export function ghostAlpha(age, duration, opacity) {
  return opacity * Math.pow(clamp(1 - age / duration, 0, 1), 0.8);
}

// 同一フレームの再描画を数えない。停止・低FPSも反映する2秒窓の実測値。
export class FrameRateMeter {
  constructor(windowMs = 2000) { this.windowMs = windowMs; this.reset(); }
  reset() { this.times = []; this.lastKey = undefined; }
  add(now, key = now) {
    if (key === this.lastKey) return;
    this.lastKey = key; this.times.push(now); this.prune(now);
  }
  prune(now) { while (this.times.length && now - this.times[0] > this.windowMs) this.times.shift(); }
  rate(now) {
    this.prune(now);
    if (this.times.length < 2 || now - this.times[0] < 250) return null;
    return (this.times.length - 1) * 1000 / (now - this.times[0]);
  }
}

export function slowMotionInfo(fps, speed, measured = true) {
  if (!Number.isFinite(fps) || fps <= 0) return '実測FPSは未取得です。滑らかさは確認できません。';
  const effective = fps * speed;
  return `撮影${measured ? '実測' : '推定'} 約${fps.toFixed(1)} FPS / ${speed}×で動きは約${effective.toFixed(1)} FPS相当。${effective < 24 ? 'コマ落ち感が出ます。' : '端末の再生性能にも依存します。'}補間なし。`;
}

export const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E', 'video/mp4',
  'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm',
];
export function recordingTypes(Recorder) {
  if (!Recorder) return [];
  return MIME_CANDIDATES.filter(type => { try { return Recorder.isTypeSupported(type); } catch { return false; } });
}
export function extensionFor(type) { return type?.includes('mp4') ? 'mp4' : 'webm'; }
export function timestampName(extension) {
  return `sandevistan-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;
}
