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
    try { const url = await renderPage(source, n, 1300, 0.75); if (url) images[n] = url; } catch (e) { console.warn(e); }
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
const READ_RESET = 1798653912081; // reading marks older than this were cleared at your request
const unreadBefore = r => r && (r.at || 0) < READ_RESET ? { seen: [], times: 0, at: READ_RESET } : r;
function mergeInto(doc, other) {
  let changed = false;
  if ((other.titleAt || 0) > (doc.titleAt || 0) && other.title) { doc.title = other.title; doc.titleAt = other.titleAt; changed = true; }
  // Card edits replace the cards and their reviews together, because reviews are numbered by card.
  if ((other.editedAt || 0) > (doc.editedAt || 0) && other.fiches) {
    Object.assign(doc, { fiches: other.fiches, flashcards: other.flashcards, progress: other.progress || {}, editedAt: other.editedAt });
    changed = true;
  } else if ((other.editedAt || 0) === (doc.editedAt || 0)) {
    for (const [i, p] of Object.entries(other.progress || {})) {
      if (reviewedAt(p) > reviewedAt(doc.progress[i])) { doc.progress[i] = p; changed = true; }
    }
  }
  if (other.category !== undefined && (other.categoryAt || 0) > (doc.categoryAt || 0)) {
    doc.category = other.category; doc.sub = other.sub; doc.categoryAt = other.categoryAt; changed = true;
  }
  if ((other.myMapAt || 0) > (doc.myMapAt || 0)) {
    Object.assign(doc, { myMap: other.myMap, myMapText: other.myMapText, myMapAt: other.myMapAt }); changed = true;
  }
  if ((other.outlineAt || 0) > (doc.outlineAt || 0)) { doc.outline = other.outline; doc.outlineAt = other.outlineAt; changed = true; }
  if ((other.mapsAt || 0) > (doc.mapsAt || 0)) { doc.maps = other.maps; doc.mapsAt = other.mapsAt; changed = true; }
    if ((other.friseAt || 0) > (doc.friseAt || 0)) { doc.frise = other.frise; doc.friseSpec = other.friseSpec || doc.friseSpec; doc.frisePeriods = other.frisePeriods; doc.friseAt = other.friseAt; changed = true; }
  if ((other.quizAt || 0) > (doc.quizAt || 0)) { Object.assign(doc, { quiz: other.quiz, flashcards: other.flashcards, progress: {}, quizStats: {}, quizAt: other.quizAt }); changed = true; }
  if (other.read) {
    const mine = doc.read || { seen: [], times: 0, at: 0 };
    const theirs = unreadBefore(other.read), ours = unreadBefore(mine);
    const newer = (theirs.at || 0) > (ours.at || 0) ? theirs : ours;
    const read = { seen: newer.seen, at: newer.at, times: Math.max(ours.times, theirs.times) };
    if (JSON.stringify(read) !== JSON.stringify(mine)) { doc.read = read; changed = true; }
  }
  return changed;
}
const getMeta = async (key, fallback) => (await store('meta', 'readonly', s => s.get(key))) ?? fallback;
const setMeta = (key, value) => store('meta', 'readwrite', s => s.put(value, key));

/* Empties this device: documents, sources and categories. Settings are kept. */
async function eraseDevice(at) {
  await store('files', 'readwrite', s => s.clear());
  await store('docs', 'readwrite', s => s.clear());
  await setMeta('removed', []); await setMeta('synced', []); await setMeta('resend', []);
  await setMeta('tree', { at, cats: {}, groups: [], groupOf: {} });
  await setMeta('wipedAt', at);
  sentProgress = '';
}

/* Deletes everything. On the NAS the sync files are emptied, and they tell the other devices to do the same. */
async function wipeAll() {
  while (syncing) await new Promise(r => setTimeout(r, 300));
  syncing = true;
  try {
    const at = Date.now();
    if (onNas) {
      const names = [];
      for await (const [name] of nasDir.entries()) names.push(name);
      const own = `fichette-progress-${deviceId()}.json`;
      // The order to erase is written first, so an interrupted deletion can simply be run again.
      for (const name of new Set([own, ...names.filter(n => n.startsWith('fichette-progress-'))]))
        await writeFile(nasDir, name, JSON.stringify({ app: 'fichette', entries: [], progress: {}, wipedAt: at, tree: { at, cats: {}, groups: [], groupOf: {} } }));
      for (const name of names.filter(n => n.startsWith('fichette-doc-')))
        await writeFile(nasDir, name, JSON.stringify({ app: 'fichette', entries: [] }));
    }
    await eraseDevice(at);
    if (onNas) await originals.clear();
  } finally { syncing = false; }
}

/* Two versions of the same document become one. The first keeps all its cards; the second only adds
   cards about pages the first does not cover, with their flashcards, so nothing is said twice.
   Each device does it itself from the order in the sync folder; running it again adds nothing. */
