/* The explorer's land by night, drawn behind the owl's tree. All shapes are original. */
'use strict';
(() => {
  const scene = document.getElementById('night-scene');
  const c = document.createElement('canvas');
  c.id = 'nightsky';
  scene.prepend(c);
  const x = c.getContext('2d'), TAU = Math.PI * 2;
  let W, H, k, paper;
  const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const line = (g, pts, close) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); if (close) g.closePath(); };
  const glow = (g, px, py, r, color, alpha) => {
    const gr = g.createRadialGradient(px, py, 0, px, py, r);
    gr.addColorStop(0, `rgba(${color},${alpha})`); gr.addColorStop(1, `rgba(${color},0)`);
    g.fillStyle = gr; g.fillRect(px - r, py - r, r * 2, r * 2);
  };
  const label = (g, text, px, py, size = 14, alpha = .55) => { g.fillStyle = `rgba(196,206,255,${alpha})`; g.font = `italic ${size}px Cambria, Georgia, serif`; g.textAlign = 'center'; g.fillText(text, px, py); };
  const lake = () => [W * .62, H * .8, Math.min(W * .34, 320), Math.min(H * .055, 70)];
  /* the line of a hill: a height for every x */
  const ridge = (base, amp, phase) => px => base - amp * (Math.sin(px / W * 7 + phase) * .55 + Math.sin(px / W * 17 + phase * 2.3) * .3 + Math.sin(px / W * 41 + phase) * .15);
  const hill = (g, f, fill, rim) => {
    const pts = []; for (let px = 0; px <= W + 8; px += 8) pts.push([px, f(px)]);
    g.fillStyle = fill; line(g, [[0, H], ...pts, [W, H]], true); g.fill();
    if (rim) { g.strokeStyle = rim; g.lineWidth = 1; line(g, pts); g.stroke(); }
  };
  const fir = (g, px, py, s, fill, rim) => {
    g.fillStyle = fill;
    for (const [w, base, top] of [[11, 2, 14], [8.5, 9, 21], [6, 16, 28]]) { line(g, [[px - w * s, py - base * s], [px, py - top * s], [px + w * s, py - base * s]], true); g.fill(); g.strokeStyle = rim; g.lineWidth = .8; line(g, [[px - w * s, py - base * s], [px, py - top * s]]); g.stroke(); }
    g.fillRect(px - 1.2 * s, py - 3 * s, 2.4 * s, 4 * s);
  };
  const CONSTELLATIONS = [
    ['La Chouette', [[.08, .12], [.14, .09], [.19, .13], [.16, .18], [.10, .17], [.08, .12]]],
    ['Le Livre', [[.40, .07], [.47, .10], [.54, .06], [.55, .14], [.47, .17], [.41, .15], [.40, .07]]],
    ['La Plume', [[.66, .33], [.72, .29], [.77, .30], [.83, .24], [.90, .23]]],
    ['La Lanterne', [[.12, .38], [.17, .34], [.22, .38], [.20, .45], [.14, .45], [.12, .38]]],
    ['La Grande Ourse', [[.66, .10], [.72, .09], [.77, .12], [.81, .15], [.83, .20], [.93, .18], [.91, .13], [.81, .15]]],
    ['Le Chat', [[.36, .27], [.39, .31], [.45, .31], [.48, .27], [.49, .34], [.45, .38], [.39, .38], [.35, .34], [.36, .27]]],
    ['Le Voilier', [[.67, .47], [.73, .51], [.84, .51], [.90, .46], [.78, .46], [.78, .39], [.71, .45], [.78, .46]]],
    ['La Clé', [[.05, .53], [.09, .50], [.13, .53], [.09, .56], [.05, .53], [.13, .53], [.27, .53], [.27, .56], [.22, .53], [.22, .56]]],
  ];

  function still() {
    const p = document.createElement('canvas'); p.width = c.width; p.height = c.height;
    const g = p.getContext('2d'), r = rnd(23);
    g.scale(k, k);
    /* the milky way, then dust of stars */
    for (let i = 0; i < 46; i++) { const u = i / 45; glow(g, u * W * 1.1, H * (.52 - u * .46) + (r() - .5) * 60, 50 + r() * 70, i % 3 ? '120,130,220' : '170,120,210', .075); }
    for (let i = 0; i < W * H / 1800; i++) { const u = r(), near = i % 3 === 0; const px = near ? u * W : r() * W, py = near ? H * (.52 - u * .46) + (r() - .5) * 110 : r() * H * .7; g.fillStyle = `rgba(${r() > .8 ? '255,226,180' : '220,228,255'},${.18 + r() * .55})`; g.fillRect(px, py, r() > .93 ? 2 : 1.1, r() > .93 ? 2 : 1.1); }
    /* constellations */
    for (const [name, points] of CONSTELLATIONS) {
      const pts = points.map(([a, b]) => [a * W, b * H]);
      g.strokeStyle = 'rgba(170,185,255,.28)'; g.lineWidth = 1; g.setLineDash([3, 5]); line(g, pts); g.stroke(); g.setLineDash([]);
      for (const [px, py] of pts) { glow(g, px, py, 9, '255,236,190', .5); g.fillStyle = '#fff3d6'; g.beginPath(); g.arc(px, py, 2, 0, TAU); g.fill(); }
      label(g, name, pts.reduce((s, q) => s + q[0], 0) / pts.length, Math.max(...pts.map(q => q[1])) + 22, 13, .5);
    }
    /* far mountains with snow */
    const peak = (px, py, s) => {
      g.fillStyle = '#1d2455'; line(g, [[px - s * 1.5, py], [px, py - s * 1.5], [px + s * 1.5, py]], true); g.fill();
      g.fillStyle = '#151a45'; line(g, [[px, py - s * 1.5], [px + s * 1.5, py], [px + s * .15, py]], true); g.fill();
      g.fillStyle = 'rgba(205,215,255,.55)'; line(g, [[px - s * .42, py - s * 1.08], [px, py - s * 1.5], [px + s * .42, py - s * 1.08], [px + s * .2, py - s * 1.13], [px + s * .04, py - s * .95], [px - s * .16, py - s * 1.16]], true); g.fill();
    };
    const far = H * .68;
    for (const [a, s, dy] of [[.04, 46, 0], [.16, 70, 6], [.31, 40, 0], [.55, 58, 4], [.72, 90, 8], [.90, 62, 0]]) peak(a * W, far + dy, s);
    hill(g, ridge(H * .70, 26, 1), '#171d4a', 'rgba(150,165,240,.28)');
    label(g, 'Monts des Hiboux', W * .36, H * .655, 16);
    for (let px = 0; px < W; px += 15) { const f = ridge(H * .735, 22, 3); if (r() > .25) fir(g, px + r() * 8, f(px) + 8, .55 + r() * .5, '#121740', 'rgba(120,140,220,.18)'); }
    hill(g, ridge(H * .745, 20, 3), '#121740');
    /* lake with the moon's path */
    const [lx, ly, rx, ry] = lake();
    g.fillStyle = '#1c2a63'; g.beginPath(); g.ellipse(lx, ly, rx, ry, 0, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(150,170,255,.45)'; g.lineWidth = 1.2; g.stroke();
    glow(g, lx - rx * .25, ly, ry * 1.5, '255,238,190', .22);
    label(g, 'Lac Tranquille', lx - rx * .5, ly - ry - 8, 14);
    /* the near ground */
    hill(g, ridge(H * .885, 18, 5), '#0e1234', 'rgba(130,150,235,.3)');
    const ground = ridge(H * .885, 18, 5);
    /* forests at both edges */
    for (let i = 0; i < 34; i++) { const left = i % 2, px = left ? W * (.22 + r() * .16) : W * (.68 + r() * .34), py = ground(px) + 10 + r() * H * .07; fir(g, px, py, .8 + r() * .9, '#0a0d28', 'rgba(130,150,235,.25)'); }
    label(g, 'Forêt des Fiches', W * .32, H - 14, 14);
    return p;
  }

  /* cats in the dark: only their eyes show. [x, y, eye width, colour, rhythm] */
  const EYES = [
    [.36, .895, 12, '200,255,80', 0], [.64, .925, 10, '255,200,50', 2.3], [.17, .815, 8, '110,240,255', 4.1],
    [.09, .952, 7, '255,200,50', 1.2], [.83, .972, 7, '200,255,80', 3.4], [.55, .742, 5, '200,255,80', 5.2],
    [.44, .975, 6, '110,240,255', .7], [.12, .725, 4.5, '255,200,50', 2.9],
  ];
  const shut = (t, phase) => (t + phase * 1.7) % 5.5 < .16; // a blink
  function eye(px, py, w, color, closed, gaze) {
    glow(x, px, py, w * 3.4, color, closed ? .08 : .6);
    if (closed) { x.strokeStyle = `rgba(${color},.8)`; x.lineWidth = 1.4; x.beginPath(); x.moveTo(px - w, py); x.quadraticCurveTo(px, py + w * .45, px + w, py); x.stroke(); return; }
    x.fillStyle = `rgb(${color})`; x.beginPath(); x.moveTo(px - w, py); x.quadraticCurveTo(px, py - w * 1.25, px + w, py); x.quadraticCurveTo(px, py + w * 1.25, px - w, py); x.fill();
    x.fillStyle = '#04050f'; x.beginPath(); x.ellipse(px + gaze * w * .3, py, w * .17, w * .6, 0, 0, TAU); x.fill();
    x.fillStyle = '#fff'; x.beginPath(); x.arc(px + gaze * w * .3 + w * .25, py - w * .28, w * .14, 0, TAU); x.fill();
  }
  function cats(t) {
    const unit = k * innerWidth / c.width; // screen pixels for one drawing unit
    for (const [fx, fy, w, color, phase] of EYES) {
      x.save(); x.translate(W * fx, H * fy); x.scale(1 / unit, 1 / unit);
      for (const side of [-1, 1]) eye(side * w * 1.35, 0, w, color, shut(t, phase), Math.sin(t * .45 + phase));
      x.restore();
    }
  }

  function draw(t) {
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.drawImage(paper, 0, 0); x.setTransform(k, 0, 0, k, 0, 0);
    const r = rnd(5);
    /* stars that sparkle */
    for (let i = 0; i < 26; i++) {
      const px = r() * W, py = r() * H * .58, a = Math.max(0, Math.sin(t * (.7 + r()) + i * 2.1)), s = 2 + a * 4;
      x.strokeStyle = `rgba(235,240,255,${a * .8})`; x.lineWidth = .9; x.beginPath(); x.moveTo(px - s, py); x.lineTo(px + s, py); x.moveTo(px, py - s); x.lineTo(px, py + s); x.stroke();
    }
    /* a shooting star now and then */
    const cycle = t % 9;
    if (cycle < 1.1) {
      const n = Math.floor(t / 9), sx = W * (.2 + (n * .37) % .7) - cycle * 180, sy = H * (.06 + (n * .23) % .3) + cycle * 90;
      const tail = x.createLinearGradient(sx, sy, sx + 90, sy - 45); tail.addColorStop(0, `rgba(255,248,220,${1 - cycle / 1.1})`); tail.addColorStop(1, 'rgba(255,248,220,0)');
      x.strokeStyle = tail; x.lineWidth = 2; x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + 90, sy - 45); x.stroke();
    }
    /* drifting night clouds */
    for (let i = 0; i < 4; i++) { const px = ((i * .31 + t * .006) % 1.4 - .2) * W, py = H * (.14 + i * .13); for (let j = 0; j < 4; j++) glow(x, px + j * 34, py + (j % 2) * 9, 48, '130,140,205', .085); }
    /* ripples, moon glints and the boat with its lantern */
    const [lx, ly, rx, ry] = lake();
    for (let i = 0; i < 14; i++) {
      const px = lx - rx * .25 + Math.sin(i * 2.7) * ry * .7 + Math.sin(t * 1.3 + i) * 5, py = ly - ry * .7 + i * ry * .105, w = 4 + Math.abs(Math.sin(t * 2 + i * 1.7)) * 13;
      x.strokeStyle = 'rgba(255,236,185,.5)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(px - w, py); x.lineTo(px + w, py); x.stroke();
    }
    const bx = lx + rx * .2 + Math.sin(t * .09) * rx * .45, by = ly + ry * .1 + Math.sin(t * 1.3) * 1.5, side = Math.cos(t * .09) > 0 ? 1 : -1;
    x.save(); x.translate(bx, by); x.scale(side, 1);
    x.fillStyle = '#0a0d28'; x.strokeStyle = 'rgba(180,195,255,.55)'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(-22, -3); x.quadraticCurveTo(-15, 9, 0, 9); x.quadraticCurveTo(17, 9, 27, -6); x.quadraticCurveTo(3, 1, -22, -3); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -40); x.stroke();
    x.fillStyle = '#39427f'; x.beginPath(); x.moveTo(1, -38); x.quadraticCurveTo(22, -24, 19, -8); x.lineTo(2, -8); x.fill();
    glow(x, 25, -10, 26, '255,190,90', .55); x.fillStyle = '#ffd47a'; x.fillRect(23, -13, 5, 6);
    x.restore();
    /* windmill on the left, one window lit */
    const mx = W * .13, my = H * .66;
    x.fillStyle = '#181e4c'; x.strokeStyle = 'rgba(160,175,245,.45)'; x.lineWidth = 1;
    line(x, [[mx - 14, my + 46], [mx - 8, my], [mx + 8, my], [mx + 14, my + 46]], true); x.fill(); x.stroke();
    x.beginPath(); x.moveTo(mx - 11, my); x.quadraticCurveTo(mx, my - 20, mx + 11, my); x.closePath(); x.fill(); x.stroke();
    glow(x, mx, my + 18, 16, '255,190,90', .45); x.fillStyle = '#ffcf6b'; x.fillRect(mx - 3, my + 14, 6, 8);
    x.save(); x.translate(mx, my - 4); x.rotate(t * .35);
    for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); x.fillStyle = 'rgba(190,200,255,.2)'; line(x, [[2, -9], [11, -11], [11, -38], [2, -38]], true); x.fill(); x.stroke(); x.beginPath(); x.moveTo(0, 0); x.lineTo(1, -40); x.stroke(); }
    x.restore();
    /* fireflies */
    for (let i = 0; i < 22; i++) {
      const hx = i % 2 ? r() * W * .35 : W * (.6 + r() * .4), hy = H * (.55 + r() * .4);
      const px = hx + Math.sin(t * .5 + i) * 22, py = hy + Math.cos(t * .7 + i * 1.7) * 14, a = .25 + .75 * Math.max(0, Math.sin(t * 1.8 + i * 2.3));
      glow(x, px, py, 9, '210,255,140', a * .6); x.fillStyle = `rgba(240,255,190,${a})`; x.beginPath(); x.arc(px, py, 1.6, 0, TAU); x.fill();
    }
    cats(t);
  }

  const on = () => document.body.classList.contains('night');
  const still_ = () => localStorage.getItem('fichette-motion') === 'off';
  function size() {
    if (!on() || !innerWidth || !innerHeight) return;
    const dpr = Math.min(3, devicePixelRatio || 1);
    c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr);
    k = dpr * Math.max(.5, Math.min(1, innerWidth / 1100, innerHeight / 800)); W = c.width / k; H = c.height / k;
    paper = still(); draw(performance.now() / 1000);
  }
  addEventListener('resize', size);
  let was = false;
  new MutationObserver(() => { if (on() !== was) { was = on(); size(); } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  was = on(); size();
  let last = 0;
  (function loop(ms) { requestAnimationFrame(loop); if (ms - last < 33 || !on() || still_() || !paper || document.hidden) return; last = ms; draw(ms / 1000); })(0);
})();
