import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';

test('デモ・設定・エフェクト・静止画・モバイルUI', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/'); await expect(page.getByRole('heading', { name: 'SANDEVISTAN CAMERA' })).toBeVisible();
  await page.getByRole('button', { name: 'カメラなしでデモを見る' }).click();
  await expect(page.locator('#effectBadge')).toHaveText('SANDEVISTAN ACTIVE');
  await expect(page.locator('#bufferLabel')).not.toHaveText('00 ECHOES', { timeout: 5000 });
  // デモの元画像にない紫の画素を確認し、残像が実際に描画されることを検証。
  await expect.poll(() => page.locator('#output').evaluate(canvas => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let purple = 0; for (let i = 0; i < data.length; i += 4) if (data[i] > data[i + 1] * 1.25 && data[i + 2] > data[i + 1] * 1.25 && data[i + 2] > 80) purple++;
    return purple;
  }), { timeout: 5000 }).toBeGreaterThan(100);
  await page.locator('#ghostCount').fill('20'); await expect(page.locator('#ghostCountValue')).toHaveText('20体');
  await page.locator('#palette').selectOption('ultraviolet'); await page.locator('#glow').check();
  await page.getByRole('button', { name: 'サンデヴィスタン解除' }).click();
  await expect(page.locator('#effectBadge')).toHaveText('SANDEVISTAN READY');
  await page.getByRole('button', { name: 'サンデヴィスタン発動' }).click();
  await page.locator('#snapshotButton').click(); await expect(page.locator('#previewImage')).toBeVisible();
  const downloadPromise = page.waitForEvent('download'); await page.locator('#saveMedia').click();
  const download = await downloadPromise; expect(download.suggestedFilename()).toMatch(/\.png$/);
  await page.locator('#closeMedia').click();
  await page.screenshot({ path: 'test-results/desktop-demo.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  if (await page.locator('#settingsPanel').isVisible()) await page.locator('#closeSettings').click();
  await page.locator('#settingsButton').click();
  if (await page.locator('#settingsPanel').isHidden()) await page.locator('#settingsButton').click();
  await expect(page.locator('#settingsPanel')).toBeVisible(); await page.locator('#closeSettings').click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth); expect(overflow).toBe(false);
  await page.screenshot({ path: 'test-results/mobile-demo.png' });
  await page.locator('#stopCamera').click(); await expect(page.locator('#idleScreen')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Canvas合成: 背景に残像なし・古い位置を保持・現在のRGBを最前面へ', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { EchoRenderer, makeCanvas } = await import('/js/renderer.js');
    const settings = { active: true, ghostCount: 20, interval: 100, duration: 2000, opacity: 0.9, palette: 'spectrum', glow: false, trailEdge: 128, speedGate: false, sensitivity: 0.06 };
    const output = makeCanvas(100, 100), raw = makeCanvas(100, 100), mask = makeCanvas(100, 100);
    const renderer = new EchoRenderer(output, settings); renderer.resize(100, 100);
    const rc = raw.getContext('2d'), mc = mask.getContext('2d');
    rc.fillStyle = '#808080'; rc.fillRect(0, 0, 100, 100); rc.fillStyle = '#ff0000'; rc.fillRect(10, 20, 30, 60);
    mc.fillStyle = '#ffffff'; mc.fillRect(10, 20, 30, 60); renderer.capturePerson(raw, 0, mask);
    rc.fillStyle = '#808080'; rc.fillRect(0, 0, 100, 100); rc.fillStyle = '#00ff00'; rc.fillRect(25, 20, 30, 60);
    mc.clearRect(0, 0, 100, 100); mc.fillRect(25, 20, 30, 60); renderer.capturePerson(raw, 200, mask);
    // 直接人物を渡すときはRGBAの切り抜き画像にする。
    const current = makeCanvas(100, 100), cc = current.getContext('2d'); cc.fillStyle = '#00ff00'; cc.fillRect(25, 20, 30, 60);
    renderer.draw(raw, 250, false, current);
    const ctx = output.getContext('2d'), pixel = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    return { background: pixel(80, 50), old: pixel(15, 50), current: pixel(30, 50), count: renderer.ring.size };
  });
  expect(result.background).toEqual([128, 128, 128, 255]);
  expect(result.old).not.toEqual([128, 128, 128, 255]);
  expect(result.current).toEqual([0, 255, 0, 255]); expect(result.count).toBe(1);
});

