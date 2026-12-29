/* Screens, storage, folders and learning. All AI text is inserted as text, never as HTML. */
'use strict';

const $view = document.getElementById('view');
const settings = Object.assign(
  { model: 'claude-opus-5-6', research: true, language: 'auto', localModel: 'qwen3.6:35b-a3b' },
  JSON.parse(localStorage.getItem('fichette-settings') || '{}'));
if (settings.localModel === 'gemma3:12b') settings.localModel = 'qwen3.6:35b-a3b'; // the former default
const saveSettings = () => localStorage.setItem('fichette-settings', JSON.stringify(settings));

const MODES = {
  none: { icon: '⚡', name: 'No AI', tag: 'Your own text, reorganised', where: 'Stays on this PC' },
  local: { icon: '🔒', name: 'AI on this PC', tag: 'Rewritten and quizzed, confidential', where: 'Stays on this PC' },
  plan: { icon: '✨', name: 'Claude, your plan', tag: 'Automatic, no API key', where: 'Public documents only' },
  chatgpt: { icon: '💬', name: 'ChatGPT', tag: 'Your own app: send, then paste the answer', where: 'Public documents only' },
  online: { hidden: true, icon: '🌍', name: 'Claude online', tag: 'Richest, with web references', where: 'Public documents only' },
};
const modeOf = d => d.id === 'demo' ? 'demo' : d.engine === 'ChatGPT' ? 'chatgpt' : d.engine.startsWith('Claude, your plan') ? 'plan' : d.engine.startsWith('Claude') ? 'online' : d.engine.startsWith('No AI') ? 'none' : 'local';
const badge = mode => mode === 'demo'
  ? h('span', { className: 'badge demo' }, '✨ Example')
  : h('span', { className: `badge ${mode}` }, `${MODES[mode].icon} ${mode === 'none' ? 'Made without AI' : 'Made with ' + MODES[mode].name}`);

/* ---------- tiny DOM helper ---------- */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) k in el ? el[k] = v : el.setAttribute(k, v);
  }
  el.append(...kids.flat(2).filter(k => k != null && k !== false));
  return el;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'show';
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.className = '', 5000);
}

/* ---------- storage inside the browser ---------- */
const db = new Promise((resolve, reject) => {
  const r = indexedDB.open('fichette', 2);
  r.onupgradeneeded = () => {
    const have = r.result.objectStoreNames;
    if (!have.contains('docs')) r.result.createObjectStore('docs', { keyPath: 'id' });
    if (!have.contains('meta')) r.result.createObjectStore('meta');
    if (!have.contains('files')) r.result.createObjectStore('files', { keyPath: 'id' });
  };
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});
async function store(name, mode, run) {
  const t = (await db).transaction(name, mode);
  const req = run(t.objectStore(name));
  return new Promise((resolve, reject) => { t.oncomplete = () => resolve(req.result); t.onerror = () => reject(t.error); });
}
const allDocs = () => store('docs', 'readonly', s => s.getAll());
const getDoc = async id => id === 'demo' ? DEMO : store('docs', 'readonly', s => s.get(id));
const saveDoc = d => d.id === 'demo' ? null : store('docs', 'readwrite', s => s.put(d));
const getSource = id => store('files', 'readonly', s => s.get(id));
const saveSource = src => store('files', 'readwrite', s => s.put(src));

