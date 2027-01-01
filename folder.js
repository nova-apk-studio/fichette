/* Import: a queue of files, or a whole folder sorted on this PC (confidential unless you say otherwise). */
'use strict';

let report = null; // what happened during the last import
const baseName = name => name.split('/').pop().toLowerCase();
const doneIn = (docs, file, name) => docs.find(d => baseName(d.fileName) === baseName(name) && (!d.fileSize || d.fileSize === file.size));
const CLAUDE_LIMIT = /(hit|reached) your [^·.]*limit|usage limit|rate.?limit/i;
const SCANNED = /no readable text/i;
const saveWaiting = items => store('meta', 'readwrite', s => items.length ? s.put({ items }, 'waiting') : s.delete('waiting'));
const loadWaiting = async () => (await store('meta', 'readonly', s => s.get('waiting')))?.items || [];

async function importFiles(mode) { // 'none', 'local' or 'plan'
  const files = chosen; chosen = [];
  const toc = files.length === 1 ? tocText : ''; tocText = '';
  const docs = await allDocs(), queue = [], skipped = [];
  for (const file of files) {
    if (window.runningAgain || !doneIn(docs, file, file.name) || confirm(`“${file.name}” is already in your library.\n\nOK: make it again. Cancel: skip it.`)) queue.push({ file, name: file.name, mode, toc });
    else skipped.push(file.name);
  }
  return runQueue(queue, skipped);
}

async function runQueue(queue, skipped = []) {
  if (busy) return;
  // Ask for folder access now, while this click still counts as your permission.
  try { await (await libraryFolder())?.requestPermission({ mode: 'readwrite' }); } catch { /* asked again on export */ }
  navigator.storage?.persist?.();
  const run = report = { done: [], skipped, failed: [], waiting: [], stopped: [], limit: '' };
  // Files still waiting from before stay listed unless this run takes them.
  const earlier = (await loadWaiting()).filter(w => !queue.some(q => q.name === w.name));
  for (const [at, item] of queue.entries()) {
    const { file, name, mode } = item;
    if (mode === 'plan' && run.limit) { run.waiting.push(item); continue; } // Claude said stop: do not try the rest
    jobAbort = new AbortController();
    busy = { name: queue.length > 1 ? `${at + 1} of ${queue.length} · ${file.name}` : file.name, mode, step: 'Opening the file', phase: 0, started: Date.now() };
    refreshJob(); render();
    const onStep = s => { jobAbort.signal.throwIfAborted(); busy.step = s; refreshJob(); };
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      let pdf = ext === 'pdf' ? file : null;
      // Old .ppt decks can only be read after PowerPoint converts them.
      if (ext === 'ppt') { onStep('PowerPoint is converting the old .ppt file'); pdf = await slidesToPdf(file, jobAbort.signal); }
      const readable = ext === 'ppt' ? new File([pdf], file.name.replace(/\.ppt$/i, '.pdf')) : file;
      let doc;
      try { doc = await readDocument(readable, false, onStep); }
      catch (e) {
        if (mode !== 'local' || !pdf || !SCANNED.test(e.message)) throw e;
        doc = await readScan(pdf, settings, onStep);
      }
      busy.phase = 1; render();
      let noPictures = '';
      if (!pdf && ext.startsWith('ppt')) {
        onStep('PowerPoint is preparing the slide pictures');
        try { pdf = await slidesToPdf(file, jobAbort.signal); }
        catch (e) { jobAbort.signal.throwIfAborted(); console.warn(e); noPictures = e.message; }
      }
      busy.phase = 2; render();
      const result = mode === 'plan' ? await generatePlan(doc, file.name, settings, settings.language, onStep, pdf)
        : mode === 'local' ? await generateLocal(doc, settings, settings.language, onStep, item.toc || await readOutline(readable).catch(() => ''))
        : generateWithoutAI(doc, file.name);
      busy.phase = 3; render();
      const saved = { ...result, id: `d${Date.now()}`, fileName: name, fileSize: file.size, created: Date.now(), confidential: mode !== 'plan', progress: {} };
      if (destination) place(saved, ...destination);
      await saveSource({ id: saved.id, file, pdf, pageTexts: splitPages(doc.text) });
      await saveDoc(saved);
      const entry = { id: saved.id, name, mode, note: noPictures && `no slide pictures yet: ${noPictures}` };
      run.done.push(entry);
      try { await exportToFolder(saved); } catch (e) { entry.note = `saved in the app, but not in the folder (${e.message})`; }
    } catch (e) {
      console.error(e);
      if (jobAbort.signal.aborted) { run.stopped = queue.slice(at).map(q => q.name); break; }
      if (mode === 'plan' && CLAUDE_LIMIT.test(e.message)) { run.limit = e.message.replace(/^Claude Code:\s*/, ''); run.waiting.push(item); }
      else run.failed.push({ ...item, why: SCANNED.test(e.message) ? 'Scanned pages, no text to read' : e.message, scan: SCANNED.test(e.message) && mode !== 'local' });
    }
  }
  busy = null; jobAbort = null;
  if (window.runningAgain) { window.runningAgain = false; destination = null; }
  await saveWaiting([...earlier, ...run.waiting]);
  refreshJob();
  if (run.done.length && !run.failed.length && !run.waiting.length) toast('Your cards are ready! 🎉');
  render();
}

