/* Three sliding pages (library, upload and settings), no zoom outside reading, scroll arrows that only show while scrolling. */
'use strict';
(() => {
  const SWIPE = ['library', 'upload', 'elan', 'settings'];
  const NAME = { library: 'My library', upload: 'Upload', elan: 'Élan', settings: 'Settings' };
  let page = 'library', start = null, swiped = false, hide = 0;
  const root = document.documentElement;

  /* called by render() once a page is drawn */
  window.onPage = next => {
    const from = page;
    page = next.page;
    root.dataset.page = page;
    const reading = page === 'doc';
    root.classList.toggle('nozoom', !reading);
    document.querySelector('meta[name=viewport]').content = 'width=device-width, initial-scale=1' + (reading ? '' : ', maximum-scale=1, user-scalable=no');
    const view = document.getElementById('view');
    if (!SWIPE.includes(page)) return;
    view.prepend(h('div', { className: 'pager' }, SWIPE.map(p => h('button', { className: p === page ? 'on' : '', onclick: () => go(p) }, NAME[p]))));
    if (from !== page && SWIPE.includes(from)) {
      const name = SWIPE.indexOf(page) > SWIPE.indexOf(from) ? 'from-right' : 'from-left';
      view.classList.add(name);
      view.addEventListener('animationend', () => view.classList.remove(name), { once: true });
    }
  };

  /* swipe to the left for Upload, Elan then Settings, to the right to come back */
  addEventListener('pointerdown', e => {
    swiped = false;
    start = SWIPE.includes(page) && !e.target.closest('input, select, textarea, dialog, header, .dock, .scroller, .el-views') ? [e.clientX, e.clientY] : null;
  });
  addEventListener('pointerup', e => {
  if (window.cardDragging) start = null; // a card was being dragged, not the page
    if (!start) return;
    const dx = e.clientX - start[0], dy = e.clientY - start[1];
    start = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const next = SWIPE[SWIPE.indexOf(page) + (dx < 0 ? 1 : -1)];
    if (next) { swiped = true; getSelection().removeAllRanges(); go(next); }
  });
  addEventListener('pointercancel', () => { start = null; });
  addEventListener('click', e => { if (swiped) { e.stopPropagation(); e.preventDefault(); swiped = false; } }, true);
  addEventListener('dragstart', e => e.preventDefault());

  /* iPhone ignores the viewport setting, so the pinch itself is refused too */
  addEventListener('gesturestart', e => { if (page !== 'doc') e.preventDefault(); });

  /* scroll arrows: there while the page moves, gone when it stops */
  const arrows = () => document.querySelector('.scroller');
  const show = () => {
    arrows()?.classList.add('show');
    clearTimeout(hide);
    hide = setTimeout(() => { const a = arrows(); if (a?.matches(':hover')) show(); else a?.classList.remove('show'); }, 1200);
  };
  addEventListener('scroll', show, { passive: true });
})();
