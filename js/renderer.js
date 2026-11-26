import { FrameRing, MotionGate, fitDimensions, ghostAlpha, PALETTES } from './core.js';

export const makeCanvas = (w = 1, h = 1, read = false) => {
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  canvas.getContext('2d', read ? { willReadFrequently: true } : undefined); return canvas;
};
export function drawCover(ctx, source, width, height, mirror = false) {
  const sw = source.videoWidth || source.width, sh = source.videoHeight || source.height;
  if (!sw || !sh) return;
  const scale = Math.max(width / sw, height / sh), dw = sw * scale, dh = sh * scale;
  ctx.save(); if (mirror) { ctx.translate(width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(source, (width - dw) / 2, (height - dh) / 2, dw, dh); ctx.restore();
}
export function getPalette(settings) {
  if (settings.palette !== 'custom') return PALETTES[settings.palette] || PALETTES.spectrum;
  const hex = settings.customColor.slice(1), n = parseInt(hex, 16);
  const r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let hue = 120;
  if (d) hue = (max === r ? (g - b) / d % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return [-160, -120, -80, -40, 0].map(offset => `hsl(${(hue + offset + 720) % 360} 90% 65%)`);
}

export class EchoRenderer {
  constructor(output, settings) {
    this.output = output; this.ctx = output.getContext('2d', { alpha: false }); this.settings = settings;
    this.mask = makeCanvas(); this.person = makeCanvas();
    this.snapshot = makeCanvas(); this.sample = makeCanvas(48, 48, true); this.sampleMask = makeCanvas(48, 48, true);
    this.releaseFrame = frame => {
      frame.image.width = frame.image.height = 1;
      if (frame.tinted) frame.tinted.width = frame.tinted.height = 1;
    };
    this.ring = new FrameRing(20, this.releaseFrame);
    this.pendingEcho = null;
    this.gate = new MotionGate(); this.maskTime = -Infinity; this.personFound = false; this.sequence = 0;
    // 初期出力とカメラ寸法が同じ場合にも作業Canvasを正しいサイズにする。
    this.resize(output.width, output.height);
  }
  resize(w, h) {
    this.clear(); this.output.width = w; this.output.height = h;
    for (const c of [this.person, this.snapshot]) { c.width = w; c.height = h; }
  }
  clear() {
    this.ring.clear();
    if (this.pendingEcho) this.releaseFrame(this.pendingEcho);
    this.pendingEcho = null; this.gate.reset(); this.maskTime = -Infinity; this.personFound = false;
  }
  setMask(alpha, width, height, time) {
    if (this.mask.width !== width || this.mask.height !== height) { this.mask.width = width; this.mask.height = height; }
    const ctx = this.mask.getContext('2d'), image = ctx.createImageData(width, height);
    for (let i = 0; i < alpha.length; i++) { const j = i * 4; image.data[j] = image.data[j + 1] = image.data[j + 2] = 255; image.data[j + 3] = alpha[i]; }
    ctx.putImageData(image, 0, 0); this.maskTime = time;
    this.capturePerson(this.snapshot, time);
  }
  capturePerson(source, time, directMask = null) {
    const { width: w, height: h } = this.output, ctx = this.person.getContext('2d');
    ctx.clearRect(0, 0, w, h); ctx.drawImage(source, 0, 0, w, h);
    ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(directMask || this.mask, 0, 0, w, h); ctx.globalCompositeOperation = 'source-over';
    this.maskTime = time;
    const sc = this.sample.getContext('2d'), mc = this.sampleMask.getContext('2d');
    sc.clearRect(0, 0, 48, 48); sc.drawImage(this.person, 0, 0, 48, 48);
    mc.clearRect(0, 0, 48, 48); mc.drawImage(directMask || this.mask, 0, 0, 48, 48);
    const rgba = sc.getImageData(0, 0, 48, 48).data, mask = mc.getImageData(0, 0, 48, 48).data;
    const alpha = new Uint8Array(48 * 48), luma = new Uint8Array(48 * 48);
    let area = 0;
    for (let i = 0; i < alpha.length; i++) { const j = i * 4; alpha[i] = mask[j + 3]; luma[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8; if (alpha[i] > 127) area++; }
    this.personFound = area > 8;
    if (!this.personFound) { this.gate.reset(); return; }
    if (!this.settings.active) return;
    if (this.gate.accept({ alpha, luma, time }, this.settings)) {
      const [tw, th] = fitDimensions(w, h, this.settings.trailEdge);
      const image = makeCanvas(tw, th); image.getContext('2d').drawImage(this.person, 0, 0, tw, th);
      // 今回の姿が「過去」になるのは次の姿を取得したとき。
      // 最新1枚は候補として別に保持し、1体設定でも新しい姿に押し出されて消えないようにする。
      if (this.pendingEcho) this.ring.push(this.pendingEcho);
      this.pendingEcho = { image, time, sequence: this.sequence++ };
    }
  }
  draw(source, now, mirror = false, directPerson = null) {
    const { width: w, height: h } = this.output, ctx = this.ctx, s = this.settings;
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0;
    drawCover(ctx, source, w, h, mirror);
    this.ring.prune(now, s.duration, s.ghostCount);
    if (!s.active || now - this.maskTime > 400) return;
    const palette = getPalette(s);
    // 背景は一切保存しない。フレームの座標・姿勢はそのまま、古い順に合成。
    for (const frame of this.ring.values()) {
      const color = palette[frame.sequence % palette.length];
      if (frame.color !== color) {
        frame.tinted ||= makeCanvas(frame.image.width, frame.image.height);
        const tc = frame.tinted.getContext('2d'), tw = frame.image.width, th = frame.image.height;
        tc.clearRect(0, 0, tw, th); tc.globalCompositeOperation = 'source-over'; tc.drawImage(frame.image, 0, 0);
        // アルファを保った着色を一度だけ計算。服装と顔の陰影を残す。
        tc.globalCompositeOperation = 'source-atop'; tc.fillStyle = color; tc.globalAlpha = 0.67; tc.fillRect(0, 0, tw, th); tc.globalAlpha = 1;
        tc.globalCompositeOperation = 'source-over'; frame.color = color;
      }
      ctx.globalAlpha = ghostAlpha(now - frame.time, s.duration, s.opacity);
      if (s.glow) { ctx.shadowColor = color; ctx.shadowBlur = 5; }
      ctx.drawImage(frame.tinted, 0, 0, w, h); ctx.shadowBlur = 0;
    }
    // 現在の人物は元のRGBで最前面へ。推論の合間もカメラ映像自体は更新する。
    ctx.globalAlpha = 1;
    const pc = this.person.getContext('2d'); pc.clearRect(0, 0, w, h);
    if (directPerson) pc.drawImage(directPerson, 0, 0, w, h);
    else {
      drawCover(pc, source, w, h, mirror);
      pc.globalCompositeOperation = 'destination-in'; pc.drawImage(this.mask, 0, 0, w, h); pc.globalCompositeOperation = 'source-over';
    }
    ctx.drawImage(this.person, 0, 0);
  }
}
