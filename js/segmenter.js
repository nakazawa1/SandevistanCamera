import { createSegmenter, copyPersonMask } from './segmentation-common.js';

export class PersonSegmenter {
  constructor(onMask, onError) { this.onMask = onMask; this.onError = onError; this.busy = false; this.generation = 0; this.id = 0; }
  async init() {
    const generation = this.generation;
    if (typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
      try {
        await new Promise((resolve, reject) => {
          const worker = new Worker(new URL('./segmenter.worker.js', import.meta.url));
          this.worker = worker;
          const timer = setTimeout(() => reject(new Error('認識エンジンの読み込みがタイムアウトしました。')), 20000);
          this.cancelInit = () => { clearTimeout(timer); reject(new Error('cancelled')); };
          worker.onerror = event => { clearTimeout(timer); reject(new Error(event.message || 'Workerの起動に失敗しました。')); };
          worker.onmessage = ({ data }) => {
            if (data.type === 'ready') { clearTimeout(timer); resolve(); }
            else if (data.type === 'error') { clearTimeout(timer); reject(new Error(data.message)); }
          };
          worker.postMessage({ type: 'init' });
        });
        this.cancelInit = null;
        if (generation !== this.generation) throw new Error('cancelled');
        this.worker.onmessage = ({ data }) => {
          if (data.type === 'mask') { this.busy = false; this.onMask(data); }
          if (data.type === 'frame-error') { this.busy = false; this.onError(new Error(data.message)); }
        };
        this.worker.onerror = event => { this.busy = false; this.onError(new Error(event.message || '人物認識が停止しました。')); };
        this.backend = 'Worker / CPU'; return;
      } catch (error) {
        this.cancelInit = null;
        this.worker?.terminate(); this.worker = null;
        if (generation !== this.generation) throw error;
        console.info('Workerを使えないためメインスレッドへ切り替えます。', error.message);
      }
    }
    const main = await createSegmenter(false);
    if (generation !== this.generation) { main.close(); throw new Error('cancelled'); }
    this.main = main; this.labels = main.getLabels(); this.backend = 'Main / GPU or CPU';
  }
  async infer(canvas, time) {
    if (this.busy) return;
    this.busy = true; const id = ++this.id, generation = this.generation;
    try {
      if (this.worker) {
        const bitmap = await createImageBitmap(canvas);
        if (generation !== this.generation || !this.worker) { bitmap.close(); this.busy = false; return; }
        this.worker.postMessage({ type: 'frame', bitmap, time, id }, [bitmap]);
      } else if (this.main) {
        const start = performance.now();
        this.main.segmentForVideo(canvas, time, result => this.onMask({ ...copyPersonMask(result, this.labels), time, id, ms: performance.now() - start }));
        this.busy = false;
      } else throw new Error('認識エンジンが利用できません。');
    } catch (error) { this.busy = false; if (generation === this.generation) this.onError(error); }
  }
  close() {
    this.generation++; this.cancelInit?.(); this.cancelInit = null; this.worker?.terminate(); this.worker = null;
    this.main?.close(); this.main = null; this.busy = false;
  }
}