/* ---------- real folders on your disk ---------- */
const safeName = s => (s || 'untitled').replace(/[<>:"/\\|?*\x00-\x1f#%]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).replace(/[. ]+$/, '') || 'untitled';

async function chooseFolder() {
  if (!window.showDirectoryPicker) return toast('This browser cannot write folders. Open the app in Edge or Chrome.');
  try {
    const dir = await showDirectoryPicker({ mode: 'readwrite' });
    await store('meta', 'readwrite', s => s.put(dir, 'folder'));
    toast(`New documents will be saved in “${dir.name}”.`);
    render();
  } catch (e) { if (e.name !== 'AbortError') toast(e.message); }
}
const libraryFolder = () => store('meta', 'readonly', s => s.get('folder'));

async function writeFile(dir, name, data) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(data); await w.close();
}

const sourceList = (d, ids) => ids.map(i => d.sources.find(s => s.id === i)).filter(Boolean);

function ficheMarkdown(d, f, source, readable) {
  const part = (title, text) => text ? [`## ${title}`, text] : [];
  const { pages } = pagesFor(f, source);
  const links = readable ? pages.map(n => `[${unitOf(d.fileName)} ${n}](<../Source/${readable}${isPdfName(readable) ? '#page=' + n : ''}>)`).join(' · ') : '';
  return [`# ${f.emoji} ${f.title}`, `> ${f.essence}`, ...part('Read in the source', links), ...part('Key points', f.key_points.map(k => `- ${k}`).join('\n')),
    ...part('Explanation (from the document)', f.explanation), ...part('Going further', f.going_further),
    ...part('Example', f.example), ...part('Remember', f.remember),
    ...part('References', sourceList(d, f.source_ids).map(s => `- [${s.title}](${s.url})`).join('\n'))].join('\n\n');
}
function mindmapMarkdown(m) {
  return `# ${m.center}\n\n` + m.branches.map(b => `## ${b.label}\n` + b.children.map(c => `- ${c.label}\n` + c.children.map(x => `  - ${x}\n`).join('')).join('')).join('\n');
}
function ankiText(d) {
  const clean = s => String(s).replace(/[\t\r\n]+/g, ' ');
  return '#separator:tab\n#html:false\n' + d.flashcards.map(c => `${clean(c.question)}\t${clean(c.answer)}`).join('\n');
}

/* Creates <library>/<document>/ with Summary, Source, Mind maps, Cards and Quiz. */
async function exportToFolder(d) {
  const root = await libraryFolder();
  if (!root) return false;
  if (await root.requestPermission({ mode: 'readwrite' }) !== 'granted') return false;
  const dir = await root.getDirectoryHandle(`${safeName(d.title)} (${d.id.slice(-4)})`, { create: true });
  await writeFile(dir, 'Summary.md', `# ${d.emoji} ${d.title}\n\nSource file: ${d.fileName}\nMade with: ${d.engine}\n\n${d.summary}\n\n${d.takeaways.map(t => `- ${t}`).join('\n')}\n`);
  const source = await getSource(d.id);
  let readable = null;
  if (source?.file) {
    const folder = await dir.getDirectoryHandle('Source', { create: true });
    const stem = safeName(d.fileName.replace(/\.[^.]+$/, '')), ext = d.fileName.split('.').pop().toLowerCase();
    await writeFile(folder, `${stem}.${ext}`, source.file);
    readable = `${stem}.${ext}`;
    if (source.pdf && ext !== 'pdf') { readable = `${stem}.pdf`; await writeFile(folder, readable, source.pdf); }
  }
  const maps = await dir.getDirectoryHandle('Mind maps', { create: true });
  await writeFile(maps, 'Mind map.md', mindmapMarkdown(d.mindmap));
  await writeFile(maps, 'Mind map.svg', new XMLSerializer().serializeToString(mindmapSvg(d.mindmap)));
  const fiches = await dir.getDirectoryHandle('Cards', { create: true });
  for (const [i, f] of d.fiches.entries()) await writeFile(fiches, `${String(i + 1).padStart(2, '0')} ${safeName(f.title)}.md`, ficheMarkdown(d, f, source, readable));
  const quiz = await dir.getDirectoryHandle('Quiz', { create: true });
  await writeFile(quiz, 'Anki import.txt', ankiText(d));
  await writeFile(quiz, 'Quiz.md', d.quiz.map((q, i) => `${i + 1}. ${q.question}\n${q.choices.map((c, j) => `   - [${j === q.correct_index ? 'x' : ' '}] ${c}`).join('\n')}\n   ${q.why}`).join('\n\n'));
  return true;
}

/* ---------- mind map drawing ---------- */
const COLORS = ['#6c4ee6', '#e8590c', '#0c8599', '#c2255c', '#2b8a3e', '#1c6dd0', '#a66a00'];

function svg(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
function wrap(text, max = 24) {
  const lines = [''];
  for (const word of String(text).split(/\s+/)) {
    const cur = lines[lines.length - 1];
    if (cur && (cur + ' ' + word).length > max) lines.push(word);
    else lines[lines.length - 1] = cur ? cur + ' ' + word : word;
  }
  return lines;
}
function mindmapSvg(m) {
  const COL = 230, W = 190, GAP = 12;
  const make = (label, kids, color) => {
    const lines = wrap(label);
    const n = { lines, color, kids, bh: lines.length * 16 + 18 };
    n.h = Math.max(n.bh, kids.reduce((s, k) => s + k.h + GAP, -GAP));
    return n;
  };
  const branches = m.branches.map((b, i) => {
    const c = COLORS[i % COLORS.length];
    return make(b.label, b.children.map(x => make(x.label, x.children.map(y => make(y, [], c)), c)), c);
  });
  // Split the branches so both sides are about the same height.
  const sides = [[], []], heights = [0, 0];
  for (const b of branches) { const s = heights[0] <= heights[1] ? 0 : 1; sides[s].push(b); heights[s] += b.h + 2 * GAP; }
  const depth = m.branches.some(b => b.children.some(c => c.children.length)) ? 3 : 2;
  const height = Math.max(...heights, 80) + 60, width = COL * (2 * depth) + W + 30, cx = width / 2, cy = height / 2;
  const links = [], nodes = [];
  const box = (x, y, n, fill, stroke, textColor, bold) => {
    nodes.push(svg('rect', { x: x - W / 2, y: y - n.bh / 2, width: W, height: n.bh, rx: 16, fill, stroke, 'stroke-width': 2 }));
    n.lines.forEach((line, i) => nodes.push(svg('text', { x, y: y - (n.lines.length - 1) * 8 + i * 16 + 4, 'text-anchor': 'middle', fill: textColor, 'font-size': 13, 'font-family': 'Segoe UI, sans-serif', 'font-weight': bold ? 700 : 400 }, line)));
  };
  const place = (n, level, dir, top, px, py) => {
    const x = cx + dir * level * COL, y = top + n.h / 2;
    const x1 = px + dir * W / 2, x2 = x - dir * W / 2, mid = (x1 + x2) / 2;
    links.push(svg('path', { d: `M${x1} ${py} C${mid} ${py} ${mid} ${y} ${x2} ${y}`, fill: 'none', stroke: n.color, 'stroke-width': level === 1 ? 4 : 2, opacity: 0.75 }));
    box(x, y, n, level === 1 ? n.color : '#fff', n.color, level === 1 ? '#fff' : '#1f1a3d', level === 1);
    let t = top + (n.h - n.kids.reduce((s, k) => s + k.h + GAP, -GAP)) / 2;
    for (const k of n.kids) { place(k, level + 1, dir, t, x, y); t += k.h + GAP; }
  };
  sides.forEach((side, i) => {
    let top = cy - (heights[i] - 2 * GAP) / 2;
    for (const b of side) { place(b, 1, i ? -1 : 1, top, cx, cy); top += b.h + 2 * GAP; }
  });
  const center = make(m.center, [], '#1f1a3d');
  box(cx, cy, center, '#1f1a3d', '#1f1a3d', '#fff', true);
  return svg('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${width} ${height}`, width, height }, ...links, ...nodes);
}

/* ---------- spaced repetition ---------- */
const DAY = 864e5;
const INTERVALS = [0, 1, 3, 7, 16, 35, 90];
const isDue = (d, i) => (d.progress[i]?.due || 0) <= Date.now();
const mastery = d => d.flashcards.length ? Math.round(100 * d.flashcards.filter((_, i) => (d.progress[i]?.box || 0) >= 2).length / d.flashcards.length) : 0;
function grade(d, i, level) { // 0 forgot, 1 hard, 2 got it
  const box = d.progress[i]?.box || 0;
  const next = level === 0 ? 0 : level === 1 ? Math.max(1, box) : Math.min(INTERVALS.length - 1, box + 1);
  d.progress[i] = { box: next, due: Date.now() + INTERVALS[next] * DAY };
  saveDoc(d);
}

/* ---------- screens ---------- */
let route = { page: 'library' };
let busy = null; // { name, mode, step, phase, started }
let chosen = [];
let report = null; // what happened during the last import

function go(page, extra = {}) { closeReader(); route = { page, ...extra }; render(); window.scrollTo(0, 0); }
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));

let renders = 0;
async function render() {
  const current = route, turn = ++renders;
  const nodes = current.page === 'settings' ? await settingsView()
    : current.page === 'doc' ? await docView()
    : await libraryView();
  if (turn === renders) $view.replaceChildren(...nodes.flat().filter(Boolean));
}

/* ---------- import ---------- */
const PHASES = ['Read the file', 'Keep the source', 'Write the cards', 'Save'];

function elapsed() {
  const s = Math.round((Date.now() - busy.started) / 1000);
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
function refreshJob() {
  const pill = document.getElementById('job');
  pill.hidden = !busy;
  if (!busy) return;
  pill.textContent = `${MODES[busy.mode].icon} Working… ${elapsed()}`;
  const step = document.getElementById('step'), time = document.getElementById('time');
  if (step) step.textContent = busy.step;
  if (time) time.textContent = elapsed();
}
setInterval(refreshJob, 1000);

function workingPanel() {
  return h('section', { className: 'panel working' },
    h('div', { className: 'owl' }, '🦉'),
    badge(busy.mode),
    h('h2', {}, busy.name),
    h('ol', { className: 'phases' }, PHASES.map((p, i) => h('li', { className: i < busy.phase ? 'done' : i === busy.phase ? 'now' : '' }, p))),
    h('p', { id: 'step' }, busy.step),
    h('p', { className: 'muted' }, 'Running for ', h('span', { id: 'time' }, elapsed()), '. ',
      busy.mode === 'local' ? 'The AI on this laptop is slow: a few minutes for a few slides, hours for very large decks. ' : '',
      'You can keep reading other documents, but do not close or reload this tab.'),
    h('button', { className: 'btn ghost', onclick: () => jobAbort.abort() }, '⏹ Stop'));
}

async function readiness() {
  let models = null;
  try { models = await localModels(); } catch { /* not running */ }
  const plan = await planStatus();
  return {
    none: null,
    local: !models ? 'Ollama is not running' : !models.includes(settings.localModel) ? `Model ${settings.localModel} is not installed` : null,
    plan: !onThisPC() ? 'Only on your laptop' : !plan.installed ? 'The helper is not running' : !plan.signedIn ? 'Claude Code is not signed in' : null,
  };
}

async function importPanel(folder) {
  if (busy) return workingPanel();
  if (folderJob) return folderPanel(folderJob);
  const pending = await store('meta', 'readonly', s => s.get('chatgpt'));
  if (pending) return chatgptPanel(pending);
  const input = h('input', { type: 'file', accept: '.pdf,.pptx,.ppt,.docx,.txt,.md', multiple: true, hidden: true, onchange: () => { chosen = [...input.files]; render(); } });
  const drop = h('label', { className: chosen.length ? 'drop small' : 'drop' }, input, h('span', { className: 'drop-icon' }, '📥'),
    h('span', {}, h('b', {}, chosen.length ? chosen.map(f => f.name).join(', ') : 'Drop a PDF, PowerPoint, Word or text file here'),
      h('small', {}, chosen.length ? 'Click to choose different files' : 'or click to browse')));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); chosen = [...e.dataTransfer.files]; render(); });

  const blocked = await readiness();
  const cards = Object.entries(MODES).filter(([, m]) => !m.hidden).map(([mode, m]) => h('button', {
    className: `mode ${mode}`,
    onclick: () => {
      if (blocked[mode] && mode === 'plan') return toast(`: ${blocked[mode]}.`);
      if (blocked[mode]) { toast(`${m.name}: ${blocked[mode]}. See Settings.`); return go('settings'); }
      if (!chosen.length) return toast('First choose a file above, then pick how to process it.');
      mode === 'chatgpt' ? prepareChatgpt() : importFiles(mode);
    },
  },
    h('span', { className: 'mode-icon' }, m.icon), h('b', {}, m.name), h('span', {}, m.tag), h('small', {}, m.where),
    h('em', { className: blocked[mode] ? 'state off' : 'state ok' }, blocked[mode] ? `⛔ ${blocked[mode]}` : '✓ Ready')));

  return h('section', { className: 'panel' },
    h('h3', { className: 'step' }, h('i', {}, '1'), 'Choose your document'), drop,
    h('p', { className: 'folder' }, h('label', { className: 'btn ghost' }, '📁 Import a whole folder', h('input', { type: 'file', webkitdirectory: true, multiple: true, hidden: true, onchange: e => scanFolder(e.target.files) }))),
    h('h3', { className: 'step' }, h('i', {}, '2'), 'Choose how to make the cards'), h('div', { className: 'modes' }, cards),
    h('p', { className: 'folder' }, folder ? `📂 Folders are saved in “${folder.name}” ` : '📂 Also save each document as a folder on your PC: ',
      h('button', { className: 'link', onclick: chooseFolder }, folder ? 'change' : 'choose where')));
}