const sameTitle = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
async function mergeDocs(merges) {
  for (const { keep, drop, at } of merges) {
    const doc = await getDoc(keep), other = await getDoc(drop);
    if (!doc || !other) continue;
    const covered = new Set(doc.fiches.flatMap(f => f.pages || []));
    const added = other.fiches.filter(f => !doc.fiches.some(g => sameTitle(g.title, f.title))
      && (!f.pages?.length || f.pages.filter(n => covered.has(n)).length < f.pages.length * 0.6));
    const topics = new Set(added.map(f => f.title));
    doc.fiches.push(...added);
    other.flashcards.forEach((c, i) => {
      if (!topics.has(c.topic)) return;
      if (other.progress?.[i]) doc.progress[doc.flashcards.length] = other.progress[i];
      doc.flashcards.push(c);
    });
    doc.editedAt = Math.max(doc.editedAt || 0, at);
    await saveDoc(doc);
    await removeDocs([other]);
  }
}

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
  // Another device deleted everything: do the same here, once.
  const wiped = Math.max(0, ...datas.map(d => d.wipedAt || 0));
  if (keepRemoved && wiped > await getMeta('wipedAt', 0)) { await eraseDevice(wiped); removed.clear(); synced.clear(); }
  // Documents first, then progress, so progress finds its document.
  for (const { doc, pageTexts, images } of datas.flatMap(d => d.entries || [])) {
    synced.add(doc.id);
    if (removed.has(doc.id)) continue;
    const have = await getDoc(doc.id);
    const source = await getSource(doc.id);
    if (pageTexts && !source?.file && !source?.pdf) await saveSource({ id: doc.id, pageTexts, images });
    if (!have) {
      await saveDoc(doc); added++;
      // Restored by hand: its file on the NAS may have been emptied, so send it again.
      if (!keepRemoved) await setMeta('resend', [...await getMeta('resend', []), doc.id]);
    }
    else if (mergeInto(have, doc)) await saveDoc(have);
  }
  for (const data of datas) {
    if (data.tree && data.tree.at > (await getMeta('tree', { at: 0 })).at) await setMeta('tree', data.tree);
    for (const [id, other] of Object.entries(data.progress || {})) {
      const have = await getDoc(id);
      if (have && mergeInto(have, other)) await saveDoc(have);
    }
  }
  if (keepRemoved) await mergeDocs(datas.flatMap(d => d.merges || []));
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
const progressOf = docs => Object.fromEntries(docs.map(d => [d.id, { progress: d.progress, category: d.category, sub: d.sub, categoryAt: d.categoryAt, read: d.read, ...(d.titleAt && { title: d.title, titleAt: d.titleAt }),
  ...(d.myMapAt && { myMap: d.myMap, myMapText: d.myMapText, myMapAt: d.myMapAt }),
  ...(d.outlineAt && { outline: d.outline, outlineAt: d.outlineAt }),
  ...(d.quizAt && { quiz: d.quiz, flashcards: d.flashcards, quizAt: d.quizAt }),
  ...(d.friseAt && { frise: d.frise, friseSpec: d.friseSpec, frisePeriods: d.frisePeriods, friseAt: d.friseAt }), ...(d.mapsAt && { maps: d.maps, mapsAt: d.mapsAt }),
  ...(d.editedAt && { editedAt: d.editedAt, fiches: d.fiches, flashcards: d.flashcards }) }]));
const progressFile = async docs => JSON.stringify({ app: 'fichette', entries: [], progress: progressOf(docs), tree: await getMeta('tree'), wipedAt: await getMeta('wipedAt', 0) });

let syncing = false;

/* On the NAS address the server itself is the sync folder: no folder to choose, phone included. */
let onNas = false;
const nasUrl = name => `sync/file?name=${encodeURIComponent(name)}`;
const nasCheck = r => { if (!r.ok) throw new Error(`NAS answered ${r.status}`); return r; };
const nasDir = {
  requestPermission: async () => 'granted',
  async *entries() {
    for (const name of await nasCheck(await fetch('sync/list', { cache: 'no-store' })).json()) yield [name, { kind: 'file' }];
  },
  async getFileHandle(name) {
    return {
      getFile: async () => new File([await nasCheck(await fetch(nasUrl(name), { cache: 'no-store' })).blob()], name),
      createWritable: async () => {
        let body;
        return { write: async data => { body = data; }, close: async () => { nasCheck(await fetch(nasUrl(name), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })); } };
      }
    };
  }
};
// After app.js is loaded: syncing uses its functions.
addEventListener('load', async () => {
  for (const d of await allDocs()) if (d.read && (d.read.at || 0) < READ_RESET) { d.read = unreadBefore(d.read); await saveDoc(d); }
  localStorage.getItem('fichette-unticked') && localStorage.removeItem('fichette-unticked');
  if (route.page === 'library') render();
  try {
    const r = await fetch('sync/ping', { cache: 'no-store' });
    onNas = r.ok && (await r.json()).fichette === true;
  } catch { return; }
  if (!onNas) return;
  await syncFolder();
  document.addEventListener('visibilitychange', () => queueAuto(document.hidden ? 0 : 1000));
  addEventListener('online', () => queueAuto(1000));
  setInterval(() => { if (!document.hidden) queueAuto(0); }, 30000);
});