async function startQueue(queue) {
  const blocked = await readiness();
  const stuck = queue.find(q => blocked[q.mode]);
  if (stuck) return toast(`${MODES[stuck.mode].name}: ${blocked[stuck.mode]}.`);
  const sent = queue.filter(q => q.mode === 'plan'), risky = sent.filter(q => q.reasons?.length).length;
  if (sent.length && !confirm(`${sent.length} document(s) will be sent to Anthropic.${risky ? `\n\nWARNING: ${risky} of them show signs of being confidential.` : ''}\n\nThis cannot be undone. Continue?`)) return;
  runQueue(queue);
}

function reportPanel(waiting) {
  if (!report && !waiting.length) return null;
  const r = report || { done: [], skipped: [], failed: [], stopped: [], limit: '' };
  const group = (title, rows, open) => rows.length > 0 && h('details', { open }, h('summary', {}, h('b', {}, `${title} (${rows.length})`)), h('ul', {}, rows.map(x => h('li', {}, x))));
  const reasons = [...new Set(r.failed.map(f => f.why))];
  const scans = r.failed.filter(f => f.scan), others = r.failed.filter(f => !f.scan);
  const button = (label, onclick, ghost) => h('button', { className: ghost ? 'btn ghost' : 'btn', onclick }, label);
  return h('section', { className: 'panel report' },
    h('h2', {}, '📋 Import summary'),
    h('p', { className: 'tally' }, [`✅ ${r.done.length} made`, `⏭️ ${r.skipped.length} skipped`, `⏳ ${waiting.length} waiting`, `❌ ${r.failed.length} failed`, r.stopped.length && `⏹ ${r.stopped.length} stopped`].filter(Boolean).join('   ')),
    waiting.length > 0 && h('div', { className: 'next' },
      h('p', {}, h('b', {}, `${waiting.length} file(s) are waiting for Claude. `), (r.limit || 'Your Claude plan limit was reached').replace(/\.?$/, '.'), ' They are kept here, even if you close the app.'),
      h('div', { className: 'row' },
        button('▶️ Continue with Claude', () => startQueue(waiting)),
        button('Do them without AI now', () => startQueue(waiting.map(w => ({ ...w, mode: 'none' }))), true),
        button('Forget them', async () => { await saveWaiting([]); render(); }, true))),
    group('⏳ Waiting', waiting.map(w => w.name)),
    reasons.map(why => group(`❌ ${why}`, r.failed.filter(f => f.why === why).map(f => f.name), true)),
    r.failed.length > 0 && h('div', { className: 'row' },
      scans.length > 0 && button(`🔍 Read ${scans.length} scan(s) with the AI on this PC`, () => startQueue(scans.map(f => ({ ...f, mode: 'local' })))),
      others.length > 0 && button(`🔁 Try the ${others.length} other(s) again`, () => startQueue(others), true)),
    group('✅ Made', r.done.map(d => h('span', {}, h('button', { className: 'link', onclick: () => go('doc', { id: d.id, tab: 'summary' }) }, d.name), ` · ${MODES[d.mode].name}${d.note ? ` · ${d.note}` : ''}`))),
    group('⏭️ Already in your library, not read again', r.skipped),
    group('⏹ Stopped, not done', r.stopped),
    report && button('Close summary', () => { report = null; render(); }, true));
}
/* ---------- a whole folder: sorted on this PC, confidential unless you say otherwise ---------- */
const READABLE = ['pdf', 'pptx', 'ppt', 'docx', 'txt', 'md'];
const MARKERS = [
  [/confidenti(al|el)/i, 'says confidential'],
  [/proprietary|propri[ée]t[ée] (de|exclusive|industrielle|intellectuelle)/i, 'says it is company property'],
  [/diffusion (restreinte|limit[ée]e)|usage interne|internal use|restricted|do not (copy|distribute)/i, 'restricted circulation'],
  [/ne (peu(t|vent)|doi(t|vent))[^.]{0,60}(communiqu|reproduit|copi[ée]|divulgu)/i, 'forbids sharing'],
  [/\b(ITAR|export control|NDA)\b/i, 'export or secrecy clause'],
  ...(window.PRIVATE_MARKERS || []), // your own words, from private.js (never published)
];
let folderJob = null;

/* Reads one file on this PC to look for signs that it is confidential. */
async function checkRow(row) {
  let text = '', unread = false;
  if (row.file.name.toLowerCase().endsWith('.ppt')) unread = true;
  else try { text = (await readDocument(row.file, false, () => {})).text; } catch { unread = true; }
  Object.assign(row, { checked: true, unread, reasons: MARKERS.filter(([re]) => re.test(`${row.name}\n${text}`)).map(([, why]) => why) });
}

