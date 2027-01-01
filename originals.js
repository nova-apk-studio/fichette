/* Original files live on your NAS: sent from the device that has them, fetched only when you open one. */
'use strict';
window.originals = (() => {
  let ids = new Set(), sending = false;
  const url = id => `sync/orig?id=${encodeURIComponent(id)}`;

  async function list() {
    if (!onNas) return;
    try {
      const r = await fetch('sync/orig', { cache: 'no-store' });
      if (r.ok) ids = new Set(await r.json());
    } catch { /* NAS out of reach: keep what is known */ }
  }

  /* One file at a time, only those the NAS does not have yet. */
  async function send() {
    if (!onNas || sending) return;
    sending = true;
    try {
      await list();
      for (const d of await allDocs()) {
        if (ids.has(d.id)) continue;
        const source = await getSource(d.id);
        const file = source?.pdf || source?.file;
        if (!file) continue;
        const r = await fetch(url(d.id), { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
        if (r.ok) ids.add(d.id);
      }
    } catch (e) { console.warn(e); } finally { sending = false; }
  }

  /* Adds the original to a source that only has the text of the pages. Nothing is stored. */
  async function fill(d, source) {
    if (source.pdf || source.file || !ids.has(d.id)) return;
    toast('Getting the original from your NAS…');
    try {
      const r = await fetch(url(d.id), { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      const blob = await r.blob();
      const pdf = await blob.slice(0, 5).text() === '%PDF-';
      const file = new File([blob], d.fileName.split('/').pop(), { type: pdf ? 'application/pdf' : '' });
      if (pdf) source.pdf = file; else source.file = file;
      if (!source.pageTexts.length) source.pageTexts = Array(pdf ? (await pdfOf(file)).numPages : 1).fill('');
    } catch (e) { console.warn(e); toast('The NAS did not send the file. Is Tailscale on?'); }
  }

  async function keep(d) {
    const source = await getSource(d.id) || { id: d.id, pageTexts: [] };
    await fill(d, source);
    if (!source.pdf && !source.file) return;
    await saveSource(source);
    toast('Kept on this device.');
    render();
  }

  const clear = () => fetch('sync/orig', { method: 'DELETE' }).then(() => { ids = new Set(); });

  addEventListener('load', () => {
    setTimeout(send, 5000);
    setInterval(() => { if (!document.hidden) send(); }, 30000);
  });
  /* Replaces what the NAS holds, once the slide pictures exist: phones can then show them. */
  const resend = (id, file) => onNas && fetch(url(id), { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file }).catch(console.warn);

  return { has: id => ids.has(id), list, send, fill, keep, clear, resend };
})();
