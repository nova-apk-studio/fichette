/* The Cards tab: the table of contents as a navigation bar, one card at a time beside it.
   The cards' order and progress are untouched. Loaded after reading.js. */
'use strict';
(() => {
  const open = new Map(), at = new Map(), tried = new Set();
  let menu = null; // open or closed once you choose; by default open on wide screens only
  const wordsOf = s => new Set(plain(s).split(' ').filter(w => w.length > 3));

  /* The outline as editable text: a sub-title is indented. */
  const asText = outline => outline.map(c => [c.title, ...c.children.map(s => `  ${s}`)].join('\n')).join('\n');
  const fromMap = d => (d.mindmap?.branches || []).map(b => ({ title: b.label, children: (b.children || []).map(c => c.label || c) }));

  /* Reads the table of contents in the original, on this device or on the NAS. Tried once per visit. */
  async function readFromOriginal(d, source) {
    if (tried.has(d.id)) return;
    tried.add(d.id);
    try {
      let blob = source?.pdf || source?.file;
      if (!blob && onNas) {
        const r = await fetch(`sync/orig?id=${encodeURIComponent(d.id)}`, { cache: 'no-store' });
        if (r.ok) blob = await r.blob();
      }
      if (!blob) return;
      // slides kept as PDF keep their .pptx name: go by what the file really is
      const isPdf = await blob.slice(0, 5).text() === '%PDF-';
      const outline = parseOutline(await readOutline(new File([blob], isPdf ? 'original.pdf' : d.fileName.split('/').pop())));
      if (outline.length < 2) return;
      d.outline = outline;
      await saveDoc(d);
      if (route.page === 'doc' && route.id === d.id && route.tab === 'fiches') render();
    } catch (e) { console.warn(e); }
  }

  /* The page where each heading starts, as far as the headings can be found. */
  function startsOf(pageTexts, entries) {
    const pages = (pageTexts || []).map(plain), names = entries.map(e => plain(e.title));
    const listing = pages.map(p => names.filter(n => n && p.includes(n)).length >= Math.max(3, names.length * 0.4));
    let from = listing.slice(0, 12).lastIndexOf(true) + 1;
    const starts = [];
    entries.forEach((e, i) => {
      for (let p = from; p < pages.length; p++) {
        if (listing[p] || !names[i] || !` ${pages[p].slice(0, 250)} `.includes(` ${names[i]} `)) continue;
        starts.push({ page: p + 1, id: e.id }); from = p;
        break;
      }
    });
    return starts.length >= Math.max(2, entries.length * 0.3) ? starts : [];
  }

  /* For each card, the number of its heading ('' when nothing tells). */
  function place(d, source, entries, real) {
    const known = new Set(entries.map(e => e.id)), starts = startsOf(source?.pageTexts, entries);
    let last = '';
    return d.fiches.map(f => {
      const moved = f.placed && entries.find(e => e.title === f.placed);
      let id = moved ? moved.id : !d.outlineAt && known.has(f.section) ? f.section : '';
      const page = f.pages?.[0] || (source ? pagesFor(f, source).pages?.[0] : 0);
      if (!id && page) id = starts.filter(s => s.page <= page).at(-1)?.id || '';
      if (!id) {
        const title = wordsOf(f.title), body = wordsOf(`${f.essence} ${f.key_points.join(' ')}`);
        let best = 0;
        for (const e of entries) {
          const wanted = [...wordsOf(e.title)];
          if (!wanted.length) continue;
          // a sub-title wins over its title at equal score: it says more
          const score = wanted.reduce((n, w) => n + (title.has(w) ? 3 : body.has(w) ? 1 : 0), 0) / wanted.length + (e.id.includes('.') ? 0.01 : 0);
          if (score > best && score >= 0.6) { best = score; id = e.id; }
        }
      }
      // cards follow the document, so an unmarked one belongs with the card before it
      if (!id && real) id = last;
      if (!moved) last = id;
      return id;
    });
  }

  function editor(d, outline) {
    const area = h('textarea', { rows: 10, value: asText(outline), placeholder: 'One title per line, sub-titles indented with two spaces' });
    return h('details', { className: 'toc-edit' }, h('summary', {}, 'Table of contents used to sort the cards'), area,
      h('button', { type: 'button', className: 'btn', onclick: async () => {
        const typed = parseOutline(area.value);
        if (!typed.length) return toast('Write at least one title.');
        d.outline = typed; d.outlineAt = Date.now();
        await saveDoc(d); queueAuto(); render();
      } }, 'Sort the cards'));
  }

  /* On a phone, sliding a finger sideways anywhere on the screen turns to the next or previous chapter.
     Things that already scroll or slide sideways keep their own gesture. */
  let turn = null, from = null, spy = null;
  addEventListener('scroll', () => spy?.(), { passive: true });
  const slidesItself = el => {
    for (; el && el !== document.body; el = el.parentElement) {
      if (el.matches('input, textarea, select, dialog, .tabs, .mm-stage')) return true;
      if (el.scrollWidth > el.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
    }
    return false;
  };
  addEventListener('touchstart', e => {
    from = e.touches.length === 1 && !slidesItself(e.target) ? [e.touches[0].clientX, e.touches[0].clientY] : null;
  }, { passive: true });
  addEventListener('touchend', e => {
    if (!from || !turn) return;
    const dx = e.changedTouches[0].clientX - from[0], dy = e.changedTouches[0].clientY - from[1];
    from = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) turn(dx < 0 ? 1 : -1);
  }, { passive: true });

  /* On a computer the keyboard arrows move too, and a resized window gets the matching layout. */
  const wide = () => innerWidth >= 900;
  let keys = null, resized = null;
  addEventListener('keydown', e => { if (keys && !e.defaultPrevented && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) keys(e); });
  addEventListener('resize', () => resized?.());

  /* Only one card is on screen; the others stay in the page, hidden. */
  let show = () => {};
  window.showCard = i => show(i);

  const base = window.fichesTab;
  window.fichesTab = (d, source) => {
    const out = base(d, source);
    if (d.id === 'demo') return out;
    const [, box] = out, cards = [...box.children];
    box.classList.add('by-toc');
    const real = d.outline?.length > 0;
    if (!real) readFromOriginal(d, source);
    const outline = real ? d.outline : fromMap(d);
    const entries = outline.flatMap((c, i) => [{ id: `${i + 1}`, title: c.title }, ...c.children.map((t, j) => ({ id: `${i + 1}.${j + 1}`, title: t }))]);
    const where = entries.length ? place(d, source, entries, real) : cards.map(() => '');
    const of = id => cards.map((_, i) => i).filter(i => where[i] === id);
    // the bar, chapter by chapter; "order" is the reading order it shows
    const groups = outline.map((c, i) => ({ key: `${i + 1}`, label: `${i + 1}. ${c.title}`, color: COLORS[i % COLORS.length], own: of(`${i + 1}`),
      subs: c.children.map((t, j) => ({ label: t, list: of(`${i + 1}.${j + 1}`) })).filter(s => s.list.length) })).filter(g => g.own.length || g.subs.length);
    if (of('').length) groups.push({ key: 'rest', label: groups.length ? 'Other cards' : 'Cards', color: 'var(--muted)', own: of(''), subs: [] });
    const order = groups.flatMap(g => [...g.own, ...g.subs.flatMap(s => s.list)]);
    const groupOf = i => groups.find(g => g.own.includes(i) || g.subs.some(s => s.list.includes(i)));

    const saved = d.fiches.findIndex(f => f.title === at.get(d.id));
    let current = saved >= 0 ? saved : order[0], quiet = 0;
    const narrow = () => innerWidth < 600;
    const shown = () => menu ?? !narrow();
    const listOf = g => g ? [...g.own, ...g.subs.flatMap(s => s.list)] : [];
    const nav = h('nav', { className: 'toc-bar', 'aria-label': 'Table of contents' });
    const toggle = h('button', { type: 'button', className: 'chip toc-toggle', onclick: () => { menu = !shown(); draw(); } }, '☰ Contents');
    const count = h('span', { className: 'toc-count' });
    box.append(...order.map(i => cards[i])); // on screen, the cards follow the bar
    // on each card: which sub-chapter, out of those of its chapter
    if (entries.length) cards.forEach((card, i) => {
      const [chapter, sub] = where[i].split('.'), number = card.querySelector('header small');
      if (!number) return;
      number.textContent = sub ? `${sub}/${outline[chapter - 1].children.length}` : '';
      number.title = sub ? `Sub-chapter ${sub} of ${outline[chapter - 1].children.length}` : '';
    });    // each card can be put under another title
    if (entries.length) cards.forEach((card, i) => {
      const move = h('select', { className: 'toc-move', 'aria-label': `Move ${d.fiches[i].title}`, onchange: async () => {
        const title = move.value;
        move.closest('dialog')?.remove();
        at.set(d.id, d.fiches[i].title);
        await updateDoc(d.id, x => { x.fiches[i].placed = title; x.editedAt = Date.now(); });
        queueAuto(); render();
      } }, h('option', { value: '' }, 'Move to…'), entries.map(e => h('option', { value: e.title }, `${e.id} ${e.title}`)));
      card.moveTo = move; // offered in the long-press menu
    });
    const step = by => h('button', { type: 'button', className: 'btn ghost', onclick: () => chapterStep(by) }, by < 0 ? '‹ Previous chapter' : 'Next chapter ›');
    const previous = step(-1), next = step(1);
    const layout = h('div', { className: 'toc-layout' }, nav, h('div', { className: 'toc-pane' }, box, h('div', { className: 'toc-steps' }, previous, next)));

    function chapterStep(by) { chapterTo(groups[groups.indexOf(groupOf(current)) + by]); }
    function chapterTo(g) {
      if (!g) return;
      go_(listOf(g)[0], false);
      if (layout.getBoundingClientRect().top < 70) layout.scrollIntoView({ block: 'start' });
    }
    turn = by => { if (layout.isConnected && narrow()) chapterStep(by); };

    function go_(i, scroll = true) {
      if (i === undefined) return;
      current = i; quiet = Date.now() + 900;
      if (groupOf(i)) open.set(`${d.id}:${groupOf(i).key}`, true);
      draw();
      if (scroll) cards[i].scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    /* Marks the card being read in the bar, and keeps it in sight in the short list of a phone. */
    function mark() {
      at.set(d.id, d.fiches[current]?.title);
      cards.forEach((card, i) => card.classList.toggle('now', i === current));
      for (const b of nav.querySelectorAll('.toc-card')) {
        const on = Number(b.dataset.i) === current;
        b.classList.toggle('on', on);
        on ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current');
      }
      // the sub-title of the card being read is chosen, and only its cards are listed
      for (const pick of nav.querySelectorAll('.toc-sub-pick')) {
        const on = pick.dataset.list.split(',').map(Number).includes(current);
        pick.classList.toggle('on', on);
        nav.querySelector(`.toc-set[data-k="${pick.dataset.k}"]`).hidden = !on;
      }
      for (const column of nav.querySelectorAll('.toc-col')) {
        const on = column.querySelector('.on') || column.querySelector('.current');
        if (on) column.scrollTop = on.offsetTop - column.clientHeight / 2 + on.offsetHeight / 2;
      }
      // at the top: which chapter, out of how many
      const chapter = groupOf(current)?.key;
      count.textContent = chapter && chapter !== 'rest' ? `Chapter ${chapter} / ${outline.length}` : '';
    }
    function draw() {
      const here = groupOf(current), nth = groups.indexOf(here), list = listOf(here);
      cards.forEach((card, i) => { card.hidden = !list.includes(i); }); // the whole chapter, one card after another
      const item = (i, extra) => h('button', { type: 'button', className: `toc-card${extra}`, 'data-i': i, title: d.fiches[i].title, onclick: () => go_(i) },
        `${cards[i].classList.contains('seen') ? '✓ ' : ''}${d.fiches[i].title}`);
      const rows = g => [...g.own.map(i => item(i, '')), ...g.subs.flatMap(s => [h('span', { className: 'toc-sub-title' }, s.label), ...s.list.map(i => item(i, ' deep'))])];
      const arrow = (by, label, sign) => h('button', { type: 'button', className: 'toc-arrow', 'aria-label': label, disabled: !groups[nth + by], onclick: () => chapterStep(by) }, sign);
      /* A phone shows one chapter at a time, in two columns: its sub-titles on the left, the cards of
         the chosen one on the right. A chapter without sub-titles spreads its cards over both columns. */
      // a sub-title only opens its cards; you stay where you are until you pick one on the right
      const openSet = k => {
        for (const pick of nav.querySelectorAll('.toc-sub-pick')) pick.classList.toggle('on', Number(pick.dataset.k) === k);
        for (const set of nav.querySelectorAll('.toc-set')) set.hidden = Number(set.dataset.k) !== k;
      };
      const setsOf = g => g ? [g.own.length && { label: 'General', list: g.own }, ...g.subs].filter(Boolean) : [];
      const picks = sets => h('div', { className: 'toc-col toc-subs' }, sets.map((s, k) => h('button', { type: 'button', className: 'toc-sub-pick', 'data-k': k, 'data-list': s.list.join(), onclick: () => openSet(k) },
        h('span', {}, s.label), h('small', {}, String(s.list.length)))));
      const setColumn = sets => h('div', { className: 'toc-col toc-set-col' }, sets.map((s, k) => h('div', { className: 'toc-set', 'data-k': k }, s.list.map(i => item(i, '')))));
      const twoColumns = g => {
        const sets = setsOf(g);
        if (sets.length < 2) return h('div', { className: 'toc-col toc-grid' }, sets[0]?.list.map(i => item(i, '')) ?? []);
        return h('div', { className: 'toc-two' }, picks(sets), setColumn(sets));
      };
      /* A computer keeps every chapter in sight: chapters (the current one opened on its sub-titles),
         then the cards of the chosen sub-title, and the reading column beside them. */
      const chapters = () => h('div', { className: 'toc-col toc-chapters' }, groups.flatMap(g => {
        const list = listOf(g), seen = list.filter(i => cards[i].classList.contains('seen')).length;
        const head = h('button', { type: 'button', className: `toc-head${g === here ? ' current' : ''}`, style: `--c:${g.color}`, 'aria-expanded': String(g === here), onclick: () => chapterTo(g) },
          h('span', {}, g.label), h('small', { title: `${seen} of ${list.length} cards read` }, `${seen}/${list.length}`));
        return g === here && g.subs.length ? [head, picks(setsOf(g))] : [head];
      }));
      const cardColumn = g => g?.subs.length ? setColumn(setsOf(g)) : h('div', { className: 'toc-col toc-set-col' }, h('div', { className: 'toc-set' }, listOf(g).map(i => item(i, ''))));
      nav.classList.toggle('desk', wide());
      layout.classList.toggle('desk', wide());
      if (narrow()) nav.replaceChildren(h('div', { className: 'toc-chapter', style: `--c:${here?.color}` }, arrow(-1, 'Previous chapter', '‹'), h('strong', {}, here?.label), arrow(1, 'Next chapter', '›')),
        twoColumns(here));
      else if (wide()) nav.replaceChildren(chapters(), cardColumn(here));
      else nav.replaceChildren(...groups.flatMap(g => {
        const key = `${d.id}:${g.key}`, unfolded = open.get(key) ?? g === here;
        const head = h('button', { type: 'button', className: 'toc-head', style: `--c:${g.color}`, 'aria-expanded': String(unfolded), onclick: () => { open.set(key, !unfolded); draw(); } }, `${unfolded ? '▾' : '▸'} ${g.label}`);
        return unfolded ? [head, ...rows(g)] : [head];
      }));
      nav.hidden = !narrow() && !shown();
      toggle.hidden = narrow();
      toggle.setAttribute('aria-expanded', String(shown()));
      layout.classList.toggle('closed', !narrow() && !shown());
      previous.disabled = !groups[nth - 1];
      next.disabled = !groups[nth + 1];
      mark();
    }
    show = go_;
    // the up and down arrows: straight to the start of the card before or after, across chapters too
    window.stepCard = by => {
      if (!layout.isConnected) return false;
      const list = listOf(groupOf(current)), top = i => cards[i].getBoundingClientRect().top - 80;
      const columns = getComputedStyle(box).gridTemplateColumns.split(' ').length > 1; // side by side: one card at a time, not one row
      let i = columns ? list[list.indexOf(current) + by] : by > 0 ? list.find(n => top(n) > 6) : list.filter(n => top(n) < -6).at(-1);
      if (i === undefined) i = listOf(groups[groups.indexOf(groupOf(current)) + by]).at(by > 0 ? 0 : -1);
      if (i === undefined) return false;
      go_(i);
      return true;
    };
    /* ← → change chapter; ↑ ↓ go card by card, but a card taller than the window scrolls as usual. */
    keys = e => {
      if (!layout.isConnected || !wide() || document.body.classList.contains('reading') || document.querySelector('dialog[open]')
        || e.target.closest?.('input, textarea, select, [contenteditable], .tabs')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); return chapterStep(e.key === 'ArrowLeft' ? -1 : 1); }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const box = cards[current].getBoundingClientRect();
      if (e.key === 'ArrowDown' ? box.top < 100 && box.bottom > innerHeight : box.top < 0 && box.bottom > 80 && box.height > innerHeight - 80) return;
      if (window.stepCard(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
    };
    let size = `${narrow()}${wide()}`;
    resized = () => { const now = `${narrow()}${wide()}`; if (layout.isConnected && now !== size) { size = now; draw(); } };
    // while you scroll, the bar follows the card you are on
    spy = () => {
      if (!layout.isConnected || Date.now() < quiet) return;
      const list = listOf(groupOf(current));
      const top = i => cards[i].getBoundingClientRect().top, last = list.filter(i => top(i) < innerHeight * 0.4).at(-1) ?? list[0];
      const read = top(current) === top(last) ? current : list.find(i => top(i) === top(last)); // first of its row, unless you chose one in it
      if (read !== undefined && read !== current) { current = read; mark(); }
    };
    // a card marked as read gets its tick in the bar
    const ticks = new MutationObserver(records => { if (records.some(r => r.oldValue?.includes('seen') !== r.target.classList.contains('seen'))) draw(); });
    cards.forEach(card => ticks.observe(card, { attributes: true, attributeFilter: ['class'], attributeOldValue: true }));
    draw();
    requestAnimationFrame(mark);
    const whole = h('div', { className: 'toc-view', lang: box.lang }, h('div', { className: 'toc-top' }, toggle, count), layout);
    return [whole, editor(d, outline)];
  };
})();
