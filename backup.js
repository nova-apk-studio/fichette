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

/* The most recent review of each flashcard wins, whichever device it happened on. */
const reviewedAt = p => p ? p.due - INTERVALS[p.box] * DAY : -Infinity;
function mergeInto(doc, other) {
  let changed = false;
  for (const [i, p] of Object.entries(other.progress || {})) {
    if (reviewedAt(p) > reviewedAt(doc.progress[i])) { doc.progress[i] = p; changed = true; }
  }
  if (other.category !== undefined && (other.categoryAt || 0) > (doc.categoryAt || 0)) {
    doc.category = other.category; doc.categoryAt = other.categoryAt; changed = true;
  }
  return changed;
}
const getMeta = async (key, fallback) => (await store('meta', 'readonly', s => s.get(key))) ?? fallback;
const setMeta = (key, value) => store('meta', 'readwrite', s => s.put(value, key));

/* Reads backup or sync files. Documents already here are never overwritten, only their progress is merged. */
async function restoreBackup(files, { keepRemoved = false } = {}) {
  let added = 0;
  const removed = new Set(keepRemoved ? await getMeta('removed', []) : []);
  const synced = new Set(await getMeta('synced', []));
  const datas = [];
  for (const file of files) {
    const data = JSON.parse(await file.text());
    if (data.app !== 'fichette') throw new Error(`${file.name} is not a Fichette backup.`);
    datas.push(data);
  }
  // Documents first, then progress, so progress finds its document.
  for (const { doc, pageTexts, images } of datas.flatMap(d => d.entries || [])) {
    synced.add(doc.id);
    if (removed.has(doc.id)) continue;
    const have = await getDoc(doc.id);
    const source = await getSource(doc.id);
    if (pageTexts && !source?.file && !source?.pdf) await saveSource({ id: doc.id, pageTexts, images });
    if (!have) { await saveDoc(doc); added++; }
    else if (mergeInto(have, doc)) await saveDoc(have);
  }
  for (const data of datas) {
    for (const [id, other] of Object.entries(data.progress || {})) {
      const have = await getDoc(id);
      if (have && mergeInto(have, other)) await saveDoc(have);
    }
  }
  await setMeta('synced', [...synced]);
  return added;
}

/* ---------- sync through a shared folder, such as one on a home NAS ---------- */
const onPhone = () => /Android|iPhone|iPad/.test(navigator.userAgent);
function deviceId() {
  let id = localStorage.getItem('fichette-device');
  if (!id) localStorage.setItem('fichette-device', id = `${onPhone() ? 'phone' : 'computer'}-${Math.random().toString(36).slice(2, 7)}`);
  return id;
}
const progressOf = docs => Object.fromEntries(docs.map(d => [d.id, { progress: d.progress, category: d.category, categoryAt: d.categoryAt }]));

let syncing = false;
async function syncFolder(change) {
  if (syncing) return toast('Sync is already running.');
  let dir = change ? null : await getMeta('syncDir');
  try {
    if (!dir) { dir = await showDirectoryPicker({ mode: 'readwrite', id: 'fichette-sync' }); await setMeta('syncDir', dir); }
    if (await dir.requestPermission({ mode: 'readwrite' }) !== 'granted') return toast('The folder was not opened.');
    syncing = true;
    toast('Syncing… keep Fichette open.');
    const names = [];
    for await (const [name, handle] of dir.entries()) if (handle.kind === 'file' && /^fichette-.*\.json$/.test(name)) names.push(name);
    const mine = new Set((await allDocs()).map(d => d.id));
    const removed = new Set(await getMeta('removed', []));
    const incoming = [];
    for (const name of names) {
      const id = name.match(/^fichette-doc-(.+)\.json$/)?.[1];
      if (id && (mine.has(id) || removed.has(id))) continue; // already here: no need to read it again
      incoming.push(await (await dir.getFileHandle(name)).getFile());
    }
    const added = await restoreBackup(incoming, { keepRemoved: true });
    const docs = await allDocs();
    let sent = 0;
    const missing = docs.filter(d => !names.includes(`fichette-doc-${d.id}.json`));
    for (const doc of missing) {
      toast(`Sync: sending document ${sent + 1} of ${missing.length}…`);
      await writeFile(dir, `fichette-doc-${doc.id}.json`, JSON.stringify({ app: 'fichette', entries: [await backupEntry(doc)] }));
      sent++;
    }
    await writeFile(dir, `fichette-progress-${deviceId()}.json`, JSON.stringify({ app: 'fichette', entries: [], progress: progressOf(docs) }));
    toast(`Synced: ${added} received, ${sent} sent.`);
    render();
  } catch (e) {
    if (e.name !== 'AbortError') { console.error(e); toast(`Sync stopped: ${e.message}`); }
  } finally { syncing = false; }
}

/* A phone cannot open a NAS folder from a web page: it saves one file to copy there. */
async function sendFromPhone() {
  toast('Preparing the file…');
  const docs = await allDocs(), synced = new Set(await getMeta('synced', []));
  const entries = [];
  for (const doc of docs.filter(d => !synced.has(d.id))) entries.push(await backupEntry(doc)); // made on this phone
  download(`fichette-progress-${deviceId()}.json`, JSON.stringify({ app: 'fichette', entries, progress: progressOf(docs) }));
}

function syncPanel() {
  const pick = h('input', { type: 'file', accept: '.json', multiple: true, hidden: true, onchange: async () => {
    try { toast(`${await restoreBackup([...pick.files])} new documents received.`); render(); }
    catch (e) { toast(e.message); }
  } });
  const phone = onPhone() || !window.showDirectoryPicker;
  return h('section', { className: 'panel' }, h('h2', {}, '🔄 Sync with your NAS'),
    phone
      ? [h('div', { className: 'row' }, h('label', { className: 'btn' }, '📥 Get from NAS', pick), h('button', { className: 'btn ghost', onclick: sendFromPhone }, '📤 Send to NAS')),
         h('p', { className: 'muted' }, 'Get: select all the files in your sync folder. Send: save the file, then copy it into that folder.')]
      : [h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => syncFolder() }, '🔄 Sync now'), h('button', { className: 'link', onclick: () => syncFolder(true) }, 'change folder')),
         h('p', { className: 'muted' }, 'The first time, choose your sync folder on the NAS. The first sync can take several minutes.')]);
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
