// SDK/モデルは同じオリジンから読む。カメラ画像のネットワーク送信は行わない。
export const SDK_URL = new URL('../vendor/mediapipe/vision_bundle.mjs', import.meta.url).href;
export const WASM_URL = new URL('../vendor/mediapipe/wasm', import.meta.url).href;
export const MODEL_URL = new URL('../models/selfie_segmenter.tflite', import.meta.url).href;

export async function createSegmenter(worker = false) {
  const { FilesetResolver, ImageSegmenter } = await import(SDK_URL);
  // 現行SDKのDOMローダーはclassic scriptを挿入するため通常版を指定する。
  // Worker側もclassicで起動し、importScriptsで同じローダーを使用する。
  const files = await FilesetResolver.forVisionTasks(WASM_URL);
  const options = {
    baseOptions: { modelAssetPath: MODEL_URL, delegate: worker ? 'CPU' : 'GPU' },
    runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
  };
  try { return await ImageSegmenter.createFromOptions(files, options); }
  catch (error) {
    if (worker) throw error;
    // WebGLが使えない端末ではCPUへ切り替える。
    options.baseOptions.delegate = 'CPU';
    return ImageSegmenter.createFromOptions(files, options);
  }
}

export function copyPersonMask(result, labels) {
  const masks = result.confidenceMasks;
  if (!masks?.length) throw new Error('人物マスクが返されませんでした。');
  // 固定モデルは前景確率1枚を返す。複数チャンネルの場合はpersonラベルを使う。
  const personIndex = labels.findIndex(label => /^(person|people|foreground)$/i.test(label));
  const index = masks.length === 1 ? 0 : (personIndex >= 0 ? personIndex : 1);
  const mask = masks[index];
  const floats = mask.getAsFloat32Array();
  const alpha = new Uint8ClampedArray(floats.length);
  for (let i = 0; i < floats.length; i++) {
    // 広いぼかしは使わず、信頼度0.4〜0.65の狭い境界だけをアンチエイリアス。
    const t = Math.max(0, Math.min(1, (floats[i] - 0.4) / 0.25));
    alpha[i] = Math.round(t * t * (3 - 2 * t) * 255);
  }
  return { alpha, width: mask.width, height: mask.height };
}