test('録画・プレビュー・保存・0.5倍スロー書き出し', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/'); await page.locator('#startDemo').click();
  await page.locator('#recordButton').click(); await expect(page.locator('#recordTime')).toBeVisible();
  await expect(page.locator('#recordTime')).toContainText('00:02', { timeout: 5000 });
  await page.locator('#recordButton').click(); await expect(page.locator('#previewVideo')).toBeVisible();
  await page.locator('#previewVideo').evaluate(async video => { await video.play(); });
  await expect.poll(() => page.locator('#previewVideo').evaluate(video => video.videoWidth)).toBeGreaterThan(0);
  await page.locator('#slowSpeed').selectOption('0.5'); await expect(page.locator('#exportSlow')).toBeVisible();
  await expect(page.locator('#mediaFpsInfo')).toContainText('撮影実測');
  await expect(page.locator('#mediaFpsInfo')).toContainText('FPS相当');
  await page.locator('#exportSlow').click();
  await expect(page.locator('#mediaInfo')).toContainText('0.5× 書き出し済み', { timeout: 30000 });
  const downloadPromise = page.waitForEvent('download'); await page.locator('#saveMedia').click();
  const download = await downloadPromise; expect(download.suggestedFilename()).toMatch(/\.(mp4|webm)$/);
  await page.locator('#previewVideo').evaluate(async video => { await video.play(); });
  const duration = await page.locator('#previewVideo').evaluate(video => video.duration);
  expect(duration).toBeGreaterThan(3); expect(errors).toEqual([]);
});

test('権限拒否・録画非対応の案内とデモ継続', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('denied', 'NotAllowedError'); };
    window.MediaRecorder = undefined;
  });
  await page.goto('/'); await page.locator('#startCamera').click();
  await expect(page.locator('#toast')).toContainText('カメラの使用が許可されていません');
  await page.locator('#startDemo').click(); await page.locator('#recordButton').click();
  await expect(page.locator('#toast')).toContainText('静止画撮影');
  await expect(page.locator('#slowSpeed')).toBeDisabled();
  await expect(page.locator('#slowNote')).toContainText('書き出せません');
  await page.locator('#snapshotButton').click(); await expect(page.locator('#previewImage')).toBeVisible();
});

test('実SDK/同梱WASMでWorker・メイン両方の人物分離を実行', async ({ page }) => {
  const external = []; page.context().on('request', request => { if (/^https?:/.test(request.url()) && !request.url().startsWith('http://localhost:8086/')) external.push(request.url()); });
  await page.goto('/');
  const fixturePath = '.qa/person.jpg';
  const fixture = existsSync(fixturePath) ? 'data:image/jpeg;base64,' + readFileSync(fixturePath).toString('base64') : null;
  const result = await page.evaluate(async fixture => {
    const { PersonSegmenter } = await import('/js/segmenter.js');
    const { createSegmenter, copyPersonMask } = await import('/js/segmentation-common.js');
    const c = document.createElement('canvas'); c.width = 320; c.height = 214;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, c.width, c.height);
    if (fixture) { const image = new Image(); image.src = fixture; await image.decode(); ctx.drawImage(image, 0, 0, c.width, c.height); }
    const evaluateMask = data => {
      let count = 0; for (const a of data.alpha) if (a > 127) count++;
      return { width: data.width, height: data.height, coverage: count / data.alpha.length };
    };
    let finish, fail; const received = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
    const worker = new PersonSegmenter(finish, fail); await worker.init();
    const backend = worker.backend; await worker.infer(c, 1000); const mask = await received; worker.close();
    const main = await createSegmenter(false); let mainResult;
    main.segmentForVideo(c, 1000, result => { mainResult = evaluateMask(copyPersonMask(result, main.getLabels())); }); main.close();
    return { worker: evaluateMask(mask), main: mainResult, backend, fixture: !!fixture };
  }, fixture);
  expect(result.backend).toContain('Worker'); expect(result.worker.width).toBeGreaterThan(0); expect(result.main.width).toBeGreaterThan(0);
  if (result.fixture) { expect(result.worker.coverage).toBeGreaterThan(0.01); expect(result.worker.coverage).toBeLessThan(0.75); expect(Math.abs(result.worker.coverage - result.main.coverage)).toBeLessThan(0.1); }
  expect(external).toEqual([]);
});

