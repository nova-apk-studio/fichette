/* The back button goes back one screen, or closes what is open, instead of leaving the app. */
'use strict';
(() => {
  let timer = 0, restoring = false;
  const reader = () => document.getElementById('reader');
  const overlays = () => [...document.querySelectorAll('body > dialog'), ...(reader() && !reader().hidden ? [reader()] : [])];
  const snap = () => {
    const lib = route.page === 'library';
    return { page: route.page, id: route.id || '', group: lib ? filters.group : '', cat: lib ? filters.cat : '', managing: lib && managing, selecting: lib && selecting };
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const entry = over => ({ s: snap(), tab: route.tab || '', over });

  function sync() {
    timer = 0;
    const st = history.state;
    if (!st || st.base) return;
    const over = overlays().length > 0;
    if (restoring) { history.replaceState(entry(over), ''); restoring = false; }
    else if (over && !st.over) history.pushState(entry(true), '');
    else if (!same(snap(), st.s)) history.pushState(entry(over), '');
    else if (over !== st.over || (route.tab || '') !== st.tab) history.replaceState(entry(over), '');
  }
  new MutationObserver(() => { timer ||= setTimeout(sync); }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });

  /* browsers only keep history entries made after a touch, so the first touch arms the button */
  addEventListener('pointerdown', () => {
    if (history.state && !history.state.base) return;
    if (!history.state) history.replaceState({ base: true }, '');
    history.pushState(entry(false), '');
  }, true);

  addEventListener('popstate', async e => {
    const st = e.state, open = overlays();
    open.forEach(el => el.id === 'reader' ? closeReader() : el.remove());
    if (!st) return;
    if (st.base) { if (!open.length) toast('Press back again to leave'); return; }
    if (same(st.s, snap())) { if (!open.length) history.back(); return; }
    const s = st.s;
    if (s.id && !(await allDocs()).some(d => d.id === s.id) && s.id !== 'demo') { history.back(); return; }
    if (s.page === 'library') {
      Object.assign(filters, { group: s.group, cat: s.cat, sub: '' });
      managing = s.managing; selecting = s.selecting;
      if (!selecting) selected.clear();
    }
    restoring = true;
    go(s.page, s.id ? { id: s.id, tab: st.tab || 'summary' } : {});
  });
})();
