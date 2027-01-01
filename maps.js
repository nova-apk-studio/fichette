/* The Mind maps tab, for documents that carry d.maps: one interactive map per chapter.
   Each map is { name, dates, icon, outline }, the outline being indented by two spaces per level.
   Loaded after frise.js. */
'use strict';
(() => {
  const COLOURS = ['#6c4ee6', '#2f7f8f', '#d4612a', '#b83b5e', '#3d8b5f', '#3d6fd1', '#c58a00', '#8b5a9f'];
  const wide = () => innerWidth >= 900;
  const chosen = new Map(), testing = new Set(), folded = new Set(); // while the app is open
  let current = null; // the map on screen, for the arrow keys

  function parse(outline) {
    const root = { kids: [] }, path = [root];
    for (const line of String(outline).split('\n')) {
      if (!line.trim()) continue;
      const depth = Math.floor(line.match(/^ */)[0].length / 2), node = { text: line.trim(), kids: [] };
      (path[depth] || root).kids.push(node);
      path[depth + 1] = node; path.length = depth + 2;
    }
    return root.kids;
  }
  const size = node => 1 + node.kids.reduce((n, k) => n + size(k), 0);

  window.mapsTab = d => {
    const maps = d.maps;
    const rail = h('nav', { className: 'hm-rail', 'aria-label': 'Chapters' });
    const stage = h('div', { className: 'hm-stage' });
    const root = h('div', { className: 'hm', lang: 'fr' }, rail, stage);
    const at = () => Math.min(chosen.get(d.id) ?? Number(localStorage.getItem(`fichette-map-${d.id}`) || 0), maps.length - 1);
    const show = i => {
      chosen.set(d.id, (i + maps.length) % maps.length);
      localStorage.setItem(`fichette-map-${d.id}`, at());
      draw();
      if (stage.getBoundingClientRect().top < 0) root.scrollIntoView();
    };

    function draw() {
      const i = at(), map = maps[i], test = testing.has(d.id);
      rail.replaceChildren(...maps.map((m, n) => h('button', { type: 'button', className: n === i ? 'on' : '', onclick: () => show(n) }, h('span', {}, m.icon), m.name)));
      const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      lines.setAttribute('class', 'hm-lines');
      lines.setAttribute('aria-hidden', 'true');
      const centre = h('div', { className: 'hm-centre' }, h('span', {}, map.icon), h('b', {}, map.name), h('small', {}, map.dates));
      const heads = [];

      /* A node with children folds on a tap; in "Test me" the last words of each path are hidden until tapped. */
      const node = (n, key, head) => {
        const has = n.kids.length > 0, closed = folded.has(key);
        const label = h('button', { type: 'button', className: [head ? 'hm-head' : 'hm-node', has ? 'parent' : 'leaf', closed ? 'closed' : '', test && !has ? 'hidden' : ''].filter(Boolean).join(' '),
          onclick: () => {
            if (!has) return label.classList.remove('hidden');
            closed ? folded.delete(key) : folded.add(key);
            draw();
          } }, n.text, has && closed && h('em', {}, `+${size(n) - 1}`));
        return [label, has && !closed && h('ul', {}, n.kids.map((k, j) => h('li', {}, node(k, `${key}.${j}`))))];
      };
      const branches = parse(map.outline).map((n, b) => {
        const parts = node(n, `${d.id}.${i}.${b}`, true);
        heads.push(parts[0]);
        return { weight: size(n) + 1, el: h('div', { className: 'hm-branch', style: `--c:${COLOURS[b % COLOURS.length]}` }, parts) };
      });
      /* On a wide screen the branches sit on both sides of the title, read left column then right. */
      const total = branches.reduce((n, b) => n + b.weight, 0);
      let sum = 0;
      const left = [], right = [];
      for (const b of branches) { (sum + b.weight / 2 <= total / 2 ? left : right).push(b.el); sum += b.weight; }
      const canvas = h('div', { className: wide() ? 'hm-canvas sides' : 'hm-canvas' }, lines,
        wide() ? [h('div', { className: 'hm-side left' }, left), centre, h('div', { className: 'hm-side' }, right)] : [centre, branches.map(b => b.el)]);

      const keys = branches.map((_, b) => `${d.id}.${i}.${b}`);
      const tool = (label, on, onclick) => h('button', { type: 'button', className: on ? 'chip on' : 'chip', onclick }, label);
      stage.replaceChildren(
        h('div', { className: 'hm-bar' },
          h('button', { type: 'button', className: 'hm-arrow', 'aria-label': 'Previous chapter', onclick: () => show(i - 1) }, '‹'),
          h('small', {}, `Chapter ${i + 1} of ${maps.length}`),
          h('button', { type: 'button', className: 'hm-arrow', 'aria-label': 'Next chapter', onclick: () => show(i + 1) }, '›'),
          tool(keys.some(k => folded.has(k)) ? 'Open all' : 'Close all', false, () => {
            if (keys.some(k => folded.has(k))) [...folded].filter(k => k.startsWith(`${d.id}.${i}.`)).forEach(k => folded.delete(k));
            else keys.forEach(k => folded.add(k));
            draw();
          }),
          tool('Test me', test, () => { test ? testing.delete(d.id) : testing.add(d.id); draw(); })),
        canvas);

      const link = () => {
        if (!canvas.isConnected || !wide()) return lines.replaceChildren();
        const base = canvas.getBoundingClientRect(), c = centre.getBoundingClientRect();
        lines.replaceChildren(...heads.map(head => {
          const r = head.getBoundingClientRect(), onLeft = r.left < c.left;
          const x1 = (onLeft ? c.left : c.right) - base.left, y1 = c.top + c.height / 2 - base.top;
          const x2 = (onLeft ? r.right : r.left) - base.left, y2 = r.top + r.height / 2 - base.top, mid = (x1 + x2) / 2;
          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', `M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`);
          path.style.stroke = head.parentElement.style.getPropertyValue('--c');
          return path;
        }));
      };
      new ResizeObserver(link).observe(canvas);
      const chip = rail.children[i];
      requestAnimationFrame(() => { rail.scrollLeft = chip.offsetLeft - (rail.clientWidth - chip.offsetWidth) / 2; });
    }

    /* A sideways swipe anywhere on the map changes chapter (not from the screen edges: that is "back"). */
    let from = null;
    stage.addEventListener('touchstart', e => { const t = e.touches[0]; from = t.clientX > 30 && t.clientX < innerWidth - 30 ? [t.clientX, t.clientY] : null; }, { passive: true });
    stage.addEventListener('touchend', e => {
      if (!from) return;
      const t = e.changedTouches[0], dx = t.clientX - from[0], dy = t.clientY - from[1];
      if (Math.abs(dx) > 70 && Math.abs(dy) < 50) show(at() + (dx < 0 ? 1 : -1));
    }, { passive: true });

    current = { root, step: n => show(at() + n), draw, wasWide: wide() };
    draw();
    return root;
  };

  addEventListener('keydown', e => {
    if (!current?.root.isConnected || e.target.closest?.('input, textarea, select')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') current.step(e.key === 'ArrowRight' ? 1 : -1);
  });
  addEventListener('resize', () => {
    if (current?.root.isConnected && current.wasWide !== wide()) { current.wasWide = wide(); current.draw(); }
  });
})();
