/* Tells you when a newer Fichette is on the NAS. Publish a change: raise the number here, in version.json and in sw.js. */
'use strict';
(() => {
  const RUNNING = 65;
  const local = location.hostname === 'localhost'; // the copy on your PC takes its files from the NAS

  function banner(text, label, run) {
    if (document.getElementById('update')) return;
    const button = h('button', { type: 'button', className: 'btn', onclick: async () => { button.disabled = true; await run(); button.disabled = false; } }, label);
    document.body.append(h('div', { id: 'update', className: 'update-bar', role: 'status' }, h('span', {}, text), button));
  }

  async function reload() {
    if ('caches' in window) await Promise.all((await caches.keys()).map(k => caches.delete(k)));
    location.reload();
  }

  async function check() {
    if (local) {
      try {
        const s = await (await fetch('update/status', { cache: 'no-store' })).json();
        if (s.nas > s.local) return banner(`A new version of Fichette is on your NAS (${s.nas}).`, 'Update this PC', async () => {
          const r = await fetch('update/apply', { method: 'POST', headers: { 'X-Fichette': '1' } });
          if (r.ok) await reload(); else toast('The update failed: is the NAS reachable?');
        });
      } catch { /* an older helper, or no NAS configured */ }
    }
    try {
      const v = await (await fetch('version.json', { cache: 'no-store' })).json();
      if (v.version > RUNNING && !busy) banner('A new version of Fichette is available.', 'Reload', reload);
    } catch { /* offline */ }
  }

  check();
  setInterval(() => { if (!document.hidden) check(); }, 30 * 60 * 1000);
  addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
