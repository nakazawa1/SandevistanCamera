import test from 'node:test';
import assert from 'node:assert/strict';
import { FrameRing, MotionGate, motionDifference, fitDimensions, ghostAlpha, recordingTypes, extensionFor, FrameRateMeter, slowMotionInfo } from '../js/core.js';
const sample = (time, position = 0, luma = 120) => ({ time, alpha: Uint8Array.from({ length: 100 }, (_, i) => i >= position && i < position + 20 ? 255 : 0), luma: new Uint8Array(100).fill(luma) });

test('リングは最大20体・古い順を保ち、上書き/寿命/クリアで資源を解放', () => {
  const freed = []; const ring = new FrameRing(3, f => freed.push(f.time));
  for (let time = 0; time < 5; time++) ring.push({ time });
  assert.deepEqual([...ring.values()].map(f => f.time), [2, 3, 4]);
  assert.deepEqual(freed, [0, 1]); ring.prune(6, 3, 3);
  assert.deepEqual([...ring.values()].map(f => f.time), [4]);
  ring.clear(); assert.equal(ring.size, 0); assert.deepEqual(freed, [0, 1, 2, 3, 4]);
});
test('残像数を減らすと超過分をただちに解放', () => {
  const ring = new FrameRing(20, () => {});
  for (let time = 0; time < 20; time++) ring.push({ time });
  ring.prune(20, 5000, 1); assert.deepEqual([...ring.values()].map(f => f.time), [19]);
});
test('静止した人物は速度連動OFFでも重複しない', () => {
  const gate = new MotionGate(), settings = { interval: 100, speedGate: false, sensitivity: 0.06 };
  assert.equal(gate.accept(sample(0), settings), true);
  for (let time = 200; time <= 2000; time += 200) assert.equal(gate.accept(sample(time), settings), false);
  assert.equal(gate.accept(sample(2100, 15), settings), true);
});
test('最短間隔を守り、位置と服装内の変化を検知する', () => {
  const gate = new MotionGate(), settings = { interval: 100, speedGate: false, sensitivity: 0.06 };
  gate.accept(sample(0), settings); assert.equal(gate.accept(sample(20, 30), settings), false);
  assert.equal(gate.accept(sample(120, 30), settings), true);
  assert.equal(gate.accept(sample(240, 30, 220), settings), true);
});
test('人物外の画像差分は動きとして数えない', () => {
  const a = sample(0), b = sample(100); for (let i = 30; i < 100; i++) b.luma[i] = 255;
  assert.equal(motionDifference(a, b).change, 0);
});
test('速度連動で高速時の間隔を短縮', () => {
  const gate = new MotionGate(), settings = { interval: 300, speedGate: true, sensitivity: 0.06 };
  gate.accept(sample(0), settings);
  assert.equal(gate.accept(sample(150, 40), settings), true);
});
test('古い残像ほど薄く、期限を過ぎれば完全に透明', () => {
  assert.ok(ghostAlpha(100, 1000, 0.7) > ghostAlpha(800, 1000, 0.7));
  assert.equal(ghostAlpha(1500, 1000, 0.7), 0);
});
test('出力を偶数サイズにして縦横の比率を保つ', () => {
  assert.deepEqual(fitDimensions(1920, 1080, 960), [960, 540]);
  assert.deepEqual(fitDimensions(1080, 1920, 960), [540, 960]);
});
test('MP4優先・WebMフォールバックと非対応判定', () => {
  assert.equal(recordingTypes({ isTypeSupported: type => type === 'video/mp4' })[0], 'video/mp4');
  assert.deepEqual(recordingTypes({ isTypeSupported: () => false }), []);
  assert.deepEqual(recordingTypes(undefined), []);
  assert.equal(extensionFor('video/mp4;codecs=avc1'), 'mp4');
  assert.equal(extensionFor('video/webm'), 'webm');
});

test('FPS計測は同じフレームの再描画を除き、停止時に期限切れにする', () => {
  const meter = new FrameRateMeter();
  for (let n = 0; n <= 10; n++) { meter.add(n * 100, n); meter.add(n * 100 + 25, n); }
  assert.equal(meter.rate(1000), 10);
  assert.ok(meter.rate(1500) < 10);
  assert.equal(meter.rate(4000), null);
  meter.reset(); assert.equal(meter.rate(4000), null);
});

test('スローの説明は実測FPSと倍率を掛け、未取得と推定を明示', () => {
  assert.match(slowMotionInfo(30, 0.5), /約15.0 FPS相当/);
  assert.match(slowMotionInfo(60, 0.25), /コマ落ち感/);
  assert.match(slowMotionInfo(60, 0.5, false), /推定/);
  assert.match(slowMotionInfo(null, 0.5), /未取得/);
});