test('擬似カメラストリームの開始・切替・停止・トラック解放', async ({ page }) => {
  await page.addInitScript(() => {
    window.testStreams = []; window.testFacing = [];
    navigator.mediaDevices.getUserMedia = async constraints => {
      window.testFacing.push(constraints.video.facingMode.ideal);
      const c = document.createElement('canvas'); c.width = 640; c.height = 480;
      const ctx = c.getContext('2d'); let i = 0;
      const timer = setInterval(() => { ctx.fillStyle = `rgb(${i++ % 255},80,120)`; ctx.fillRect(0, 0, 640, 480); }, 33);
      const stream = c.captureStream(30); stream.getTracks()[0].addEventListener('ended', () => clearInterval(timer));
      window.testStreams.push(stream); return stream;
    };
  });
  await page.goto('/'); await page.locator('#startCamera').click();
  await expect(page.locator('#sourceLabel')).toHaveText('LIVE CAMERA');
  await expect(page.locator('#performanceNote')).toContainText('Worker', { timeout: 30000 });
  await page.locator('#flipButton').click();
  await expect.poll(() => page.evaluate(() => window.testFacing.length)).toBe(2);
  await expect(page.locator('#sourceLabel')).toHaveText('LIVE CAMERA');
  await page.locator('#stopCamera').click();
  expect(await page.evaluate(() => window.testStreams.every(s => s.getTracks().every(t => t.readyState === 'ended')))).toBe(true);
  expect(await page.evaluate(() => window.testFacing)).toEqual(['user', 'environment']);
});

test('実人物画像の擬似カメラから服装を保持した残像を生成', async ({ page }) => {
  test.skip(!existsSync('.qa/person.jpg'), '追加の人物テスト画像がないため省略');
  const fixture = 'data:image/jpeg;base64,' + readFileSync('.qa/person.jpg').toString('base64');
  await page.addInitScript(fixture => {
    navigator.mediaDevices.getUserMedia = async () => {
      const image = new Image(); image.src = fixture; await image.decode();
      const c = document.createElement('canvas'); c.width = 960; c.height = 640;
      const ctx = c.getContext('2d'), start = performance.now();
      const draw = () => {
        const offset = Math.sin((performance.now() - start) / 1000) * 155;
        ctx.fillStyle = '#17282d'; ctx.fillRect(0, 0, 960, 640); ctx.drawImage(image, offset, 0, 960, 640);
      };
      draw(); const timer = setInterval(draw, 33), stream = c.captureStream(30);
      const track = stream.getTracks()[0], stop = track.stop.bind(track);
      track.stop = () => { clearInterval(timer); stop(); }; return stream;
    };
  }, fixture);
  await page.goto('/'); await page.locator('#startCamera').click();
  await expect(page.locator('#trackingLabel')).toHaveText('PERSON TRACKED', { timeout: 15000 });
  await expect.poll(() => page.locator('#output').evaluate(canvas => {
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > data[i + 1] * 1.25 && data[i + 2] > data[i + 1] * 1.25 && data[i + 2] > 80) count++;
    return count;
  }), { timeout: 10000 }).toBeGreaterThan(100);
  await page.screenshot({ path: 'test-results/real-person-pipeline.png' });
  await page.locator('#stopCamera').click();
});