/* While the page is open: after each change, on return, and every 30 s. Silent, and never redraws a study session. */
let autoTimer = 0, sentProgress = '';
function queueAuto(ms = 1500) {
  if (!onNas) return;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(() => autoSync().catch(console.warn), ms);
}
async function autoSync() {
  if (syncing) return queueAuto(5000);
  syncing = true;
  try {
    const names = [];
    for await (const [name] of nasDir.entries()) names.push(name);
    const own = `fichette-progress-${deviceId()}.json`;
    const mine = new Set((await allDocs()).map(d => d.id)), removed = new Set(await getMeta('removed', []));
    const before = await progressFile(await allDocs());
    const incoming = names.filter(name => {
      const id = name.match(/^fichette-doc-(.+)\.json$/)?.[1];
      return id ? !mine.has(id) && !removed.has(id) : name.startsWith('fichette-progress-') && name !== own;
    }).sort();
    let added = 0;
    for (const name of incoming) added += await restoreBackup([await (await nasDir.getFileHandle(name)).getFile()], { keepRemoved: true });
    const docs = await allDocs(), resend = await getMeta('resend', []);
    for (const doc of docs.filter(d => resend.includes(d.id) || !names.includes(`fichette-doc-${d.id}.json`)))
      await writeFile(nasDir, `fichette-doc-${doc.id}.json`, JSON.stringify({ app: 'fichette', entries: [await backupEntry(doc)] }));
    if (resend.length) await setMeta('resend', []);
    const progress = await progressFile(docs);
    if (progress !== sentProgress || !names.includes(own)) {
      await writeFile(nasDir, own, progress);
      sentProgress = progress;
    }
    // Not while you are picking documents or typing in a list: redrawing would close it.
    if ((added || before !== progress) && route.page === 'library' && !busy && !selecting && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) render();
  } finally { syncing = false; }
}
async function syncFolder(change) {
  if (syncing) return toast('Sync is already running.');
  let dir = onNas ? nasDir : change ? null : await getMeta('syncDir');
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
      incoming.push(name);
    }
    // One file at a time, documents before progress, so a phone never holds the whole library in memory.
    let added = 0;
    for (const name of incoming.sort()) {
      toast(`Sync: receiving ${incoming.indexOf(name) + 1} of ${incoming.length}…`);
      added += await restoreBackup([await (await dir.getFileHandle(name)).getFile()], { keepRemoved: true });
    }
    const docs = await allDocs();
    let sent = 0;
    const resend = await getMeta('resend', []);
    const missing = docs.filter(d => resend.includes(d.id) || !names.includes(`fichette-doc-${d.id}.json`));
    for (const doc of missing) {
      toast(`Sync: sending document ${sent + 1} of ${missing.length}…`);
      await writeFile(dir, `fichette-doc-${doc.id}.json`, JSON.stringify({ app: 'fichette', entries: [await backupEntry(doc)] }));
      sent++;
    }
    await setMeta('resend', []);
    await writeFile(dir, `fichette-progress-${deviceId()}.json`, await progressFile(docs));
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
  const phone = !onNas && (onPhone() || !window.showDirectoryPicker);
  return h('section', { className: 'panel' }, h('h2', {}, 'Sync with your NAS'),
    phone
      ? [h('div', { className: 'row' }, h('label', { className: 'btn' }, 'Get from NAS', pick), h('button', { className: 'btn ghost', onclick: sendFromPhone }, 'Send to NAS')),
         h('p', { className: 'muted' }, 'Get: select all the files in your sync folder. Send: save the file, then copy it into that folder.')]
      : onNas ? [h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => syncFolder() }, 'Sync now')), h('p', { className: 'muted' }, 'This address is on your NAS: it syncs by itself when you open it.')]
      : [h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => syncFolder() }, 'Sync now'), h('button', { className: 'link', onclick: () => syncFolder(true) }, 'change folder')),
         h('p', { className: 'muted' }, 'The first time, choose your sync folder on the NAS. The first sync can take several minutes.')]);
}
function backupButtons() {
  const input = h('input', { type: 'file', accept: '.json', multiple: true, hidden: true, onchange: async () => {
    try { toast(`${await restoreBackup([...input.files])} documents restored.`); render(); }
    catch (e) { toast(e.message); }
  } });
  return h('div', { className: 'row three' },
    h('label', { className: 'btn ghost' }, 'Restore a backup', input),
    h('button', { className: 'btn ghost', onclick: async () => {
      toast('Preparing the backup…');
      await makeBackup(async (name, text) => { download(name, text); await new Promise(r => setTimeout(r, 800)); });
    } }, 'Save a backup'));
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
