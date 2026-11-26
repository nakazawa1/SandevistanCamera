// オリジナルの簡易人物デモ。実カメラの認識性能を示すものではない。
// 背景と人物を別Canvasに描き、実映像と同じ残像レンダラーへ入力する。
export function drawDemo(background, person, seconds) {
  const w = background.width, h = background.height;
  const bg = background.getContext('2d'), p = person.getContext('2d');
  bg.fillStyle = '#142128'; bg.fillRect(0, 0, w, h);
  const grad = bg.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#14242b'); grad.addColorStop(0.6, '#26373b'); grad.addColorStop(1, '#10201c');
  bg.fillStyle = grad; bg.fillRect(0, 0, w, h);
  for (let i = 0; i < 14; i++) {
    const x = (i * 113 + 31) % w, y = h * 0.12 + (i % 4) * h * 0.055;
    bg.fillStyle = i % 2 ? '#0b171c' : '#192c32'; bg.fillRect(x, y, 78, h * 0.6);
    bg.fillStyle = i % 3 ? '#3f627044' : '#78dbb644';
    for (let j = 0; j < 6; j++) bg.fillRect(x + 10, y + 18 + j * 28, 14, 4);
  }
  bg.fillStyle = '#0b1517'; bg.fillRect(0, h * 0.78, w, h * 0.22);
  bg.strokeStyle = '#395649'; bg.lineWidth = 1;
  for (let i = 0; i < 12; i++) { bg.beginPath(); bg.moveTo(w / 2, h * 0.73); bg.lineTo(i * w / 10 - w * 0.1, h); bg.stroke(); }
  [0.79, 0.85, 0.94].forEach(y => { bg.beginPath(); bg.moveTo(0, h * y); bg.lineTo(w, h * y); bg.stroke(); });
  bg.fillStyle = '#93c7ba'; bg.font = `${Math.round(h * 0.025)}px monospace`; bg.fillText('MOTION TEST / SYNTHETIC SUBJECT', w * 0.04, h * 0.12);
  p.clearRect(0, 0, w, h);
  const phase = seconds * 1.5, x = w * (0.5 + Math.sin(seconds * 0.6) * 0.32), y = h * 0.88;
  const scale = Math.min(w / 780, h / 500);
  p.save(); p.translate(x, y); p.scale(scale, scale);
  const swing = Math.sin(phase * 4) * 28;
  p.lineCap = 'round'; p.lineJoin = 'round';
  const limb = (points, color, width) => { p.strokeStyle = color; p.lineWidth = width; p.beginPath(); p.moveTo(...points[0]); for (const point of points.slice(1)) p.lineTo(...point); p.stroke(); };
  limb([[-10, -133], [-25 - swing, -68], [-34 - swing * 0.3, -8]], '#24333b', 23);
  limb([[12, -133], [26 + swing, -70], [36 + swing * 0.3, -9]], '#43515a', 24);
  limb([[-34 - swing * 0.3, -8], [-50 - swing * 0.3, -7]], '#c3cdc3', 13);
  limb([[36 + swing * 0.3, -9], [50 + swing * 0.3, -8]], '#dde1d2', 13);
  limb([[-27, -228], [-50 - swing * 0.3, -180], [-65 - swing * 0.4, -159]], '#64756b', 20);
  p.fillStyle = '#a9b58b'; p.beginPath(); p.moveTo(-28, -237); p.lineTo(25, -237); p.lineTo(33, -145); p.lineTo(-28, -145); p.closePath(); p.fill();
  p.fillStyle = '#3d514b'; p.fillRect(-9, -228, 17, 85); p.fillStyle = '#d1d5a3'; p.fillRect(-26, -204, 14, 35);
  p.strokeStyle = '#7defa4'; p.lineWidth = 3; p.strokeRect(-24, -200, 10, 15);
  limb([[26, -225], [45 + swing * 0.3, -185], [64 + swing * 0.4, -205]], '#b7be91', 21);
  p.fillStyle = '#c4957a'; p.fillRect(-9, -258, 18, 27); p.beginPath(); p.ellipse(0, -277, 22, 29, 0, 0, Math.PI * 2); p.fill();
  p.fillStyle = '#203038'; p.beginPath(); p.moveTo(-22, -276); p.lineTo(-21, -301); p.lineTo(-10, -313); p.lineTo(17, -307); p.lineTo(25, -287); p.lineTo(7, -291); p.lineTo(-9, -283); p.closePath(); p.fill();
  p.fillStyle = '#2a3538'; p.fillRect(3, -279, 17, 4); p.fillStyle = '#64ffe4'; p.fillRect(6, -278, 12, 2);
  p.restore();
  bg.drawImage(person, 0, 0);
}
