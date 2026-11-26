import { test, expect } from '@playwright/test';

test('残像1体でも直前の姿を保持し、背景と現在の人物は元のRGBを保つ', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { EchoRenderer, makeCanvas } = await import('/js/renderer.js');
    const settings = { active: true, ghostCount: 1, interval: 300, duration: 2000, opacity: 1, palette: 'spectrum', glow: false, trailEdge: 160, speedGate: true, sensitivity: 0.02 };
    const output = makeCanvas(160, 100), raw = makeCanvas(160, 100), mask = makeCanvas(160, 100);
    const renderer = new EchoRenderer(output, settings), rc = raw.getContext('2d'), mc = mask.getContext('2d');
    const pose = (x, time) => {
      rc.fillStyle = '#304050'; rc.fillRect(0, 0, 160, 100);
      rc.fillStyle = '#c09060'; rc.fillRect(x, 20, 20, 60);
      // 服の模様も残像画像そのものに保持する。
      rc.fillStyle = '#2040a0'; rc.fillRect(x, 35, 20, 10);
      mc.clearRect(0, 0, 160, 100); mc.fillStyle = 'white'; mc.fillRect(x, 20, 20, 60);
      renderer.capturePerson(raw, time, mask);
      const current = makeCanvas(160, 100), cc = current.getContext('2d');
      cc.drawImage(raw, 0, 0); cc.globalCompositeOperation = 'destination-in'; cc.drawImage(mask, 0, 0);
      renderer.draw(raw, time + 1, false, current);
    };
    pose(10, 0); pose(50, 150); pose(90, 300);
    const frame = [...renderer.ring.values()][0], fc = frame.image.getContext('2d');
    const pixel = (ctx, x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    const result = { count: renderer.ring.size, time: frame.time, old: pixel(output.getContext('2d'), 55, 25),
      background: pixel(output.getContext('2d'), 140, 50), current: pixel(output.getContext('2d'), 95, 25),
      pattern: pixel(fc, 55, 40), outsideAlpha: pixel(fc, 140, 50)[3] };
    renderer.clear(); result.cleared = renderer.pendingEcho === null && renderer.ring.size === 0; return result;
  });
  expect(result.count).toBe(1); expect(result.time).toBe(150);
  expect(result.old).not.toEqual([48, 64, 80, 255]);
  expect(result.background).toEqual([48, 64, 80, 255]);
  expect(result.current).toEqual([192, 144, 96, 255]);
  expect(result.pattern).toEqual([32, 64, 160, 255]);
  expect(result.outsideAlpha).toBe(0); expect(result.cleared).toBe(true);
});

test('30/60FPS設定と縦横画面で操作でき、横にはみ出さない', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/'); await page.locator('#startDemo').click();
  await page.locator('#targetFps').selectOption('60');
  await page.locator('#slowSpeed').selectOption('0.25');
  await expect(page.locator('#slowNote')).toContainText('FPS相当', { timeout: 5000 });
  await page.locator('#closeSettings').click();
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await expect(page.locator('#recordButton')).toBeVisible();
    await page.screenshot({ path: `test-results/viewport-${viewport.width}.png`, fullPage: true });
  }
  await page.locator('#stopCamera').click(); expect(errors).toEqual([]);
});

test('人物認識が使えなくても通常カメラと静止画へ復帰できる', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = undefined;
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 240;
      c.getContext('2d').fillRect(0, 0, 320, 240); return c.captureStream(30);
    };
  });
  await page.route('**/models/*.tflite', route => route.abort());
  await page.goto('/'); await page.locator('#startCamera').click();
  await expect(page.locator('#statusText')).toContainText('通常カメラは使用できます', { timeout: 30000 });
  await expect(page.locator('#effectBadge')).toHaveText('SANDEVISTAN READY');
  await page.locator('#snapshotButton').click(); await expect(page.locator('#previewImage')).toBeVisible();
});

test('0.25倍書き出しの中止後も元動画を保持し保存できる', async ({ page }) => {
  await page.goto('/'); await page.locator('#startDemo').click();
  await page.locator('#recordButton').click();
  await expect(page.locator('#recordTime')).toContainText('00:01', { timeout: 5000 });
  await page.locator('#recordButton').click(); await expect(page.locator('#previewVideo')).toBeVisible();
  const original = await page.locator('#saveMedia').getAttribute('href');
  await page.locator('#slowSpeed').selectOption('0.25'); await page.locator('#exportSlow').click();
  await expect(page.locator('#cancelExport')).toBeVisible(); await page.locator('#cancelExport').click();
  await expect(page.locator('#toast')).toContainText('元の動画は保持');
  await expect(page.locator('#saveMedia')).toHaveAttribute('href', original);
  await expect(page.locator('#saveMedia')).toBeVisible();
});

test('60FPSを要求しても低FPSのカメラを60FPSと扱わない', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sandevistan-settings-v2', JSON.stringify({ targetFps: 60, slowSpeed: 0.5 }));
    navigator.mediaDevices.getUserMedia = async constraints => {
      window.requestedFps = constraints.video.frameRate.ideal;
      const c = document.createElement('canvas'); c.width = 320; c.height = 240;
      const ctx = c.getContext('2d'); let n = 0;
      const timer = setInterval(() => { ctx.fillStyle = `rgb(${n++ % 255},60,80)`; ctx.fillRect(0, 0, 320, 240); }, 100);
      const stream = c.captureStream(10), track = stream.getVideoTracks()[0], stop = track.stop.bind(track);
      track.stop = () => { clearInterval(timer); stop(); }; return stream;
    };
  });
  await page.goto('/'); await page.locator('#startCamera').click();
  await expect(page.locator('#sourceLabel')).toHaveText('LIVE CAMERA');
  await expect(page.locator('#cameraFpsNote')).toContainText('（実測）');
  await page.locator('#recordButton').click();
  await expect(page.locator('#recordTime')).toContainText('00:02', { timeout: 5000 });
  await page.locator('#recordButton').click(); await expect(page.locator('#previewVideo')).toBeVisible();
  const info = await page.locator('#mediaFpsInfo').textContent();
  const rate = Number(info.match(/約([\d.]+) FPS/)?.[1]);
  expect(await page.evaluate(() => window.requestedFps)).toBe(60);
  expect(rate).toBeGreaterThan(3); expect(rate).toBeLessThan(20);
  expect(info).toContain('コマ落ち感');
});
