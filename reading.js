/* Loaded after app.js: justified reading (with the right hyphenation) and an interactive mind map. */
'use strict';
(() => {
  const langOf = d => {
    const text = ` ${d.summary} ${(d.takeaways || []).join(' ')} ${d.title} `.toLowerCase();
    const count = re => (text.match(re) || []).length;
    return count(/[ '’](le|la|les|des|une|est|pour|dans|du)(?=[ '’])/g) > count(/ (the|and|of|is|to|with|for)(?= )/g) ? 'fr' : 'en';
  };
  for (const name of ['summaryTab', 'fichesTab']) {
    const base = window[name];
    window[name] = (d, source) => {
      const out = base(d, source);
      for (const el of [out].flat()) if (el && el.setAttribute) el.lang = langOf(d);
      return out;
    };
  }

  /* ---------- the mind map ---------- */
  const X = [0, 158, 344, 556], WIDTH = [128, 156, 182, 200], GAP = 10;
  const words = s => new Set(String(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/\p{L}{4,}/gu) || []);
  function cardFor(d, label) {
    const wanted = words(label);
    let best = -1, score = 0;
    d.fiches.forEach((f, i) => {
      const title = words(f.title), body = words(`${f.essence} ${f.key_points.join(' ')}`);
      let s = 0;
      for (const w of wanted) s += title.has(w) ? 3 : body.has(w) ? 1 : 0;
      if (s > score) { score = s; best = i; }
    });
    return best;
  }

  window.mapTab = d => {
    let id = 0;
    const node = (label, level, color, kids, parent) => {
      const n = { id: ++id, label, level, color, parent, open: level === 0, shown: false };
      n.kids = kids.map((k, i) => {
        const c = level === 0 ? COLORS[i % COLORS.length] : color;
        return typeof k === 'string' ? node(k, level + 1, c, [], n) : node(k.label, level + 1, c, k.children, n);
      });
      return n;
    };
    const root = node(d.mindmap.center, 0, '#3d3566', d.mindmap.branches, null);
    let selected = null, testing = false, view = { x: 0, y: 0, z: 1 };

    const links = svg('svg', { class: 'mm-links' });
    const world = h('div', { className: 'mm-world' }, links);
    const stage = h('div', { className: 'mm-stage', role: 'tree', 'aria-label': 'Mind map' }, world);
    const info = h('div', { className: 'mm-info' });
    const each = (n, fn) => { fn(n); n.kids.forEach(k => each(k, fn)); };
    each(root, n => {
      n.el = h('button', { type: 'button', className: `mm-node l${n.level}`, style: `--c:${n.color};width:${WIDTH[n.level]}px`, onclick: () => tap(n) });
      n.el.hidden = true;
      world.append(n.el);
    });

    const hidden = n => testing && n.level >= 2 && !n.shown;
    const paint = n => {
      n.el.classList.toggle('ask', hidden(n));
      n.el.classList.toggle('on', n === selected);
      n.el.setAttribute('aria-expanded', n.kids.length ? String(n.open) : 'false');
      n.el.replaceChildren(h('span', {}, hidden(n) ? '?' : n.label));
      if (n.kids.length && !hidden(n)) n.el.append(h('i', {}, n.open ? '−' : `${n.kids.length}`));
    };

    let visible = [];
    function layout() {
      visible = [];
      each(root, n => { n.el.hidden = !(!n.parent || (n.parent.open && visible.includes(n.parent))); if (!n.el.hidden) { visible.push(n); paint(n); } });
      let y = 0;
      const place = n => {
        const height = n.el.offsetHeight, kids = n.open ? n.kids : [];
        const top = y;
        if (!kids.length) { n.y = y; y += height + GAP; return; }
        kids.forEach(place);
        n.y = (kids[0].y + kids.at(-1).y + kids.at(-1).el.offsetHeight) / 2 - height / 2;
        if (n.y < top) n.y = top;
        y = Math.max(y, n.y + height + GAP);
      };
      place(root);
      links.replaceChildren();
      for (const n of visible) {
        n.el.style.transform = `translate(${X[n.level]}px, ${n.y}px)`;
        if (!n.parent) continue;
        const x1 = X[n.parent.level] + WIDTH[n.parent.level], y1 = n.parent.y + n.parent.el.offsetHeight / 2;
        const x2 = X[n.level], y2 = n.y + n.el.offsetHeight / 2, mid = (x1 + x2) / 2;
        links.append(svg('path', { d: `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`, stroke: n.color, 'stroke-width': n.level === 1 ? 3.5 : 2 }));
      }
    }

    const move = () => { world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.z})`; };
    /* show these nodes as large as they fit; if they are too wide, keep the newest column in sight */
    function frame(nodes, min = .7) {
      const x0 = Math.min(...nodes.map(n => X[n.level])), x1 = Math.max(...nodes.map(n => X[n.level] + WIDTH[n.level]));
      const y0 = Math.min(...nodes.map(n => n.y)), y1 = Math.max(...nodes.map(n => n.y + n.el.offsetHeight));
      const w = stage.clientWidth - 20, ht = stage.clientHeight - 20;
      const z = Math.max(min, Math.min(1.1, w / (x1 - x0), ht / (y1 - y0)));
      view = { z, x: (x1 - x0) * z > w ? 10 + w - x1 * z : 10 + (w - (x1 - x0) * z) / 2 - x0 * z, y: 10 + (ht - (y1 - y0) * z) / 2 - y0 * z };
      move();
    }
    const fit = () => frame(visible, .3);

    function describe(n) {
      const path = [];
      for (let p = n; p; p = p.parent) path.unshift(p);
      const card = n.level ? cardFor(d, path.slice(1, 3).map(p => p.label).join(' ')) : -1;
      const parts = [
        h('p', { className: 'mm-path' }, path.map(p => hidden(p) ? '?' : p.label).join(' › ')),
        n.kids.length && !hidden(n) ? h('ul', {}, n.kids.map(k => h('li', {}, hidden(k) ? '?' : k.label))) : null,
        card >= 0 && !hidden(n) ? h('button', { type: 'button', className: 'btn ghost', onclick: () => {
          go('doc', { id: d.id, tab: 'fiches' });
          setTimeout(() => {
            window.showCard?.(card);
            const found = document.getElementById(`fiche-${card}`);
            for (let p = found?.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
            found?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 300);
        } }, `Read the card: ${d.fiches[card].title}`) : null];
      info.replaceChildren(...parts.filter(Boolean));
    }

    function tap(n) {
      if (dragged) return;
      selected = n;
      if (hidden(n)) n.shown = true;
      else if (n.parent && n.kids.length) {
        n.open = !n.open;
        if (n.open) for (const s of n.parent.kids) if (s !== n) each(s, k => { k.open = false; });
      }
      layout(); describe(n);
      frame(n.open && n.kids.length ? [n, ...n.kids] : [n.parent || n, ...(n.parent || n).kids]);
    }

    const all = open => { each(root, n => { n.open = open || n === root; }); selected = null; layout(); describe(root);
      // open all: stay readable, start from the centre of the map and let the finger move it
      if (open) { view = { z: .75, x: 10, y: 10 + (stage.clientHeight - 20) / 2 - (root.y + root.el.offsetHeight / 2) * .75 }; move(); } else fit(); };
    const test = h('button', { type: 'button', className: 'btn ghost', 'aria-pressed': 'false', onclick: () => {
      testing = !testing;
      test.className = testing ? 'btn' : 'btn ghost';
      test.setAttribute('aria-pressed', String(testing));
      each(root, n => { n.shown = false; });
      layout(); describe(selected && !selected.el.hidden ? selected : root);
    } }, 'Test me');

    /* drag to move, pinch or wheel to zoom */
    const pointers = new Map();
    let dragged = false;
    const zoomAt = (px, py, factor) => {
      const z = Math.max(.3, Math.min(2.2, view.z * factor)), k = z / view.z;
      view = { z, x: px - (px - view.x) * k, y: py - (py - view.y) * k };
      move();
    };
    const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    stage.addEventListener('pointerdown', e => { pointers.set(e.pointerId, local(e)); if (pointers.size === 1) dragged = false; stage.classList.add('dragging'); });
    stage.addEventListener('pointermove', e => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const now = local(e), other = [...pointers].find(([key]) => key !== e.pointerId)?.[1];
      if (!dragged && Math.hypot(now[0] - last[0], now[1] - last[1]) < 6 && !other) return;
      dragged = true;
      if (other) {
        zoomAt((now[0] + other[0]) / 2, (now[1] + other[1]) / 2, Math.hypot(now[0] - other[0], now[1] - other[1]) / Math.max(1, Math.hypot(last[0] - other[0], last[1] - other[1])));
      } else { view.x += now[0] - last[0]; view.y += now[1] - last[1]; move(); }
      pointers.set(e.pointerId, now);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) stage.addEventListener(type, e => { pointers.delete(e.pointerId); if (!pointers.size) stage.classList.remove('dragging'); });
    stage.addEventListener('wheel', e => { e.preventDefault(); zoomAt(...local(e), e.deltaY < 0 ? 1.12 : .89); }, { passive: false });

    requestAnimationFrame(() => { layout(); describe(root); frame(visible, .6); });
    const tool = (label, run) => h('button', { type: 'button', className: 'btn ghost', onclick: run }, label);
    return h('div', { className: 'mm', lang: langOf(d) },
      h('div', { className: 'mm-tools' }, tool('Open all', () => all(true)), tool('Close all', () => all(false)), tool('Fit', fit), test),
      stage, info);
  };
})();
