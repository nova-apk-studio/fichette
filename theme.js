/* Day and night, drawn behind the pages: by day an explorer's map, by night an eagle owl in its tree.
   Settings holds the choice and the card transparency. All drawings are original. */
'use strict';
(() => {
  const calm = { get matches() { return localStorage.getItem('fichette-motion') === 'off'; } };
  let choice = localStorage.getItem('fichette-theme') || 'auto';
  let night = false;

  /* ---------- the night scene ---------- */
  const scene = document.createElement('div');
  scene.id = 'night-scene'; scene.setAttribute('aria-hidden', 'true');
  let stars = '';
  for (let i = 0; i < 70; i++) stars += `<i style="left:${(i * 137) % 100}%;top:${(i * 61) % 70}%;animation-delay:${-(i % 9) / 2}s;opacity:${.3 + (i % 5) / 8}"></i>`;
  scene.innerHTML = `<div class="stars">${stars}</div><svg id="scene" viewBox="0 0 520 760" aria-hidden="true">
  <g class="night-only">
    <circle cx="150" cy="120" r="70" fill="#fdefc0" opacity=".10"/><circle cx="150" cy="120" r="38" fill="#fbeec4" opacity=".92"/>
    <circle cx="138" cy="110" r="7" fill="#d8c690" opacity=".5"/><circle cx="163" cy="132" r="9" fill="#d8c690" opacity=".45"/>
  </g>
  <path d="M0 760 Q140 690 300 722 T520 700 V760Z" fill="#0d1233" opacity=".75"/>
  <!-- trunk and branches -->
  <g fill="#241a2e">
    <path d="M452 760 C468 640 440 560 456 470 C466 400 446 330 462 250 C470 205 492 170 520 150 V760Z"/>
    <path d="M414 760 Q452 735 455 700 L520 760Z"/>
    <path d="M462 470 C400 452 330 462 246 438 C212 428 186 432 160 446 C190 420 222 412 256 420 C330 440 400 420 466 432Z"/>
    <path d="M462 300 C420 270 372 264 318 226 C360 244 420 240 468 262Z"/>
    <path d="M470 560 C430 540 402 544 366 514 C398 526 440 514 474 528Z"/>
    <path d="M262 426 C240 398 232 380 208 368 C236 372 258 394 280 424Z"/>
  </g>
  <g>
    <g class="leaves" fill="#1f4a46"><ellipse cx="300" cy="214" rx="46" ry="30"/><ellipse cx="344" cy="194" rx="52" ry="34"/><ellipse cx="338" cy="232" rx="40" ry="24"/></g>
    <g class="leaves b" fill="#26574d"><ellipse cx="470" cy="150" rx="84" ry="58"/><ellipse cx="420" cy="182" rx="56" ry="40"/><ellipse cx="504" cy="220" rx="60" ry="48"/><ellipse cx="444" cy="108" rx="52" ry="34"/></g>
    <g class="leaves c" fill="#1c3f42"><ellipse cx="196" cy="366" rx="34" ry="20"/><ellipse cx="170" cy="446" rx="30" ry="17"/><ellipse cx="360" cy="508" rx="42" ry="24"/><ellipse cx="505" cy="380" rx="50" ry="62"/></g>
  </g>
  <g fill="#6fae86"><path class="leaf" d="M430 200q10-8 16 2q-8 10-16-2z"/><path class="leaf" style="animation-delay:-6s" d="M340 240q10-8 16 2q-8 10-16-2z"/></g>

  <!-- the owl: drawn around (0,0) = the middle of its body, filled by the script below -->
  <g id="owl" transform="translate(318 364) scale(1.35)"></g>
</svg>`;
  document.body.append(scene);

/* ---- an eagle owl, built feather by feather (original drawing) ---- */
(() => {
  let seed = 11;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = v => v.toFixed(1);
  /* one feather, from its root (x,y), pointing along angle a (degrees, 90 = down) */
  const feather = (x, y, a, len, wid, fill, extra = '') =>
    `<path transform="translate(${n(x)} ${n(y)}) rotate(${n(a)})" d="M0 0C${n(len * .25)} ${n(-wid)} ${n(len * .8)} ${n(-wid * .8)} ${n(len)} 0C${n(len * .8)} ${n(wid * .8)} ${n(len * .25)} ${n(wid)} 0 0Z" fill="${fill}" ${extra}/>`;
  const quill = (x, y, a, len, color = '#2a1a10', w = .5) => `<path transform="translate(${n(x)} ${n(y)}) rotate(${n(a)})" d="M2 0H${n(len * .9)}" stroke="${color}" stroke-width="${w}" fill="none"/>`;
  const bars = (x, y, a, len, wid) => [.38, .56, .74].map(k => `<path transform="translate(${n(x)} ${n(y)}) rotate(${n(a)})" d="M${n(len * k)} ${n(-wid * .55)}q3 ${n(wid * .55)} 0 ${n(wid * 1.1)}" stroke="#2a1a10" stroke-width="2" opacity=".55" fill="none"/>`).join('');
  const long = (x, y, a, len, wid, fill) => feather(x, y, a, len, wid, fill, 'stroke="#24170e" stroke-width=".7"') + bars(x, y, a, len, wid) + quill(x, y, a, len);

  const defs = `<defs>
    <radialGradient id="oBody" cx=".42" cy=".3" r=".85"><stop offset="0" stop-color="#c29766"/><stop offset=".55" stop-color="#8a6240"/><stop offset="1" stop-color="#3f2b1c"/></radialGradient>
    <radialGradient id="oBreast" cx=".5" cy=".35" r=".65"><stop offset="0" stop-color="#fbeed3"/><stop offset=".7" stop-color="#dfc095"/><stop offset="1" stop-color="#b08a5e"/></radialGradient>
    <linearGradient id="oWing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9c7148"/><stop offset="1" stop-color="#4a3221"/></linearGradient>
    <radialGradient id="oDisc" cx=".5" cy=".5" r=".55"><stop offset="0" stop-color="#f7e6c4"/><stop offset=".72" stop-color="#d4aa76"/><stop offset="1" stop-color="#8c6038"/></radialGradient>
    <radialGradient id="oIris" cx=".5" cy=".62" r=".6"><stop offset="0" stop-color="#ffe27a"/><stop offset=".5" stop-color="#ff9d14"/><stop offset="1" stop-color="#9a3d02"/></radialGradient>
    <linearGradient id="oBeak" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8d8273"/><stop offset=".55" stop-color="#3b342d"/><stop offset="1" stop-color="#14100d"/></linearGradient>
    <clipPath id="oClip"><path d="M0-44C30-44 43-18 41 8C39 36 20 52 0 52C-20 52-39 36-41 8C-43-18-30-44 0-44Z"/></clipPath>
    <clipPath id="oEyeL"><circle cx="-14.5" cy="-4" r="11"/></clipPath><clipPath id="oEyeR"><circle cx="14.5" cy="-4" r="11"/></clipPath>
  </defs>`;

  /* tail */
  let tail = '';
  for (const k of [-3, 3, -2, 2, -1, 1, 0]) tail += long(k * 4, 36, 90 - k * 6, 42 - Math.abs(k) * 2, 6, 'url(#oWing)');

  /* body: rows of small feathers, then the breast with its dark streaks */
  let coat = '';
  for (let row = 0; row < 11; row++) for (let i = -6; i <= 6; i++) {
    const x = i * 7 + (row % 2) * 3.5 + r() * 2 - 1, y = -34 + row * 7.6 + r() * 2;
    coat += feather(x, y, 90 + i * 4 + r() * 8 - 4, 11, 3.6, r() > .5 ? '#a97d52' : '#70492e', 'opacity=".75"');
  }
  let breast = `<ellipse cy="10" rx="27" ry="40" fill="url(#oBreast)"/>`;
  for (let row = 0; row < 9; row++) for (let i = -3; i <= 3; i++) {
    const x = i * 7.4 + (row % 2) * 3.7, y = -18 + row * 7.4;
    if (Math.abs(x) > 26 - Math.max(0, row - 5) * 4) continue;
    breast += feather(x, y, 90 + i * 3, 9 - row * .5, 1.9 - row * .12, '#4c2f19', `opacity="${n(.85 - row * .05)}"`);
    breast += `<path d="M${n(x - 3.2)} ${n(y + 6)}q1.600 1.4 3.200 0t3.200 0" stroke="#7d5731" stroke-width=".6" fill="none" opacity=".7"/>`;
  }

  /* a folded wing (left side; the right one is its mirror) */
  let fold = `<path d="M-30-20C-46-6-47 20-36 40C-30 52-20 60-10 62C-22 44-25 20-22-4C-22-16-26-22-30-20Z" fill="url(#oWing)" stroke="#24170e" stroke-width=".8"/>`;
  for (let i = 0; i < 5; i++) fold += long(-37 + i * 4, 16 + i * 4, 76 - i * 7, 40 - i * 2, 4.6, 'url(#oWing)');
  for (let row = 0; row < 4; row++) for (let i = 0; i < 4 - (row > 2); i++) {
    const x = -39 + i * 5.2 + row * 1.5, y = -14 + row * 9 + i * 2;
    fold += feather(x, y, 80 - i * 6, 15, 4.4, row % 2 ? '#8d633f' : '#a67a4f', 'stroke="#2f1f13" stroke-width=".6"') + quill(x, y, 80 - i * 6, 15, '#e7cfa6');
  }

  /* an open wing, for flying */
  let open = '';
  for (let i = 0; i < 10; i++) open += long(-62 - i * 3, -20 + i * .6, 193 - i * 12, 66 - i * 1.5, 7, 'url(#oWing)');
  for (let i = 0; i < 8; i++) open += long(-24 - i * 6, -6 - i * 1.6, 100 + i * 3, 36 + i, 6, 'url(#oWing)');
  open += `<path d="M-18-16C-40-34-66-36-96-24C-78-14-52-2-20 14Z" fill="url(#oWing)"/>`;
  for (let row = 0; row < 3; row++) for (let i = 0; i < 11; i++) {
    const x = -20 - i * 6.6, y = -13 + row * 6 - Math.sin(i / 10 * 2.4) * 13;
    open += feather(x, y, 120 + i * 5, 16, 4.6, row % 2 ? '#8d633f' : '#b0855a', 'stroke="#2f1f13" stroke-width=".6"');
  }

  /* head */
  let tufts = '';
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) tufts += feather(s * (18 + i * 2), -22 + i * .8, -90 + s * (16 + i * 6), 28 - i * 2.2, 4.4, i % 2 ? '#3a2616' : '#8a6240', 'stroke="#24170e" stroke-width=".5"');
  let skull = `<path d="M-35-4C-37-26-22-36 0-34C22-36 37-26 35-4C34 16 18 26 0 26C-18 26-34 16-35-4Z" fill="url(#oBody)"/>`;
  for (let i = 0; i < 60; i++) { const x = r() * 56 - 28, y = -31 + r() * 14; skull += feather(x, y, -90 + x * 1.6, 7, 1.8, r() > .5 ? '#c49a69' : '#3f2a19', 'opacity=".8"'); }
  let disc = '';
  for (const s of [-1, 1]) {
    disc += `<ellipse cx="${s * 14.500}" cy="-2" rx="18.500" ry="20" fill="url(#oDisc)"/>`;
    for (let i = 0; i < 44; i++) { const a = i / 44 * 360 + r() * 6, k = a * Math.PI / 180; disc += `<path d="M${n(s * 14.5 + Math.cos(k) * 11.5)} ${n(-3 + Math.sin(k) * 12)}L${n(s * 14.5 + Math.cos(k) * (16 + r() * 4))} ${n(-2 + Math.sin(k) * (17 + r() * 4))}" stroke="${r() > .5 ? '#7a5030' : '#fff0d0'}" stroke-width=".7" opacity=".65"/>`; }
    disc += `<path d="M${s * 27}-18C${s * 38}-6 ${s * 34} 16 ${s * 14} 21C${s * 8} 22 ${s * 3} 20 0 16" stroke="#2f1d10" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  }
  let brows = '';
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) brows += feather(s * (1 + i * 1.3), -9 - i * 1.2, s > 0 ? -68 + i * 6 : -112 - i * 6, 17 - i * .6, 2.6, i % 3 ? '#f8ebcd' : '#b98d5c');
  const eye = (cx, id) => `<circle cx="${cx}" cy="-4" r="12.600" fill="#23150b"/><g clip-path="url(#${id})"><circle cx="${cx}" cy="-4" r="11" fill="url(#oIris)"/>
    <g class="pupil"><circle cx="${cx}" cy="-4" r="6.200" fill="#0b0705"/><circle cx="${cx + 3}" cy="-7.500" r="2.300" fill="#fff"/><circle cx="${cx - 2.600}" cy="-1" r="1" fill="#fff" opacity=".8"/></g>
    <path d="M${cx - 11}-4A11 11 0 0 1 ${cx + 11}-4Q${cx}-13 ${cx - 11}-4Z" fill="#000" opacity=".25"/>
    <g class="lid"><rect x="${cx - 12}" y="-16" width="24" height="24" fill="#b88c5c"/><path d="M${cx - 10} 4q10 5 20 0" stroke="#3a2414" stroke-width="1.6" fill="none"/></g></g>`;
  const beak = `<path d="M-6 4C-4 1 4 1 6 4C6 11 3 18 0 21C-3 18-6 11-6 4Z" fill="url(#oBeak)" stroke="#1a120c" stroke-width=".6"/><path d="M-1 5q-2 5 0 11" stroke="#d9cfbf" stroke-width="1" fill="none" opacity=".6"/>
    <g stroke="#f3e3c0" stroke-width=".5" fill="none" opacity=".8"><path d="M-4 8q-8 2-12 8M-4 11q-6 3-8 10M4 8q8 2 12 8M4 11q6 3 8 10"/></g>`;

  const foot = x => `<g transform="translate(${x} 50)"><ellipse rx="8" ry="6" fill="url(#oBreast)"/>${[-6, 0, 6].map(d => `<path d="M${d * .4} 1Q${d} 4 ${d} 8" stroke="#d9b98a" stroke-width="4.200" fill="none" stroke-linecap="round"/><path d="M${d} 8q.500 4-2.500 6" stroke="#17100b" stroke-width="1.800" fill="none" stroke-linecap="round"/>`).join('')}</g>`;

  document.getElementById('owl').innerHTML = `${defs}<g class="breath">
    <g id="wings" display="none"><g id="wl">${open}</g><g id="wr"><g transform="scale(-1 1)">${open}</g></g></g>
    ${tail}
    <g clip-path="url(#oClip)"><rect x="-45" y="-46" width="90" height="100" fill="url(#oBody)"/>${coat}${breast}</g>
    <g id="folded">${fold}<g transform="scale(-1 1)">${fold}</g></g>
    <g id="head"><g transform="translate(0 -36)">${tufts}${skull}${disc}<g id="eyes">${eye(-14.5, 'oEyeL')}${eye(14.5, 'oEyeR')}</g>${brows}${beak}</g></g>
    <g id="feet">${foot(-13)}${foot(13)}</g>
  </g>`;

  /* real leaves over each clump of the tree */
  for (const group of document.querySelectorAll('#scene .leaves')) {
    let html = '';
    for (const e of group.querySelectorAll('ellipse')) {
      const cx = +e.getAttribute('cx'), cy = +e.getAttribute('cy'), rx = +e.getAttribute('rx'), ry = +e.getAttribute('ry');
      e.setAttribute('opacity', '.55');
      for (let i = 0; i < rx * ry / 24; i++) {
        const a = r() * 6.283, k = Math.sqrt(r()) * 1.08;
        html += feather(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k, r() * 360, 11 + r() * 6, 4.5, ['#24524a', '#2f665a', '#1c4341', '#3d7a63'][Math.floor(r() * 4)]);
      }
    }
    group.insertAdjacentHTML('beforeend', html);
  }
})();

  /* ---------- the owl's life ---------- */
  const owl = document.getElementById('owl'), head = document.getElementById('head'), wings = document.getElementById('wings'),
    folded = document.getElementById('folded'), feet = document.getElementById('feet'), wl = document.getElementById('wl'), wr = document.getElementById('wr');
  const HOME = [318, 364], K = 1.35;
  let flying = false;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function blink(times = 1, held = 140) {
    for (let i = 0; i < times; i++) { owl.classList.add('shut'); await wait(held); owl.classList.remove('shut'); await wait(170); }
  }
  const look = (angle, gaze) => { head.style.transform = `rotate(${angle}deg)`; owl.querySelectorAll('.pupil').forEach(p => p.style.transform = `translate(${gaze}px,0)`); };
  async function lookAround() { look(-14, -3); await wait(1300); look(13, 3); await wait(1300); look(0, 0); }
  const curve = (p0, p1, p2, p3, t) => [0, 1].map(k => (1 - t) ** 3 * p0[k] + 3 * (1 - t) ** 2 * t * p1[k] + 3 * (1 - t) * t * t * p2[k] + t ** 3 * p3[k]);
  function glide(points, ms, scale) {
    return new Promise(done => {
      const start = performance.now();
      (function step(now) {
        const u = Math.max(0, Math.min(1, (now - start) / ms)), t = u < .5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
        const [x, y] = curve(...points, t), flap = Math.sin(now / 75) * 30, size = scale[0] + (scale[1] - scale[0]) * t;
        owl.setAttribute('transform', `translate(${x} ${y + Math.sin(now / 75) * 5}) scale(${size * K})`);
        wl.setAttribute('transform', `rotate(${flap} -22 -4)`); wr.setAttribute('transform', `rotate(${-flap} 22 -4)`);
        u < 1 ? requestAnimationFrame(step) : done();
      })(start);
    });
  }
  async function fly() {
    if (flying) return;
    flying = true;
    look(-10, -3); await wait(500);
    wings.setAttribute('display', 'inline'); folded.setAttribute('display', 'none'); feet.setAttribute('display', 'none'); look(0, 0);
    await glide([HOME, [270, 200], [60, 210], [-210, 110]], 3000, [1, .55]);
    await wait(1600);
    await glide([[-210, 330], [20, 520], [240, 260], [HOME[0], HOME[1] - 26]], 3400, [.55, 1]);
    await glide([[HOME[0], HOME[1] - 26], [HOME[0], HOME[1] - 18], [HOME[0], HOME[1] - 6], HOME], 420, [1, 1]);
    wings.setAttribute('display', 'none'); folded.setAttribute('display', 'inline'); feet.setAttribute('display', 'inline');
    owl.setAttribute('transform', `translate(${HOME[0]} ${HOME[1]}) scale(${K})`);
    await blink(2);
    flying = false;
  }
  (async function life() {
    for (let i = 1; ; i++) {
      await wait(2200 + Math.random() * 2500);
      if (flying || !night || document.hidden || calm.matches) continue;
      if (i % 9 === 0) await fly();
      else if (i % 4 === 0) await lookAround();
      else if (i % 7 === 0) await blink(1, 1500); // a short nap
      else await blink(Math.random() > .7 ? 2 : 1);
    }
  })();

/* ---- day: an explorer's map (all shapes are original) ---- */
const drawMap = (() => {
  const c = document.getElementById('sky'), x = c.getContext('2d'), TAU = Math.PI * 2;
  let W, H, paper, k = 1;
  const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const line = (g, pts, close) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); if (close) g.closePath(); };
  const blob = (g, cx, cy, rx, ry, wob, phase) => { g.beginPath(); for (let a = 0; a <= TAU + .05; a += .07) { const k = 1 + wob * Math.sin(a * 3 + phase) + wob * .6 * Math.sin(a * 7 - phase); g.lineTo(cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k); } g.closePath(); };
  const label = (g, text, px, py, size = 15, angle = 0, alpha = .6) => { g.save(); g.translate(px, py); g.rotate(angle); g.fillStyle = `rgba(96,70,34,${alpha})`; g.font = `italic ${size}px Cambria, Georgia, serif`; g.textAlign = 'center'; g.fillText(text, 0, 0); g.restore(); };
  const lake = () => [W * .74, H * .58, Math.min(W * .14, 200), Math.min(H * .1, 100)];
  /* a smooth line through the given points (fractions of the map) */
  const spline = points => s => {
    const n = points.length - 1, i = Math.min(n - 1, Math.floor(s * n)), u = s * n - i;
    const [a, b, c, d] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(n, i + 2)]];
    return [W, H].map((size, k) => size * .5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u));
  };
  const river = spline([[.70, .67], [.64, .76], [.66, .88], [.58, 1.04]]);
  const route = spline([[.03, .93], [.24, .90], [.27, .66], [.27, .43], [.46, .37], [.55, .48], [.52, .66], [.55, .80]]);
  function still() {
    const p = document.createElement('canvas'); p.width = c.width; p.height = c.height;
    const g = p.getContext('2d'), r = rnd(7);
    g.scale(k, k);
    g.fillStyle = '#f3ead8'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < W * H / 700; i++) { g.fillStyle = `rgba(120,92,50,${.03 + r() * .07})`; g.fillRect(r() * W, r() * H, 1.3, 1.3); }
    for (let i = 0; i < 9; i++) { const px = r() * W, py = r() * H, rad = 60 + r() * 160, gr = g.createRadialGradient(px, py, 0, px, py, rad); gr.addColorStop(0, 'rgba(160,120,60,.09)'); gr.addColorStop(1, 'rgba(160,120,60,0)'); g.fillStyle = gr; g.fillRect(px - rad, py - rad, rad * 2, rad * 2); }
    g.lineWidth = 1; g.strokeStyle = 'rgba(138,106,52,.10)';
    for (let i = 0, px = 0; px < W; px += 160, i++) { line(g, [[px, 0], [px, H]]); g.stroke(); label(g, String.fromCharCode(65 + i), px + 80, H - 8, 12, 0, .45); }
    for (let i = 0, py = 0; py < H; py += 160, i++) { line(g, [[0, py], [W, py]]); g.stroke(); label(g, String(i + 1), 12, py + 84, 12, 0, .45); }
    /* rhumb lines from the compass */
    g.strokeStyle = 'rgba(31,111,95,.09)';
    for (let i = 0; i < 16; i++) { const a = i * TAU / 16; line(g, [[W - 180, H - 115], [W - 180 + Math.cos(a) * W, H - 115 + Math.sin(a) * W]]); g.stroke(); }
    /* lake, shore lines and river */
    const [lx, ly, rx, ry] = lake();
    g.fillStyle = 'rgba(90,150,160,.22)'; blob(g, lx, ly, rx, ry, .09, 1); g.fill();
    for (let k = 0; k < 4; k++) { g.strokeStyle = `rgba(45,100,110,${.5 - k * .12})`; blob(g, lx, ly, rx + k * 9, ry + k * 7, .09, 1); g.stroke(); }
    g.strokeStyle = 'rgba(70,130,145,.42)'; g.lineCap = 'butt';
    for (let s = 0; s < .98; s += .02) { g.lineWidth = 2 + s * 7; line(g, [river(s), river(Math.min(1, s + .022))]); g.stroke(); }
    g.fillStyle = '#e9dcbb'; blob(g, lx + rx * .52, ly - ry * .3, 22, 12, .18, 4); g.fill(); g.strokeStyle = 'rgba(96,70,34,.55)'; g.lineWidth = 1.2; g.stroke();
    /* mountains with shaded side */
    const peak = (px, py, s) => { g.fillStyle = 'rgba(243,234,216,1)'; line(g, [[px - s, py], [px, py - s * 1.25], [px + s, py]], true); g.fill(); g.fillStyle = 'rgba(138,106,52,.25)'; line(g, [[px, py - s * 1.25], [px + s, py], [px + s * .12, py]], true); g.fill(); g.strokeStyle = 'rgba(96,70,34,.6)'; g.lineWidth = 1.3; line(g, [[px - s, py], [px, py - s * 1.25], [px + s, py]]); g.stroke(); line(g, [[px - s * .3, py - s * .85], [px - s * .08, py - s * .7], [px + s * .06, py - s * .9], [px + s * .28, py - s * .9]]); g.stroke(); };
    [[.70, .30, 26], [.75, .33, 42], [.81, .29, 30], [.86, .34, 48], [.92, .30, 28], [.79, .37, 20]].forEach(([a, b, s]) => peak(a * W, b * H, s));
    /* forests: firs in tiers and round trees, each with a lit and a shaded side */
    const shadow = (px, py, w) => { g.fillStyle = 'rgba(96,70,34,.18)'; g.beginPath(); g.ellipse(px + w * .5, py, w, w * .28, 0, 0, TAU); g.fill(); };
    const fir = (px, py, s) => {
      shadow(px, py, 8 * s); g.fillStyle = '#6b4b2c'; g.fillRect(px - 1.2 * s, py - 4 * s, 2.4 * s, 4 * s);
      [[10, 3, 13], [8, 9, 18], [6, 15, 24]].forEach(([w, base, top]) => {
        const tip = [px, py - top * s], left = [px - w * s, py - base * s], mid = [px, py - (base + 2) * s], right = [px + w * s, py - base * s];
        g.fillStyle = '#8fae7a'; line(g, [tip, left, mid], true); g.fill();
        g.fillStyle = '#567a55'; line(g, [tip, right, mid], true); g.fill();
        g.strokeStyle = 'rgba(40,62,40,.75)'; g.lineWidth = .8; line(g, [tip, left, mid, right], true); g.stroke();
      });
    };
    const oak = (px, py, s) => {
      shadow(px, py, 9 * s); g.strokeStyle = '#6b4b2c'; g.lineWidth = 2 * s; line(g, [[px, py], [px, py - 8 * s]]); g.stroke();
      const gr = g.createRadialGradient(px - 4 * s, py - 18 * s, 1, px, py - 14 * s, 12 * s); gr.addColorStop(0, '#bccf94'); gr.addColorStop(1, '#5d8055');
      g.fillStyle = gr; g.strokeStyle = 'rgba(40,62,40,.75)'; g.lineWidth = .8; blob(g, px, py - 15 * s, 10 * s, 9 * s, .07, px); g.fill(); g.stroke();
    };
    for (const [fx, fy, count] of [[.11, .22, 20], [.40, .80, 18], [.95, .47, 9]]) {
      const trees = Array.from({ length: count }, () => [fx * W + (r() - .5) * (count < 12 ? 90 : 150), fy * H + (r() - .5) * 80, .75 + r() * .45, r()]).sort((a, b) => a[1] - b[1]);
      for (const [px, py, s, kind] of trees) (kind > .72 ? oak : fir)(px, py, s);
    }
    /* village, church and bridge */
    const house = (px, py, s, tower) => {
      const h = s * (tower ? 1.5 : .65), d = s * .55, top = py - h;
      g.fillStyle = 'rgba(96,70,34,.2)'; g.beginPath(); g.ellipse(px + s * .8, py + 1, s, s * .18, 0, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(74,50,26,.85)'; g.lineWidth = .9;
      const shape = (fill, pts) => { g.fillStyle = fill; line(g, pts, true); g.fill(); g.stroke(); };
      shape('#f8edd4', [[px, py], [px, top], [px + s * .5, top - s * (tower ? 1.1 : .5)], [px + s, top], [px + s, py]]);
      shape('#d9c296', [[px + s, py], [px + s, top], [px + s + d, top - d * .4], [px + s + d, py - d * .4]]);
      shape('#b4573a', [[px + s * .5, top - s * (tower ? 1.1 : .5)], [px + s * .5 + d, top - s * (tower ? 1.1 : .5) - d * .4], [px + s + d, top - d * .4], [px + s, top]]);
      g.fillStyle = '#7a5532'; g.fillRect(px + s * .38, py - s * .38, s * .24, s * .38);
      g.fillStyle = '#5b7f8a'; g.fillRect(px + s * .12, py - h * .72, s * .2, s * .2); g.fillRect(px + s * .68, py - h * .72, s * .2, s * .2);
      if (tower) { line(g, [[px + s * .5, top - s * 1.1], [px + s * .5, top - s * 1.6]]); g.stroke(); line(g, [[px + s * .36, top - s * 1.45], [px + s * .64, top - s * 1.45]]); g.stroke(); }
    };
    [[-30, 2, 17], [8, -6, 13, true], [30, 14, 18], [-8, 30, 15]].forEach(([a, b, s, t]) => house(W * .13 + a, H * .73 + b, s, t));
    const bm = river(.5);
    for (const d of [-8, 8]) { g.strokeStyle = '#7a5532'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(bm[0] + d - 3, bm[1] - 20); g.quadraticCurveTo(bm[0] + d + 8, bm[1], bm[0] + d - 3, bm[1] + 20); g.stroke(); }
    g.lineWidth = 1.2; for (let k = -15; k <= 15; k += 6) { const bend = 5 * (1 - (k / 18) ** 2); line(g, [[bm[0] - 11 + bend, bm[1] + k], [bm[0] + 5 + bend, bm[1] + k]]); g.stroke(); }
/* names, scale and stamp */
    label(g, 'Monts des Hiboux', W * .8, H * .42, 17); label(g, 'Lac Tranquille', lx - rx * .2, ly - ry * .5, 16); label(g, 'Forêt des Fiches', W * .11, H * .22 + 66, 15); label(g, 'Val-Savoir', W * .13, H * .73 + 70, 14); label(g, 'Rivière Mémoire', river(.86)[0] - 78, river(.86)[1], 13, -.12);
    const sx = W * .30, sy = H - 34; for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#f3ead8' : 'rgba(96,70,34,.6)'; g.fillRect(sx + i * 26, sy, 26, 5); g.strokeStyle = 'rgba(96,70,34,.6)'; g.lineWidth = 1; g.strokeRect(sx + i * 26, sy, 26, 5); } label(g, '0        5 lieux', sx + 65, sy - 6, 12);
    g.save(); g.translate(W * .74, H * .14); g.rotate(-.2); g.strokeStyle = 'rgba(170,70,40,.3)'; g.lineWidth = 2; for (const rad of [36, 29]) { g.beginPath(); g.arc(0, 0, rad, 0, TAU); g.stroke(); } g.fillStyle = 'rgba(170,70,40,.4)'; g.font = 'bold 11px Cambria, serif'; g.textAlign = 'center'; g.fillText('EXPLORÉ', 0, 4); g.restore();
    return p;
  }

  function draw(t) {
    x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(paper, 0, 0); x.setTransform(k, 0, 0, k, 0, 0);
    /* cloud shadows */
    for (let i = 0; i < 5; i++) { const px = ((i * .23 + t * .004) % 1.3 - .15) * W, py = H * (.1 + i * .19), rad = 120 + i * 18, gr = x.createRadialGradient(px, py, 0, px, py, rad); gr.addColorStop(0, 'rgba(110,90,60,.08)'); gr.addColorStop(1, 'rgba(110,90,60,0)'); x.fillStyle = gr; x.fillRect(px - rad, py - rad, rad * 2, rad * 2); }
    /* contour lines that breathe */
    x.lineWidth = 1;
    for (const [cx, cy, base] of [[.86, .14, 30], [.05, .86, 28], [.3, -.04, 26]]) for (let ring = 1; ring <= 8; ring++) { x.strokeStyle = `rgba(138,106,52,${ring % 3 ? .13 : .24})`; blob(x, cx * W, cy * H, ring * base, ring * base * .8, .05, ring * .4 + t * .12); x.stroke(); }
    /* waves, boat */
    const [lx, ly, rx, ry] = lake();
    x.strokeStyle = 'rgba(45,100,110,.45)';
    for (let i = 0; i < 9; i++) { const px = lx + ((i * 67) % 140 - 70) / 90 * rx + Math.sin(t * .8 + i) * 6, py = ly + ((i * 41) % 100 - 50) / 75 * ry; x.beginPath(); x.moveTo(px - 8, py); x.quadraticCurveTo(px - 4, py - 4, px, py); x.quadraticCurveTo(px + 4, py + 4, px + 8, py); x.stroke(); }
    const bx = lx - rx * .25 + Math.sin(t * .09) * rx * .38, by = ly + ry * .38, side = Math.cos(t * .09) > 0 ? 1 : -1;
    x.save(); x.translate(bx, by); x.scale(side, 1);
    x.strokeStyle = 'rgba(255,255,255,.7)'; x.lineWidth = 1.2; for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo(-18 - i * 9, 9 - i); x.quadraticCurveTo(-14 - i * 9, 6, -10 - i * 9, 9 + i); x.stroke(); }
    x.rotate(Math.sin(t * 1.4) * .05);
    x.fillStyle = '#6d4726'; x.strokeStyle = '#3f2813'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(-24, -3); x.quadraticCurveTo(-18, 11, 0, 11); x.quadraticCurveTo(20, 11, 30, -6); x.quadraticCurveTo(4, 1, -24, -3); x.fill(); x.stroke();
    x.strokeStyle = '#e6c58f'; x.beginPath(); x.moveTo(-20, 2); x.quadraticCurveTo(4, 6, 24, 0); x.stroke();
    x.strokeStyle = '#3f2813'; x.lineWidth = 1.4; line(x, [[0, 0], [0, -48]]); x.stroke(); x.lineWidth = .6; line(x, [[-22, -3], [0, -46], [29, -6]]); x.stroke();
    const sail = (pts, fill) => { x.fillStyle = fill; x.beginPath(); x.moveTo(...pts[0]); x.quadraticCurveTo(...pts[1], ...pts[2]); x.quadraticCurveTo(...pts[3], ...pts[0]); x.fill(); x.lineWidth = .8; x.stroke(); };
    sail([[1, -45], [26, -30], [22, -8], [8, -8]], '#fffaf0'); sail([[-2, -40], [-6, -20], [-19, -7], [-10, -5]], '#efdfbd');
    x.fillStyle = '#b4463a'; x.beginPath(); x.moveTo(0, -48); x.quadraticCurveTo(-8, -52 + Math.sin(t * 5) * 2, -16, -47); x.lineTo(0, -43); x.fill();
    x.restore();
/* route walked */
    x.strokeStyle = 'rgba(170,70,40,.45)'; x.lineWidth = 2; x.setLineDash([9, 9]); x.lineDashOffset = -t * 5;
    line(x, Array.from({ length: 121 }, (_, i) => route(i / 120))); x.stroke(); x.setLineDash([]);
    const [px, py] = route((t * .012) % 1); x.fillStyle = 'rgba(170,70,40,.8)'; x.beginPath(); x.arc(px, py, 5, 0, TAU); x.fill();
    const [ex, ey] = route(1); x.lineWidth = 3; line(x, [[ex - 8, ey - 8], [ex + 8, ey + 8]]); x.stroke(); line(x, [[ex + 8, ey - 8], [ex - 8, ey + 8]]); x.stroke();
    /* windmill: stone tower, cap and lattice sails */
    const mx = W * .11, my = H * .49;
    const poly = (fill, pts) => { x.fillStyle = fill; line(x, pts, true); x.fill(); x.stroke(); };
    x.strokeStyle = 'rgba(74,50,26,.85)'; x.lineWidth = .9;
    x.fillStyle = 'rgba(96,70,34,.2)'; x.beginPath(); x.ellipse(mx + 10, my + 44, 24, 5, 0, 0, TAU); x.fill();
    const stone = x.createLinearGradient(mx - 15, 0, mx + 15, 0); stone.addColorStop(0, '#f8edd4'); stone.addColorStop(1, '#bda477');
    poly(stone, [[mx - 15, my + 44], [mx - 9, my - 2], [mx + 9, my - 2], [mx + 15, my + 44]]);
    x.fillStyle = '#7a5532'; x.beginPath(); x.moveTo(mx - 4, my + 44); x.lineTo(mx - 4, my + 34); x.arc(mx, my + 34, 4, Math.PI, 0); x.lineTo(mx + 4, my + 44); x.fill();
    x.fillStyle = '#5b7f8a'; x.fillRect(mx - 3, my + 14, 6, 7);
    x.fillStyle = '#9c4a32'; x.beginPath(); x.moveTo(mx - 12, my - 1); x.quadraticCurveTo(mx, my - 24, mx + 12, my - 1); x.closePath(); x.fill(); x.stroke();
    x.save(); x.translate(mx, my - 5); x.rotate(t * .5);
    for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); poly('rgba(252,244,226,.95)', [[3, -10], [13, -12], [13, -40], [3, -40]]); line(x, [[0, 0], [2, -42]]); x.stroke(); for (let k = -16; k > -40; k -= 6) { line(x, [[3, k], [13, k - .5]]); x.stroke(); } line(x, [[8, -11], [8, -40]]); x.stroke(); }
    x.fillStyle = '#4a321a'; x.beginPath(); x.arc(0, 0, 3, 0, TAU); x.fill(); x.restore();
    /* camp: tent, logs, flame and smoke */
    const tx = W * .39, ty = H * .57;
    x.fillStyle = 'rgba(96,70,34,.2)'; x.beginPath(); x.ellipse(tx + 8, ty + 1, 34, 5, 0, 0, TAU); x.fill();
    poly('#3f8270', [[tx - 24, ty], [tx - 2, ty - 32], [tx + 6, ty]]); poly('#2a5d51', [[tx + 6, ty], [tx - 2, ty - 32], [tx + 20, ty - 5]]); poly('#173630', [[tx - 11, ty], [tx - 3, ty - 20], [tx + 1, ty]]);
    x.strokeStyle = '#5a3a1c'; x.lineWidth = 3; line(x, [[tx + 27, ty + 2], [tx + 41, ty - 3]]); x.stroke(); line(x, [[tx + 27, ty - 3], [tx + 41, ty + 2]]); x.stroke();
    for (const [w, h, color] of [[7, 17, '#d9531e'], [5, 12, '#f29a2e'], [2.6, 7, '#ffe08a']]) { const sway = Math.sin(t * 8 + h) * 2; x.fillStyle = color; x.beginPath(); x.moveTo(tx + 34 - w, ty - 2); x.quadraticCurveTo(tx + 34 - w, ty - h * .6, tx + 34 + sway, ty - h - 2); x.quadraticCurveTo(tx + 34 + w, ty - h * .6, tx + 34 + w, ty - 2); x.fill(); }
    for (let i = 0; i < 6; i++) { const k = (t * .2 + i / 6) % 1; x.fillStyle = `rgba(120,110,100,${.24 * (1 - k)})`; x.beginPath(); x.arc(tx + 34 + Math.sin(k * 6 + i) * 8 * k, ty - 20 - k * 65, 2 + k * 8, 0, TAU); x.fill(); }
    /* balloon: gores, shading, burner, ropes and a wicker basket */
    const gx = W * (.45 + Math.sin(t * .05) * .11), gy = H * .2 + Math.sin(t * .4) * 9;
    x.save(); x.translate(gx, gy); x.rotate(Math.sin(t * .6) * .025);
    const envelope = () => { x.beginPath(); x.moveTo(0, -56); x.bezierCurveTo(30, -56, 46, -34, 46, -12); x.bezierCurveTo(46, 14, 20, 30, 11, 46); x.lineTo(-11, 46); x.bezierCurveTo(-20, 30, -46, 14, -46, -12); x.bezierCurveTo(-46, -34, -30, -56, 0, -56); x.closePath(); };
    x.save(); envelope(); x.clip();
    const cloth = ['#b23a34', '#f1d9a0', '#1f5f73', '#f1d9a0'];
    x.fillStyle = cloth[0]; x.fillRect(-50, -60, 100, 110);
    /* each gore is a narrower copy of the outline, like a meridian on a sphere */
    [1, .88, .66, .4, .13].forEach((k, i) => { x.save(); x.scale(k, 1); envelope(); x.restore(); x.fillStyle = cloth[i % 4]; x.fill(); x.strokeStyle = 'rgba(60,30,10,.35)'; x.lineWidth = .7; x.stroke(); });
    x.fillStyle = '#c8962f'; x.beginPath(); x.moveTo(-50, -2); x.quadraticCurveTo(0, 12, 50, -2); x.lineTo(50, 6); x.quadraticCurveTo(0, 20, -50, 6); x.fill();
    x.fillStyle = '#8f2f2a'; for (let i = -3; i <= 3; i++) { x.beginPath(); x.arc(i * 12, 9 - i * i * .8, 2.2, 0, TAU); x.fill(); }
    const shade = x.createRadialGradient(-17, -30, 4, 0, -10, 64); shade.addColorStop(0, 'rgba(255,255,255,.55)'); shade.addColorStop(.35, 'rgba(255,255,255,0)'); shade.addColorStop(.7, 'rgba(40,20,10,.12)'); shade.addColorStop(1, 'rgba(40,20,10,.55)');
    x.fillStyle = shade; x.fillRect(-50, -60, 100, 110);
    x.restore();
    x.strokeStyle = 'rgba(60,35,15,.6)'; x.lineWidth = 1; envelope(); x.stroke();
    x.fillStyle = '#8f2f2a'; line(x, [[-11, 46], [11, 46], [8, 52], [-8, 52]], true); x.fill(); x.stroke();
    const fire = 4 + Math.max(0, Math.sin(t * 1.7)) * 6 + Math.sin(t * 23);
    x.fillStyle = 'rgba(255,170,50,.9)'; x.beginPath(); x.moveTo(-3, 63); x.quadraticCurveTo(-3, 63 - fire, 0, 61 - fire); x.quadraticCurveTo(3, 63 - fire, 3, 63); x.fill();
    x.fillStyle = '#4a4038'; x.fillRect(-5, 63, 10, 3);
    x.strokeStyle = 'rgba(70,45,20,.85)'; x.lineWidth = .8; for (const [a, b] of [[-8, -10], [-3, -5], [3, 5], [8, 10]]) { line(x, [[a, 52], [b, 71]]); x.stroke(); }
    const wicker = x.createLinearGradient(-12, 0, 12, 0); wicker.addColorStop(0, '#c08d50'); wicker.addColorStop(1, '#6e451f');
    x.fillStyle = wicker; line(x, [[-11, 71], [11, 71], [9, 86], [-9, 86]], true); x.fill(); x.stroke();
    x.strokeStyle = 'rgba(60,35,12,.55)'; for (let k = 74; k < 86; k += 3) { line(x, [[-10, k], [10, k]]); x.stroke(); } for (let k = -7; k <= 7; k += 3.5) { line(x, [[k, 72], [k * .85, 85]]); x.stroke(); }
    x.fillStyle = '#5a3a1c'; x.fillRect(-12, 69.5, 24, 2.8);
    x.restore();
/* birds */
    x.strokeStyle = 'rgba(80,66,42,.55)'; x.lineWidth = 1.4;
    for (let i = 0; i < 6; i++) { const ax = ((t * .018 + i * .025) % 1.4 - .2) * W, ay = H * (.2 + .02 * (i % 3)) + i * 9 + Math.sin(t * .5 + i) * 8, w = 3 + Math.sin(t * 4 + i) * 2.5; x.beginPath(); x.moveTo(ax - 8, ay - w); x.quadraticCurveTo(ax - 3, ay - 2, ax, ay); x.quadraticCurveTo(ax + 3, ay - 2, ax + 8, ay - w); x.stroke(); }
    /* compass */
    x.save(); x.translate(W - 180, H - 115); label(x, 'N', 0, -78, 17, 0, .8); label(x, 'S', 0, 90, 14); label(x, 'E', 84, 5, 14); label(x, 'O', -84, 5, 14);
    x.strokeStyle = 'rgba(31,111,95,.55)'; x.lineWidth = 1.2;
    for (const rad of [70, 62]) { x.beginPath(); x.arc(0, 0, rad, 0, TAU); x.stroke(); }
    for (let i = 0; i < 48; i++) { const a = i * TAU / 48; line(x, [[Math.cos(a) * 62, Math.sin(a) * 62], [Math.cos(a) * 66, Math.sin(a) * 66]]); x.stroke(); }
    x.rotate(Math.PI / 4); for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); line(x, [[0, -36], [6, -6], [0, 0], [-6, -6]], true); x.stroke(); } x.rotate(-Math.PI / 4);
    x.rotate(Math.sin(t * .5) * .16); for (let i = 0; i < 4; i++) { x.rotate(Math.PI / 2); x.fillStyle = i === 3 ? 'rgba(170,70,40,.75)' : 'rgba(31,111,95,.35)'; line(x, [[0, -58], [9, -9], [0, 0], [-9, -9]], true); x.fill(); x.stroke(); }
    x.restore();
  }

  const size = () => { if (!innerWidth || !innerHeight) return; const dpr = Math.min(3, devicePixelRatio || 1); c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr); k = dpr * Math.max(.5, Math.min(1, innerWidth / 1100, innerHeight / 800)); W = c.width / k; H = c.height / k; paper = still(); draw(performance.now() / 1000); };
  addEventListener('resize', size);
  let last = 0;
  (function loop(ms) { requestAnimationFrame(loop); if (ms - last < 33 || calm.matches || night || !paper || document.hidden) return; last = ms; draw(ms / 1000); })(0);
  return size;
})();

  /* ---------- choosing ---------- */
  const isNight = () => choice === 'night' || (choice === 'auto' && (new Date().getHours() >= 19 || new Date().getHours() < 7));
  const NAMES = { auto: 'Automatic', day: 'Day', night: 'Night' };
  function apply() {
    night = isNight();
    document.body.classList.toggle('night', night);
    document.body.classList.toggle('day', !night);
    document.querySelector('meta[name=theme-color]').content = night ? '#0c1130' : '#f3ead8';
    if (!night) drawMap();
  }
  window.setTheme = value => { choice = value; localStorage.setItem('fichette-theme', value); apply(); };
  /* card transparency, reading transparency and animation: all set from Settings */
  const SLIDERS = [
    ['alpha', 'Card transparency', '--alpha', 'fichette-alpha', 10, 85],
    ['read-alpha', 'Reading transparency', '--read-alpha', 'fichette-read-alpha', 0, 50],
  ];
  const current = ([, , , key, standard]) => +(localStorage.getItem(key) ?? standard);
  const paintAlpha = (property, value) => document.documentElement.style.setProperty(property, `${100 - value}%`);
  for (const s of SLIDERS) paintAlpha(s[2], current(s));
  const slider = s => {
    const [id, label, property, key, , max] = s;
    const out = h('output', {}, `${current(s)}%`);
    const input = h('input', { id, type: 'range', min: 0, max, step: 5, value: current(s) });
    input.addEventListener('input', () => { paintAlpha(property, +input.value); out.textContent = `${input.value}%`; localStorage.setItem(key, input.value); });
    return h('div', { className: 'slider' }, h('label', { htmlFor: id }, `${label}: `, out), input);
  };
  const showMotion = () => document.body.classList.toggle('still', calm.matches);
  showMotion();
  window.appearancePanel = () => h('section', { className: 'panel' }, h('h2', {}, 'Day and night'),
    h('div', { className: 'row three' }, Object.entries(NAMES).map(([value, label]) =>
      h('button', { className: choice === value ? 'btn' : 'btn ghost', onclick: () => { setTheme(value); render(); } }, label))),
    h('p', { className: 'muted' }, 'Automatic follows the clock: night from 7 pm to 7 am.'),
    SLIDERS.map(slider),
    h('button', { className: 'btn ghost wide', 'aria-pressed': String(!calm.matches), onclick: () => { localStorage.setItem('fichette-motion', calm.matches ? 'on' : 'off'); showMotion(); render(); } }, `Animation: ${calm.matches ? 'off' : 'on'}`));

  setInterval(() => { if (choice === 'auto' && isNight() !== night) apply(); }, 60000);
  apply();
})();
