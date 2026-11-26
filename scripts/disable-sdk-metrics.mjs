// MediaPipe 1.2.3は公開の統計無効化オプションを提供していないため、
// 同梱コピーの統計送信flushだけを無効にする。人物推論には変更を加えない。
// 固定バージョンの構造を照合し、一致しなければ変更せずエラーにする。
import { readFile, writeFile } from 'node:fs/promises';
const bundle = new URL('../vendor/mediapipe/vision_bundle.mjs', import.meta.url);
const source = await readFile(bundle, 'utf8');
const marker = '// SANDEVISTAN: MediaPipe 1.2.3 metrics flush disabled';
if (!source.startsWith(marker)) {
  const start = source.indexOf('flush(t,e){if(this.error)');
  const end = source.indexOf('};class Rh', start);
  if (start < 0 || end < start || !source.slice(start, end).includes('https://odml.pa.googleapis.com/v1/log') || source.slice(start, end).length > 2000) {
    throw new Error('SDKの構造が変わりました。統計送信の無効化を再確認してください。');
  }
  const patched = source.slice(0, start) + 'flush(t,e){this.i=[];t?.()}' + source.slice(end);
  await writeFile(bundle, marker + '\n' + patched);
}