/* A file is "done" if the library already has it: same name, and same size when we know it. */
const baseName = name => name.split('/').pop().toLowerCase();
const doneIn = (docs, file, name) => docs.find(d => baseName(d.fileName) === baseName(name) && (!d.fileSize || d.fileSize === file.size));
const CLAUDE_LIMIT = /(hit|reached) your [^·.]*limit|usage limit|rate.?limit/i;
const SCANNED = /no readable text/i;
const saveWaiting = items => store('meta', 'readwrite', s => items.length ? s.put({ items }, 'waiting') : s.delete('waiting'));
const loadWaiting = async () => (await store('meta', 'readonly', s => s.get('waiting')))?.items || [];

async function importFiles(mode) { // 'none', 'local' or 'plan'
  const files = chosen; chosen = [];
  const docs = await allDocs(), queue = [], skipped = [];
  for (const file of files) {
    if (!doneIn(docs, file, file.name) || confirm(`“${file.name}” is already in your library.\n\nOK: make it again. Cancel: skip it.`)) queue.push({ file, name: file.name, mode });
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
      if (!pdf && ext.startsWith('ppt')) {
        onStep('PowerPoint is preparing the slide pictures');
        try { pdf = await slidesToPdf(file, jobAbort.signal); }
        catch (e) { jobAbort.signal.throwIfAborted(); console.warn(e); }
      }
      busy.phase = 2; render();
      const result = mode === 'plan' ? await generatePlan(doc, file.name, settings, settings.language, onStep)
        : mode === 'local' ? await generateLocal(doc, settings, settings.language, onStep)
        : generateWithoutAI(doc, file.name);
      busy.phase = 3; render();
      const saved = { ...result, id: `d${Date.now()}`, fileName: name, fileSize: file.size, created: Date.now(), confidential: mode !== 'plan', progress: {} };
      await saveSource({ id: saved.id, file, pdf, pageTexts: splitPages(doc.text) });
      await saveDoc(saved);
      const entry = { id: saved.id, name, mode };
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
/* ---------- ChatGPT: send the question from your app, paste the answer back ---------- */
async function prepareChatgpt() {
  const [file] = chosen;
  if (chosen.length > 1) toast('ChatGPT takes one document at a time: starting with the first.');
  if (file.name.toLowerCase().endsWith('.ppt')) return toast('Save this old .ppt as .pptx or PDF first.');
  let text = '';
  try { text = (await readDocument(file, false, () => {})).text; }
  catch (e) { if (!/no readable text/i.test(e.message)) return toast(e.message); }
  const pending = { name: file.name, file, pageTexts: splitPages(text), ...chatgptPrompt(file.name, text, settings.language) };
  await store('meta', 'readwrite', s => s.put(pending, 'chatgpt'));   // kept while you are away in the ChatGPT app
  chosen = []; render();
}
const forgetChatgpt = () => store('meta', 'readwrite', s => s.delete('chatgpt'));

async function copyPrompt(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function chatgptPanel(p) {
  const share = { text: p.prompt };
  if (p.attach && navigator.canShare?.({ files: [p.file] })) share.files = [p.file];
  const question = h('textarea', { rows: 4, readOnly: true, value: p.prompt, 'aria-label': 'Question for ChatGPT' });
  const answer = h('textarea', { rows: 6, placeholder: 'Paste ChatGPT’s whole answer here', 'aria-label': 'Answer from ChatGPT' });
  const failed = h('p', { className: 'why', hidden: true });
  const copy = async () => { const ok = await copyPrompt(p.prompt); if (!ok) question.select(); toast(ok ? 'Question copied.' : 'Copy the selected text yourself.'); };
  return h('section', { className: 'panel chatgpt' },
    badge('chatgpt'), h('h2', {}, p.name),
    h('h3', { className: 'step' }, h('i', {}, '1'), 'Send the question to ChatGPT'),
    p.attach && h('p', {}, h('b', {}, 'Attach your file in ChatGPT too'), ' (this document is too long, or has no readable text).'),
    h('div', { className: 'row' },
      navigator.share && h('button', { className: 'btn', onclick: async () => { await copyPrompt(p.prompt); try { await navigator.share(share); } catch (e) { if (e.name !== 'AbortError') toast('Sharing failed. Use “Copy and open ChatGPT”.'); } } }, '📤 Share to the ChatGPT app'),
      h('button', { className: 'btn ghost', onclick: () => { copy(); window.open('https://chatgpt.com/', '_blank', 'noopener'); } }, '📋 Copy and open ChatGPT')),
    h('p', { className: 'muted' }, 'In ChatGPT: paste if the box is empty (long press, then Paste), and send.'),
    h('details', {}, h('summary', {}, 'See the question'), question, h('button', { className: 'link', onclick: copy }, 'Copy it again')),
    h('h3', { className: 'step' }, h('i', {}, '2'), 'Copy its answer and paste it here'),
    answer, failed,
    h('div', { className: 'row' },
      h('button', { className: 'btn', onclick: async () => {
        let result;
        try { result = readChatgptAnswer(answer.value); }
        catch (e) { failed.textContent = e.message; failed.hidden = false; return; }
        const saved = { ...result, id: `d${Date.now()}`, fileName: p.name, created: Date.now(), confidential: false, progress: {} };
        await saveSource({ id: saved.id, file: p.file, pdf: p.name.toLowerCase().endsWith('.pdf') ? p.file : null, pageTexts: p.pageTexts });
        await saveDoc(saved); await forgetChatgpt();
        toast('Your cards are ready! 🎉'); go('doc', { id: saved.id, tab: 'summary' });
      } }, '✨ Make my cards'),
      h('button', { className: 'btn ghost', onclick: async () => { await forgetChatgpt(); render(); } }, 'Cancel')));
}

/* ---------- a whole folder: sorted on this PC, confidential unless you say otherwise ---------- */
const READABLE = ['pdf', 'pptx', 'ppt', 'docx', 'txt', 'md'];
const MARKERS = [
  [/confidenti(al|el)/i, 'says confidential'],
  [/proprietary|propri[ée]t[ée] (de|exclusive|industrielle|intellectuelle)/i, 'says it is company property'],
  [/diffusion (restreinte|limit[ée]e)|usage interne|internal use|restricted|do not (copy|distribute)/i, 'restricted circulation'],
  [/ne (peu(t|vent)|doi(t|vent))[^.]{0,60}(communiqu|reproduit|copi[ée]|divulgu)/i, 'forbids sharing'],
  [/\b(ITAR|export control|NDA)\b/i, 'export or secrecy clause'],
  [/safran|snecma|turbomeca|\bLEAP[- ]?1|\bCFM ?56/i, 'company or engine names'],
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
/* ---------- categories: the folder a document came from, or your own choice ---------- */
function categoryOf(d) {
  if (d.category) return d.category;
  if (d.id === 'demo') return 'Example';
  const parts = d.fileName.split('/');
  if (parts.length < 2) return 'General';
  const name = parts[0].replace(/^\d+\s*[._-]\s*/, '').replace(/[_-]+/g, ' ').replace(/\s*&\s*/g, ' & ')
    .replace(/(\p{Ll})(\p{Lu}\p{Ll})/gu, '$1 $2').trim();
  return name || 'General';
}
let shownCategory = '';

/* ---------- library ---------- */
async function libraryView() {
  const [docs, folder] = await Promise.all([allDocs(), libraryFolder()]);
  const list = [...docs.sort((a, b) => b.created - a.created), DEMO];
  const due = docs.reduce((n, d) => n + d.flashcards.filter((_, k) => isDue(d, k)).length, 0);
  const stat = (n, label) => h('div', { className: 'stat' }, h('b', {}, n), h('span', {}, label));
  const tiles = list.map((d, i) => h('button', { className: 'book', style: `--c:${COLORS[i % COLORS.length]}`, onclick: () => go('doc', { id: d.id, tab: 'summary' }) },
    h('span', { className: 'cover' }, h('span', {}, d.emoji)),
    h('span', { className: 'book-body' },
      badge(modeOf(d)),
      h('span', { className: 'category' }, categoryOf(d)),
      h('b', {}, d.title),
      h('small', {}, d.id === 'demo' ? 'Built-in example' : `${d.fileName} · ${new Date(d.created).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`),
      h('span', { className: 'counts' }, `${d.fiches.length} cards · ${d.flashcards.length} flashcards · ${d.quiz.length} quiz`),
      h('span', { className: 'meter' }, h('i', { style: `width:${mastery(d)}%` })),
      h('small', {}, `${mastery(d)}% mastered`))));
  return [
    h('section', { className: 'hero' },
      h('div', {}, h('h1', {}, 'Learn something today'), h('p', {}, 'Turn your documents into cards, mind maps and quizzes, and always keep the source one click away.')),
      h('div', { className: 'stats' }, stat(docs.length, 'documents'), stat(docs.reduce((n, d) => n + d.fiches.length, 0), 'cards'), stat(due, 'flashcards to review'))),
    busy ? null : reportPanel(await loadWaiting()),
    await importPanel(folder),
    h('h2', { className: 'section-title' }, 'My library'),
    shelves(list, tiles),
    syncPanel(),
    backupButtons(),
  ];
}

/* The shelf, grouped by category, with a filter and a search. */
function shelves(list, tiles) {
  const names = [...new Set(list.map(categoryOf))].sort((a, b) => (a === 'Example') - (b === 'Example') || a.localeCompare(b));
  if (!names.includes(shownCategory)) shownCategory = '';
  let query = '';
  const groups = names.map(name => {
    const ids = list.map((d, i) => categoryOf(d) === name ? i : -1).filter(i => i >= 0);
    const title = h('h3', { className: 'category-title' }, name, h('small', {}, ids.length));
    return { name, ids, el: h('section', {}, title, h('div', { className: 'shelf' }, ids.map(i => tiles[i]))) };
  });
  const chips = ['', ...names].map(name => h('button', { className: 'chip', onclick: () => { shownCategory = name; apply(); } },
    name ? `${name} (${list.filter(d => categoryOf(d) === name).length})` : `All (${list.length})`));
  function apply() {
    chips.forEach((c, i) => c.classList.toggle('on', ['', ...names][i] === shownCategory));
    for (const g of groups) {
      for (const i of g.ids) tiles[i].hidden = query && ![list[i].title, list[i].fileName, ...list[i].fiches.map(f => f.title)].join(' ').toLowerCase().includes(query);
      g.el.hidden = (shownCategory && g.name !== shownCategory) || g.ids.every(i => tiles[i].hidden);
    }
  }
  apply();
  return h('div', {},
    h('input', { type: 'search', className: 'search', placeholder: 'Search a document or a topic…', 'aria-label': 'Search the library', oninput: e => { query = e.target.value.trim().toLowerCase(); apply(); } }),
    h('div', { className: 'topics' }, chips),
    groups.map(g => g.el));
}

/* ---------- one document ---------- */
async function docView() {
  const d = await getDoc(route.id);
  if (!d) { go('library'); return []; }
  const source = d.id === 'demo' ? null : await getSource(d.id);
  const tab = (id, icon, label) => h('button', { className: route.tab === id ? 'tab on' : 'tab', onclick: () => go('doc', { id: d.id, tab: id }) }, h('span', {}, icon), label);
  const body = { summary: summaryTab, map: mapTab, fiches: fichesTab, cards: cardsTab, quiz: quizTab }[route.tab](d, source);
  return [
    h('button', { className: 'link back', onclick: () => go('library') }, '← My library'),
    h('section', { className: 'title-block' },
      h('span', { className: 'title-emoji' }, d.emoji),
      h('div', {}, badge(modeOf(d)), h('h1', {}, d.title),
        h('p', { className: 'muted' }, `${d.fileName} · ${d.engine}${d.cost ? ` · about $${d.cost.toFixed(2)} of tokens` : ''}`),
        d.id !== 'demo' && h('p', {}, 'Category: ', h('b', {}, categoryOf(d)), ' ', h('button', { className: 'link', onclick: async () => {
          const name = prompt('Category for this document:', categoryOf(d));
          if (name === null) return;
          d.category = name.trim(); d.categoryAt = Date.now(); await saveDoc(d); render();
        } }, 'change')))),
    d.id !== 'demo' && !source && attachNotice(d),
    h('div', { className: 'tabs' }, tab('summary', '📝', 'Summary'), tab('map', '🗺️', 'Mind map'), tab('fiches', '🃏', 'Cards'), tab('cards', '🔁', 'Flashcards'), tab('quiz', '🎮', 'Quiz')),
    body,
  ];
}

/* Documents imported before the source was kept: attach the file, without running the AI again. */
function attachNotice(d) {
  const input = h('input', { type: 'file', accept: '.pdf,.pptx,.ppt', hidden: true, onchange: async () => {
    const file = input.files[0];
    if (!file) return;
    toast('Reading the file…');
    try {
      let pdf = isPdfName(file.name) ? file : null;
      try { pdf ||= await slidesToPdf(file); } catch (e) { console.warn(e); }
      const text = await readDocument(isPdfName(file.name) || !/\.ppt$/i.test(file.name) ? file : new File([pdf], 'deck.pdf'), false);
      await saveSource({ id: d.id, file, pdf, pageTexts: splitPages(text.text) });
      toast('Source attached.'); render();
    } catch (e) { toast(e.message); }
  } });
  return h('p', { className: 'notice' }, 'The original file of this document was not kept. ',
    h('label', { className: 'link' }, `Attach ${d.fileName}`, input), ' to read the source beside your cards.');
}

function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function summaryTab(d, source) {
  return h('section', { className: 'panel' },
    h('p', { className: 'lead' }, d.summary),
    h('h3', {}, 'What to take away'), h('ol', { className: 'takeaways' }, d.takeaways.map(t => h('li', {}, t))),
    h('div', { className: 'row' },
      h('button', { className: 'btn', onclick: () => go('doc', { id: d.id, tab: 'fiches' }) }, '🃏 Read the cards'),
      source && h('button', { className: 'btn ghost', onclick: () => showSource(d, source, 1) }, '📖 Read the original'),
      d.id !== 'demo' && h('button', { className: 'btn ghost', onclick: async () => {
        try { toast(await exportToFolder(d) ? 'Folder updated.' : 'Choose a library folder first (on My library).'); }
        catch (e) { toast(e.message); }
      } }, '📂 Save folder again'),
      d.id !== 'demo' && h('button', { className: 'btn ghost', onclick: async () => {
        if (!confirm(`Remove “${d.title}” from the app? The folder on your disk is kept.`)) return;
        await setMeta('removed', [...await getMeta('removed', []), d.id]);   // so sync does not bring it back
        await store('files', 'readwrite', s => s.delete(d.id));
        await store('docs', 'readwrite', s => s.delete(d.id)); go('library');
      } }, '🗑️ Remove from app')));
}

function mapTab(d) {
  const drawing = mindmapSvg(d.mindmap);
  const w = Number(drawing.getAttribute('width')), ht = Number(drawing.getAttribute('height'));
  let zoom = 0.75;
  const apply = () => { drawing.setAttribute('width', w * zoom); drawing.setAttribute('height', ht * zoom); };
  apply();
  const box = h('div', { className: 'map' }, drawing);
  requestAnimationFrame(() => { // fit the map to the window, without making the text tiny
    zoom = Math.max(0.55, Math.min(1.1, (box.clientWidth - 8) / w));
    apply();
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
  });
  return [h('div', { className: 'row end' },
    h('button', { className: 'icon', 'aria-label': 'Zoom out', onclick: () => { zoom = Math.max(0.3, zoom - 0.15); apply(); } }, '−'),
    h('button', { className: 'icon', 'aria-label': 'Zoom in', onclick: () => { zoom = Math.min(2, zoom + 0.15); apply(); } }, '+')), box];
}

function fichesTab(d, source) {
  const mode = modeOf(d);
  const section = (kind, title, text) => text && h('div', { className: `section ${kind}` }, h('h4', {}, title), h('p', {}, text));
  const cards = d.fiches.map((f, i) => {
    const { pages, guessed } = source ? pagesFor(f, source) : { pages: [] };
    const refs = sourceList(d, f.source_ids);
    return h('article', { className: 'fiche', id: `fiche-${i}`, style: `--c:${COLORS[i % COLORS.length]}` },
      h('header', {},
        h('span', { className: 'fiche-emoji' }, f.emoji),
        h('div', {}, h('small', {}, `Card ${i + 1} of ${d.fiches.length} · ${mode === 'demo' ? 'Example' : MODES[mode].icon + ' ' + MODES[mode].name}`), h('h2', {}, f.title))),
      h('div', { className: 'fiche-body' },
        h('p', { className: 'essence' }, f.essence),
        h('ul', {}, f.key_points.map(k => h('li', {}, k))),
        scheme(f.diagram),
        illustrations(d, source, pages),
        f.remember && h('p', { className: 'remember' }, h('b', {}, 'Remember '), f.remember),
        (f.explanation || f.going_further || f.example || refs.length > 0) && h('details', {}, h('summary', {}, 'Read more'),
          section('doc', mode === 'none' ? 'Full text from the document' : 'From the document', f.explanation),
          section('further', d.sources.length ? 'Going further' : 'Going further · AI knowledge, not checked', f.going_further),
          section('example', 'Example', f.example),
          refs.length > 0 && h('div', { className: 'section' }, h('h4', {}, 'References'), h('ul', {}, refs.map(s =>
            h('li', {}, /^https?:\/\//.test(s.url) ? h('a', { href: s.url, target: '_blank', rel: 'noreferrer noopener' }, s.title) : s.title)))))),
      pages.length > 0 && h('footer', {},
        h('span', {}, guessed ? '📖 Probably here:' : '📖 Read in the source:'),
        pages.slice(0, 8).map(n => h('button', { className: 'chip', onclick: () => showSource(d, source, n, pages) }, `${unitOf(d.fileName)} ${n}`))));
  });
  const jump = h('nav', { className: 'topics', 'aria-label': 'Topics' }, d.fiches.map((f, i) =>
    h('button', { className: 'chip', onclick: () => cards[i].scrollIntoView({ behavior: 'smooth', block: 'start' }) }, `${f.emoji} ${f.title}`)));
  return [jump, h('div', { className: 'fiches' }, cards)];
}

const shuffled = list => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
const inDays = n => n === 0 ? 'again now' : n === 1 ? 'tomorrow' : `in ${n} days`;

function cardsTab(d) {
  const area = h('div', { className: 'study' });
  let queue, total, done, practice;
  const start = all => {
    practice = all;
    queue = shuffled(d.flashcards.map((_, i) => i).filter(i => all || isDue(d, i)));
    total = queue.length; done = 0;
    next();
  };
  const next = () => {
    if (!queue.length) {
      area.replaceChildren(h('div', { className: 'panel center' }, h('div', { className: 'owl' }, '🏆'),
        h('h2', {}, total ? 'Session complete!' : 'Nothing to review right now'),
        h('p', {}, 'Cards come back when it is time to remember them.'),
        d.flashcards.length > 0 && h('button', { className: 'btn', onclick: () => start(true) }, `🔀 Practise all ${d.flashcards.length} anyway`)));
      return;
    }
    const i = queue[0], c = d.flashcards[i], box = d.progress[i]?.box || 0;
    const wait = [0, INTERVALS[Math.max(1, box)], INTERVALS[Math.min(INTERVALS.length - 1, box + 1)]];
    const answer = h('div', { hidden: true }, h('hr'), h('p', { className: 'answer' }, c.answer),
      h('div', { className: 'row' }, [['😵 Forgot', 'red'], ['🤔 Hard', 'amber'], ['😎 Got it', 'green']].map(([label, color], level) =>
        h('button', { className: `btn ${color}`, onclick: () => {
          // Practising ahead of time never pushes a card further away, but forgetting it still counts.
          if (!practice || level === 0 || isDue(d, i)) grade(d, i, level);
          queue.shift();
          if (level === 0) queue.splice(Math.min(queue.length, 3 + Math.floor(Math.random() * 3)), 0, i); // back after a few others
          else done++;
          next();
        } }, label, !practice && h('small', { className: 'when' }, inDays(wait[level]))))));
    const show = h('button', { className: 'btn', onclick: () => { answer.hidden = false; show.hidden = true; } }, 'Show answer');
    area.replaceChildren(h('progress', { value: done, max: total }),
      h('div', { className: 'card' }, h('small', {}, `${c.topic} · ${queue.length} left`), h('p', { className: 'question' }, c.question), show, answer));
  };
  start(false);
  return [area, h('div', { className: 'row' },
    h('button', { className: 'btn ghost', onclick: () => download(`${safeName(d.title)} - Anki.txt`, ankiText(d)) }, '⬇️ Export for Anki'))];
}

/* Without written questions, build them from the flashcards: the right answer among other cards' answers. */
function quizQuestions(d) {
  if (d.quiz.length) return d.quiz;
  const answers = [...new Set(d.flashcards.map(c => c.answer))];
  if (answers.length < 4) return [];
  return d.flashcards.map(c => ({ question: c.question, why: '', correct_index: 0,
    choices: [c.answer, ...shuffle(answers.filter(a => a !== c.answer)).slice(0, 3)] }));
}

const ROUND = 10;
function quizTab(d) {
  const questions = quizQuestions(d);
  if (!questions.length) return h('p', { className: 'panel' }, 'Not enough questions in this document for a quiz. Flashcards still work, or import it again with an AI mode.');
  const area = h('div', { className: 'study' });
  d.quizStats ||= {};
  let round, i, score, mistakes;
  // Missed questions come first, then the ones seen least; ties are random.
  const pick = () => shuffled(questions.map((_, n) => n))
    .sort((a, b) => (d.quizStats[b]?.missed || 0) - (d.quizStats[a]?.missed || 0) || (d.quizStats[a]?.seen || 0) - (d.quizStats[b]?.seen || 0))
    .slice(0, ROUND);
  const start = list => { round = shuffled(list); i = 0; score = 0; mistakes = []; next(); };
  const next = () => {
    if (i >= round.length) {
      area.replaceChildren(h('div', { className: 'panel center' }, h('div', { className: 'owl' }, score / round.length >= 0.7 ? '🎉' : '💪'),
        h('h2', {}, `${score} / ${round.length}`),
        h('div', { className: 'row' },
          h('button', { className: 'btn', onclick: () => start(pick()) }, '🔀 New round'),
          mistakes.length > 0 && h('button', { className: 'btn ghost', onclick: () => start(mistakes) }, `🎯 Retry my ${mistakes.length} mistake${mistakes.length > 1 ? 's' : ''}`))),
        mistakes.map(n => h('div', { className: 'card' }, h('p', { className: 'question' }, questions[n].question),
          h('p', {}, '✅ ', questions[n].choices[questions[n].correct_index]), h('p', { className: 'muted' }, questions[n].why))));
      return;
    }
    const n = round[i], q = questions[n];
    const why = h('p', { className: 'why', hidden: true });
    const forward = h('button', { className: 'btn', hidden: true, onclick: () => { i++; next(); } }, 'Next →');
    const order = shuffled(q.choices.map((_, j) => j));
    const buttons = order.map((j, at) => h('button', { className: 'choice', onclick: () => {
      buttons.forEach(b => b.disabled = true);
      const ok = j === q.correct_index;
      if (ok) score++; else { buttons[at].classList.add('wrong'); mistakes.push(n); }
      buttons[order.indexOf(q.correct_index)]?.classList.add('right');
      why.textContent = `${ok ? '✅ Correct! ' : '❌ Not quite. '}${q.why}`;
      why.hidden = forward.hidden = false;
      d.quizStats[n] = { seen: (d.quizStats[n]?.seen || 0) + 1, missed: ok ? 0 : 1 };
      saveDoc(d);
    } }, h('i', {}, 'ABCDEF'[at]), q.choices[j]));
    area.replaceChildren(h('progress', { value: i, max: round.length }),
      h('div', { className: 'card' }, h('small', {}, `Question ${i + 1} of ${round.length}`), h('p', { className: 'question' }, q.question), buttons, why, forward));
  };
  start(pick());
  return area;
}
async function settingsView() {
  let local = null;
  try { local = await localModels(); } catch { /* not running */ }
  const field = (label, control, help) => h('label', { className: 'field' }, h('b', {}, label), control, help && h('small', {}, help));
  const select = (key, options) => h('select', { onchange: e => { settings[key] = e.target.value; saveSettings(); } },
    options.map(([value, text]) => h('option', { value, selected: settings[key] === value }, text)));
  const input = (key, type) => h('input', { type, value: settings[key], autocomplete: 'off', onchange: e => { settings[key] = e.target.value.trim(); saveSettings(); toast('Saved'); } });
  return [
    h('h1', {}, 'Settings'),
    h('section', { className: 'panel' }, h('h2', {}, '✨ Claude, your plan (on your laptop)'),
      field('Model', select('model', [['claude-opus-5-6', 'Opus 5.6 — best quality'], ['claude-sonnet-5-6', 'Sonnet 5.6 — lighter on your limit'], ['claude-haiku-5-5', 'Haiku 5.5 — lightest on your limit']])),
      field('Research references on the web', h('input', { type: 'checkbox', checked: settings.research, onchange: e => { settings.research = e.target.checked; saveSettings(); } }), 'Uses more of your plan limit.')),
    h('section', { className: 'panel' }, h('h2', {}, '🔒 AI on this PC (confidential documents)'),
      h('p', {}, local ? `✅ Ollama is running (${local.length} model(s) installed).` : '❌ Ollama is not reachable. Start Ollama from the Windows Start menu, then reload this page.'),
      field('Model', local?.length ? select('localModel', local.map(m => [m, m])) : input('localModel', 'text'))),
    h('section', { className: 'panel' }, h('h2', {}, '🗣️ Language of the cards'),
      select('language', [['auto', 'Same as the document'], ['French', 'French'], ['English', 'English']])),
  ];
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeReader(); });
window.addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });
render();
if (new URLSearchParams(location.search).has('batch')) runBatch().catch(e => window.batchStatus = { error: e.message });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(console.warn);