async function scanFolder(list) {
  const all = [...list].filter(f => !f.name.startsWith('~$'));
  const files = all.filter(f => READABLE.includes(f.name.split('.').pop().toLowerCase()));
  if (!files.length) return toast('No PDF, PowerPoint, Word or text file in this folder.');
  const docs = await allDocs(), waiting = new Set((await loadWaiting()).map(w => w.name));
  const job = folderJob = { ignored: all.length - files.length, rows: [], status: '', own: 'none', shared: 'plan', showDone: false };
  job.rows = files.map(file => {
    const name = (file.webkitRelativePath || file.name).split('/').slice(file.webkitRelativePath ? 1 : 0).join('/');
    const done = !!doneIn(docs, file, name);
    return { file, name, done, waiting: waiting.has(name), reasons: [], checked: false, unread: false, public: false, include: !done };
  });
  render();
  const fresh = job.rows.filter(r => !r.done); // files already done are not read again
  for (const [i, row] of fresh.entries()) {
    if (folderJob !== job) return; // cancelled
    job.status = `Checking ${i + 1} of ${fresh.length} new files on this PC…`;
    const line = document.getElementById('scan');
    if (line) line.textContent = job.status; else render();
    await checkRow(row);
  }
  job.status = '';
  render();
}

function folderPanel(job) {
  const cancel = h('button', { className: 'btn ghost', onclick: () => { folderJob = null; render(); } }, 'Cancel');
  if (job.status) return h('section', { className: 'panel' }, h('h2', {}, '📁 Looking through your folder'), h('p', { id: 'scan' }, job.status), cancel);
  const summary = h('p', {});
  const count = () => {
    const picked = job.rows.filter(r => r.include);
    summary.textContent = `${picked.length} to import: ${picked.filter(r => !r.public).length} stay on this PC, ${picked.filter(r => r.public).length} marked public.`;
  };
  const engine = (key, label, options) => h('label', { className: 'field' }, h('b', {}, label),
    h('select', { onchange: e => job[key] = e.target.value }, options.map(([value, text]) => h('option', { value, selected: job[key] === value }, text))));
  const line = r => h('div', { className: 'file-row' },
    h('label', {}, h('input', { type: 'checkbox', checked: r.include, onchange: async e => {
      r.include = e.target.checked;
      if (r.include && !r.checked) { await checkRow(r); return render(); }
      count();
    } }), h('b', {}, r.name)),
    h('small', { className: r.reasons.length ? 'flag' : 'muted' }, [r.done && 'already done', r.waiting && 'was waiting for Claude', r.unread && 'could not be checked', r.reasons.join(', ') || (r.checked && !r.unread && 'no warning sign found')].filter(Boolean).join(' · ')),
    h('label', { className: 'pub' }, h('input', { type: 'checkbox', checked: r.public, disabled: r.unread || !r.checked, onchange: e => { r.public = e.target.checked; count(); } }), 'public'));
  const fresh = job.rows.filter(r => !r.done), done = job.rows.filter(r => r.done);
  count();
  return h('section', { className: 'panel' },
    h('h2', {}, '📁 Check before importing'),
    h('p', {}, h('b', {}, `${fresh.length} new, ${done.length} already done.`), ' Every file is treated as confidential. Tick “public” only for documents you may send outside: a file without a warning sign can still be confidential.'),
    job.ignored > 0 && h('p', { className: 'muted' }, `${job.ignored} other files (pictures, programs, old .doc…) are left out.`),
    fresh.length > 0 && h('div', { className: 'file-list' }, fresh.map(line)),
    done.length > 0 && h('details', { open: job.showDone, ontoggle: e => job.showDone = e.target.open }, h('summary', {}, `Already done (${done.length}): tick one only to make it again`), h('div', { className: 'file-list' }, done.map(line))),
    engine('own', 'Confidential files (stay on this PC)', [['none', 'No AI: fast, your own text'], ['local', 'AI on this PC: better, also reads scans, slower']]),
    engine('shared', 'Files you marked public', [['plan', 'Claude, your plan (sent to Anthropic)'], ['none', 'No AI'], ['local', 'AI on this PC']]),
    summary,
    h('p', { className: 'muted' }, 'Keep the app open. Files already done are never read again unless you tick them.'),
    h('div', { className: 'row' }, h('button', { className: 'btn', onclick: async () => {
      const queue = job.rows.filter(r => r.include).map(r => ({ file: r.file, name: r.name, mode: r.public ? job.shared : job.own, reasons: r.reasons }));
      if (!queue.length) return toast('Nothing new to import.');
      const skipped = job.rows.filter(r => r.done && !r.include).map(r => r.name);
      const blocked = await readiness();
      const stuck = queue.find(q => blocked[q.mode]);
      if (stuck) return toast(`${MODES[stuck.mode].name}: ${blocked[stuck.mode]}.`);
      const sent = queue.filter(q => q.mode === 'plan'), risky = sent.filter(q => q.reasons.length).length;
      if (sent.length && !confirm(`${sent.length} document(s) will be sent to Anthropic.${risky ? `\n\nWARNING: ${risky} of them show signs of being confidential.` : ''}\n\nThis cannot be undone. Continue?`)) return;
      folderJob = null;
      runQueue(queue, skipped);
    } }, '▶️ Start'), cancel));
}
