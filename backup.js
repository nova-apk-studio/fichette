/* Backup files (to move your library to a phone) and processing a whole folder. */
'use strict';

const PART_SIZE = 25e6; // phones open several small files much better than one huge one

/* One library entry, with light pictures of its pages instead of the heavy originals. */
async function backupEntry(doc) {
  const source = await getSource(doc.id);
  if (!source) return { doc };
  const wanted = [...new Set(doc.fiches.flatMap(f => pagesFor(f, source).pages))].slice(0, 80);
  const images = {};
  for (const n of wanted) {
    try { const url = await renderPage(source, n, 800); if (url) images[n] = url; } catch (e) { console.warn(e); }
  }
  return { doc, pageTexts: source.pageTexts, images };
}

async function makeBackup(save, onStep = () => {}) {
  const docs = (await allDocs()).sort((a, b) => a.fileName.localeCompare(b.fileName));
  let part = [], size = 0, count = 0;
  const flush = async () => {
    if (!part.length) return;
    await save(`fichette-backup-${String(++count).padStart(2, '0')}.json`, `{"app":"fichette","entries":[${part.join(',')}]}`);
    part = []; size = 0;
  };
  for (const [i, doc] of docs.entries()) {
    onStep(`Backup: ${i + 1} of ${docs.length}`);
    const json = JSON.stringify(await backupEntry(doc));
    if (size + json.length > PART_SIZE) await flush();
    part.push(json); size += json.length;
  }
  await flush();
  return { documents: docs.length, files: count };
}

async function restoreBackup(files) {
  let added = 0;
  for (const file of files) {
    const data = JSON.parse(await file.text());
    if (data.app !== 'fichette') throw new Error(`${file.name} is not a Fichette backup.`);
    for (const { doc, pageTexts, images } of data.entries) {
      // Keep the full original if this device already has it.
      const have = await getSource(doc.id);
      if (pageTexts && !have?.file && !have?.pdf) await saveSource({ id: doc.id, pageTexts, images });
      await saveDoc(doc);
      added++;
    }
  }
  return added;
}

function backupButtons() {
  const input = h('input', { type: 'file', accept: '.json', multiple: true, hidden: true, onchange: async () => {
    try { toast(`${await restoreBackup([...input.files])} documents restored.`); render(); }
    catch (e) { toast(e.message); }
  } });
  return h('div', { className: 'row' },
    h('label', { className: 'btn ghost' }, '📲 Restore a backup', input),
    h('button', { className: 'btn ghost', onclick: async () => {
      toast('Preparing the backup…');
      await makeBackup(async (name, text) => { download(name, text); await new Promise(r => setTimeout(r, 800)); });
    } }, '💾 Save a backup'));
}

/* ---------- a whole folder at once, with No AI (only when started by batch mode) ---------- */
const local = (path, options = {}) => fetch(path, { ...options, headers: { 'X-Fichette': '1' } });

async function runBatch() {
  const status = window.batchStatus = { done: 0, total: 0, failed: [], noPictures: [], step: 'starting', finished: false };
  const names = await (await local('/batch/list')).json();
  status.total = names.length;
  const have = new Set((await allDocs()).map(d => d.fileName));
  for (const [i, name] of names.entries()) {
    status.step = `file ${i + 1}`;
    if (!have.has(name)) {
      try {
        const res = await local(`/batch/file?i=${i}`);
        if (!res.ok) throw new Error('could not be opened');
        const short = name.split('/').pop();
        const file = new File([await res.blob()], short);
        const ext = short.split('.').pop().toLowerCase();
        let pdf = ext === 'pdf' ? file : null;
        if (ext !== 'pdf') { try { pdf = await slidesToPdf(file, AbortSignal.timeout(600000)); } catch { status.noPictures.push(name); } }
        if (ext === 'ppt' && !pdf) throw new Error('PowerPoint could not convert it');
        const doc = await readDocument(ext === 'ppt' ? new File([pdf], 'deck.pdf') : file, false);
        const result = generateWithoutAI(doc, short);
        const saved = { ...result, id: `b${Date.now()}`, fileName: name, created: Date.now(), confidential: true, progress: {} };
        // The originals stay in your folder: only the converted pages are kept here.
        await saveSource({ id: saved.id, pdf, pageTexts: splitPages(doc.text) });
        await saveDoc(saved);
      } catch (e) { status.failed.push({ name, why: e.message }); }
    }
    status.done = i + 1;
  }
  const result = await makeBackup((n, text) => local(`/batch/save?name=${n}`, { method: 'POST', body: text }), s => status.step = s);
  Object.assign(status, result, { finished: true });
}
