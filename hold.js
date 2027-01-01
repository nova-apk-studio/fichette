/* Long press (or right click) on a category or a card opens what can be changed. */
'use strict';
(() => {
  let timer = 0, from = null, held = false;
  const target = e => { for (let el = e.target; el instanceof Element; el = el.parentElement) if (el.hold) return el; return null; };
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const fire = el => { cancel(); if (held || !el.isConnected) return; held = true; navigator.vibrate?.(15); getSelection().removeAllRanges(); el.hold(); };

  addEventListener('pointerdown', e => {
    cancel(); held = false;
    const el = e.button === 0 && target(e);
    if (!el) return;
    from = [e.clientX, e.clientY];
    timer = setTimeout(() => fire(el), 550);
  }, true);
  addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 10) cancel(); }, true);
  addEventListener('pointerup', cancel, true);
  addEventListener('pointercancel', cancel, true);
  addEventListener('contextmenu', e => { const el = target(e); if (el) { e.preventDefault(); fire(el); } });
  /* the release after a long press is not a tap */
  addEventListener('click', e => { if (held && !e.target.closest?.('dialog.sheet')) { e.stopPropagation(); e.preventDefault(); } held = false; }, true);

  window.actionSheet = (title, items) => {
    const close = () => dialog.remove();
    const dialog = h('dialog', { className: 'editor sheet', oncancel: close, onclick: e => { if (e.target === dialog && !held) close(); } },
      h('h2', {}, title),
      items.filter(Boolean).map(item => item instanceof Node ? item : h('button', { className: 'btn ghost', onclick: () => { close(); item[1](); } }, item[0])),
      h('button', { className: 'link', onclick: close }, 'Cancel'));
    document.body.append(dialog);
    dialog.showModal();
    return close;
  };
})();
