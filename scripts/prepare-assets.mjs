// 固定したSDKとモデルを同梱する。実行時にCDNへカメラ画像を送る処理はない。
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = new URL('../', import.meta.url);
await mkdir(new URL('vendor/mediapipe/', root), { recursive: true });
await cp(new URL('node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', root), new URL('vendor/mediapipe/vision_bundle.mjs', root));
await cp(new URL('node_modules/@mediapipe/tasks-vision/wasm/', root), new URL('vendor/mediapipe/wasm/', root), { recursive: true });
await import('./disable-sdk-metrics.mjs');
await mkdir(new URL('models/', root), { recursive: true });
const modelURL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';
const response = await fetch(modelURL, { signal: AbortSignal.timeout(60000) });
if (!response.ok) throw new Error(`モデル取得失敗: ${response.status}`);
await writeFile(new URL('models/selfie_segmenter.tflite', root), new Uint8Array(await response.arrayBuffer()));
const license = await fetch('https://raw.githubusercontent.com/google-ai-edge/mediapipe/master/LICENSE', { signal: AbortSignal.timeout(30000) });
if (!license.ok) throw new Error('ライセンスを取得できませんでした。');
await writeFile(new URL('vendor/mediapipe/LICENSE', root), await license.text());
console.log(`SDKとモデルを配置しました: ${fileURLToPath(root)}`);
