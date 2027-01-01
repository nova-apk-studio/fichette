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
const saveDoc = d => d.id === 'demo' ? null : store('docs', 'readwrite', s => s.put(d)).then(key => { queueAuto(); return key; });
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
let failures = [];

function go(page, extra = {}) { closeReader(); clearInterval(readTimer); route = { page, ...extra }; render(); window.scrollTo(0, 0); }
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => go(b.dataset.go)));

let renders = 0;
async function render() {
  const current = route, turn = ++renders;
  const nodes = current.page === 'settings' ? await settingsView()
    : current.page === 'doc' ? await docView()
    : current.page === 'upload' ? await uploadView()
    : current.page === 'elan' ? await elanView()
    : await libraryView();
  if (turn !== renders) return;
  $view.className = current.page === 'library' || current.page === 'upload' || current.tab === 'fiches' || current.tab === 'maps' ? 'wide' : '';
  $view.replaceChildren(...nodes.flat().filter(Boolean));
  document.querySelectorAll('nav [data-go]').forEach(b => b.classList.toggle('on', b.dataset.go === current.page));
  window.onPage?.(current);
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
  const input = h('input', { type: 'file', accept: '.pdf,.pptx,.ppt,.docx,.txt,.md', multiple: true, hidden: true, onchange: () => chooseFiles([...input.files]) });
  const drop = h('label', { className: chosen.length ? 'drop small' : 'drop' }, input, h('span', { className: 'drop-icon' }, '📥'),
    h('span', {}, h('b', {}, chosen.length ? chosen.map(f => f.name).join(', ') : 'Drop a PDF, PowerPoint, Word or text file here'),
      h('small', {}, chosen.length ? 'Click to choose different files' : 'or click to browse')));
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); chosen = [...e.dataTransfer.files]; render(); });

  const blocked = await readiness();
  const cards = Object.entries(MODES).filter(([, m]) => !m.hidden).map(([mode, m]) => h('button', {
    className: `mode ${mode}`,
    onclick: async () => {
      if (mode === 'local' && blocked[mode] === 'Ollama is not running' && canStartOllama()) {
        if (!chosen.length) return toast('First choose a file above, then pick how to process it.');
        if (await startOllama()) importFiles(mode);
        return;
      }
      if (blocked[mode] && mode === 'plan') return toast(`: ${blocked[mode]}.`);
      if (blocked[mode]) { toast(`${m.name}: ${blocked[mode]}. See Settings.`); return go('settings'); }
      if (!chosen.length) return toast('First choose a file above, then pick how to process it.');
      mode === 'chatgpt' ? prepareChatgpt() : importFiles(mode);
    },
  },
    h('span', { className: 'mode-icon' }, m.icon), h('b', {}, m.name), h('span', {}, m.tag), h('small', {}, m.where),
    h('em', { className: blocked[mode] ? 'state off' : 'state ok' }, mode === 'local' && blocked[mode] === 'Ollama is not running' && canStartOllama() ? '▶ Starts when you click' : blocked[mode] ? `⛔ ${blocked[mode]}` : '✓ Ready')));

  return h('section', { className: 'panel' },
    h('h3', { className: 'step' }, h('i', {}, '1'), 'Choose your document'), drop,
    onNas && nasPicker('Or take it from your NAS', isDocument, file => chooseFiles([file])),
    chosen.length === 1 && h('label', { className: 'toc-field' }, h('b', {}, 'Table of contents (optional, used by the AI on this PC)'),
      tocFound && h('small', {}, 'Read from your document. Check it: indented lines are sub-headings.'),
      h('textarea', { rows: tocFound ? 16 : 6, value: tocText, placeholder: 'One heading per line, sub-headings indented:\nGénéralités\n  Principe de vol\nModules', oninput: e => tocText = e.target.value })),
    h('h3', { className: 'step' }, h('i', {}, '2'), 'Choose how to make the cards'),
    h('label', { className: 'toc-field' }, h('b', {}, 'How the AI reads the document'),
      h('select', { onchange: e => { settings.order = e.target.value; saveSettings(); } },
        h('option', { value: 'best', selected: settings.order !== 'sequence' }, 'Optimised: the AI organises the content its own way'),
        h('option', { value: 'sequence', selected: settings.order === 'sequence' }, 'In order: chapter by chapter, or by groups of pages'))),
    h('div', { className: 'modes' }, cards),
    h('p', { className: 'folder' }, h('label', { className: 'btn ghost' }, '📁 Import a whole folder', h('input', { type: 'file', webkitdirectory: true, multiple: true, hidden: true, onchange: ev => scanFolder(ev.target.files) }))),
    h('p', { className: 'folder' }, folder ? `📂 Folders are saved in “${folder.name}” ` : '📂 Also save each document as a folder on your PC: ',
      h('button', { className: 'link', onclick: chooseFolder }, folder ? 'change' : 'choose where')));
}

/* A new choice starts with its own table of contents, read from the document when it has one. */
let tocText = '', tocFound = false;
async function chooseFiles(files) {
  chosen = files; tocText = ''; tocFound = false; render();
  if (files.length !== 1) return;
  let found = '';
  try { found = await readOutline(files[0]); } catch (e) { console.warn(e); }
  if (chosen !== files || !found || tocText) return; // another file, or you already typed
  tocText = found; tocFound = true; render();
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
        if (destination) place(saved, ...destination);
        if (window.runningAgain) { window.runningAgain = false; destination = null; }
        await saveSource({ id: saved.id, file: p.file, pdf: p.name.toLowerCase().endsWith('.pdf') ? p.file : null, pageTexts: p.pageTexts });
        await saveDoc(saved); await forgetChatgpt();
        toast('Your cards are ready! 🎉'); go('doc', { id: saved.id, tab: 'summary' });
      } }, '✨ Make my cards'),
      h('button', { className: 'btn ghost', onclick: async () => { await forgetChatgpt(); render(); } }, 'Cancel')));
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
/* ---------- one document ---------- */
async function docView() {
  const d = await getDoc(route.id);
  if (!d) { go('library'); return []; }
  if (d.friseSpec) window.shortDates?.(d);
  let source = d.id === 'demo' ? null : await getSource(d.id);
  const here = !!(source?.file || source?.pdf); // is the original on this device?
  if (!here && d.id !== 'demo') await originals.list();
  const remote = !here && originals.has(d.id);
  if (remote) source ||= { id: d.id, pageTexts: [] };
  if (!here && !remote && d.id !== 'demo') autoAttach(d); // not awaited: the page shows at once
  if (d.timeline && !['frise', 'cards', 'quiz'].includes(route.tab)) route.tab = 'frise';
  if (d.maps && route.tab !== 'quiz') route.tab = 'maps';
  else if (d.friseSpec && ['summary', 'map'].includes(route.tab)) route.tab = 'frise';
  const tab = (id, icon, label) => h('button', { className: route.tab === id ? 'tab on' : 'tab', onclick: () => go('doc', { id: d.id, tab: id }) }, h('span', {}, icon), label);
  const body = { summary: summaryTab, map: mapTab, fiches: fichesTab, cards: cardsTab, quiz: quizTab, frise: window.friseTab, maps: window.mapsTab }[route.tab](d, source);
  return [
    h('button', { className: 'link back', onclick: () => go('library') }, '← My library'),
    Object.assign(h('section', { className: 'title-block' }, h('h1', {}, d.title)), { hold: d.id === 'demo' ? null : () => actionSheet(d.title, [['Move to another folder', () => moveSheet(d)]]) }),
    await docTop(d, here, remote),
    h('div', { className: 'tabs' }, d.timeline ? [tab('frise', '📅', 'Dates'), tab('cards', '🔁', 'Flashcards'), tab('quiz', '🎮', 'Quiz')] : d.maps ? [tab('maps', '🗺️', 'Mind maps'), tab('quiz', '🎮', 'Quiz')] : [d.friseSpec && window.hasFrise?.(d, source) && tab('frise', '📅', 'Dates'), !d.friseSpec && tab('summary', '📝', 'Summary'), !d.friseSpec && tab('map', '🗺️', 'Mind map'), tab('fiches', '🃏', 'Cards'), tab('cards', '🔁', 'Flashcards'), tab('quiz', '🎮', 'Quiz'), !d.friseSpec && d.id !== 'demo' && tab('frise', '📅', 'Dates')]),
    route.tab === 'summary' ? body : h('div', { className: 'reading-zone' }, body),
    docAbout(d),
  ];
}

/* Under the title: your progress, then in smaller print the original file. */
async function docTop(d, here, remote) {
  if (d.id !== 'demo') await getTree(await allDocs()); // needed by docAbout, at the bottom
  const file = d.id === 'demo' || d.friseSpec || d.noSource ? null
    : here ? ['Original on this device']
    : remote ? ['Original on your NAS. ', h('button', { className: 'link', onclick: () => originals.keep(d) }, 'Keep it on this device')]
    : ['Original not attached. ', originalFinder(d, await getSource(d.id), render)];
  return h('section', { className: 'doc-top' },
    !d.maps && !d.timeline && h('div', { className: 'read-state', id: 'read-state' }, bar('Reading', readPercent(d), 'reading'), bar('Learning', mastery(d), 'learning'), h('small', {}, timesRead(d))),
    file && h('p', { className: 'file-line' }, file),
    d.id !== 'demo' && !d.noSource && !d.maps && !d.friseSpec && h('p', { className: 'file-line' }, h('button', { className: 'link', onclick: () => window.runAgain(d) }, '🔄 Run again as a new upload')));
}

/* At the very bottom, on one line: how the cards were made, from which file, and where they are filed. */
function docAbout(d) {
  const about = [modeOf(d) === 'demo' ? 'Example' : MODES[modeOf(d)]?.name, d.fileName, d.engine,
    d.cost ? `about $${d.cost.toFixed(2)} of tokens` : '', d.id !== 'demo' ? `In: ${folderName(categoryOf(d), subOf(d))}` : ''].filter(Boolean).join(' · ');
  return h('p', { className: 'meta-line', title: about }, about);
}

function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* Take-away lines are cleaned at display time only; the saved document is never changed. */
function cleanTakeaways(list) {
  const seen = new Set();
  return list.map(t => String(t)
    .replace(/^[\s•▪●◦*–—-]+/, '')
    .replace(/^(?:(?:slide|page)\s*)?\d+(?:\.\d+)*\s*[.)\-–:]\s*/i, '')
    .replace(/^\d+(?:\.\d+)*\s+(?=\p{Lu})/u, '')
    .replace(/\s*\(\s*\d+\s*\/\s*\d+\s*\)/g, '')
    .replace(/(\p{L}{3,}[^\d]*?)(?<!(?:^|\s)\p{Lu}{1,5})\s+\d{1,3}\s*$/u, '$1')
    .trim())
    .filter(t => {
      const key = t.toLowerCase();
      if (!/\p{L}{3}/u.test(t) || /[\u0000-\u001f]|©/.test(t) || /\d{1,2}[\/. -]\d{1,2}[\/. -]\d{2,4}/.test(t) || seen.has(key)) return false;
      return seen.add(key);
    });
}

function takeawayBlock(d) {
  const on = localStorage.getItem('fichette-clean') !== 'off';
  const list = on ? cleanTakeaways(d.takeaways) : d.takeaways;
  return [
    h('div', { className: 'take-head' }, h('h3', {}, 'What to take away'),
      h('button', { className: on ? 'chip on' : 'chip', 'aria-pressed': String(on), onclick: () => { localStorage.setItem('fichette-clean', on ? 'off' : 'on'); render(); } }, on ? 'Filter: on' : 'Filter: off')),
    list.length ? h('ul', { className: 'takeaways' }, list.map(t => h('li', {}, t))) : h('p', { className: 'muted' }, 'Nothing left after filtering.'),
  ];
}

function summaryTab(d, source) {
  return h('div', {}, h('section', { className: 'panel' },
    h('p', { className: 'lead' }, d.summary),
    takeawayBlock(d)),
    h('div', { className: 'doc-actions' },
      h('button', { className: 'btn', onclick: () => go('doc', { id: d.id, tab: 'fiches' }) }, h('span', {}, '🃏'), 'Read the cards'),
      source && h('button', { className: 'btn ghost', onclick: () => showSource(d, source, 1) }, h('span', {}, '📖'), 'Read the original'),
      d.id !== 'demo' && h('button', { className: 'btn ghost', onclick: async () => {
        try { toast(await exportToFolder(d) ? 'Folder updated.' : 'Choose a library folder first (on My library).'); }
        catch (e) { toast(e.message); }
      } }, h('span', {}, '📂'), 'Save folder again'),
      d.id !== 'demo' && h('button', { className: 'btn ghost', onclick: async () => {
        if (!confirm(`Remove “${d.title}” from the app? The folder on your disk is kept.`)) return;
        await setMeta('removed', [...await getMeta('removed', []), d.id]);   // so sync does not bring it back
        await store('files', 'readwrite', s => s.delete(d.id));
        await store('docs', 'readwrite', s => s.delete(d.id)); go('library');
      } }, h('span', {}, '🗑️'), 'Remove from app')));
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
        d.id !== 'demo' && h('button', { className: 'chip mark', onclick: () => mark(i), title: 'Read / not read', 'aria-label': `Read: ${f.title}` }),
        h('h2', {}, f.title),
        h('small', { title: `Card ${i + 1} of ${d.fiches.length}` }, `${i + 1}/${d.fiches.length}`)),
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
      h('footer', {},
        pages.length > 0 && [h('span', { title: guessed ? 'Pages found by matching words' : 'Pages given for this card' }, guessed ? '📖 The source (?)' : '📖 The source'),
          pages.slice(0, 8).map(n => h('button', { className: 'chip', onclick: () => showSource(d, source, n, pages) }, `${unitOf(d.fileName) === 'Page' ? 'p' : unitOf(d.fileName)} ${n}`))]));
  });
  if (d.id !== 'demo') cards.forEach((card, i) => { card.querySelector('header').hold = () => actionSheet(d.fiches[i].title, [['Edit', () => editCard(d, i)], card.moveTo, ['Delete', () => deleteCard(d, i)]]); });
  const mark = d.id === 'demo' ? () => {} : trackReading(d, cards);
  return [titleList(d, cards), h('div', { className: 'fiches' }, cards)];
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
  // Each round is ten questions drawn at random.
  const pick = () => shuffled(questions.map((_, n) => n)).slice(0, ROUND);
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
    h('section', { className: 'panel' }, h('h2', {}, 'Claude, your plan (on your laptop)'),
      field('Model', select('model', [['claude-opus-5-6', 'Opus 5.6 — best quality'], ['claude-sonnet-5-6', 'Sonnet 5.6 — lighter on your limit'], ['claude-haiku-5-5', 'Haiku 5.5 — lightest on your limit']])),
      field('Research references on the web', h('input', { type: 'checkbox', checked: settings.research, onchange: e => { settings.research = e.target.checked; saveSettings(); } }), 'Uses more of your plan limit.')),
    h('section', { className: 'panel' }, h('h2', {}, 'AI on this PC (confidential documents)'),
      !local && canStartOllama() && h('p', {}, h('button', { className: 'btn', onclick: async () => { if (await startOllama()) render(); } }, 'Start Ollama')),
      h('p', {}, local ? `Ollama is running (${local.length} model(s) installed).` : 'Ollama is not reachable. Start Ollama from the Windows Start menu, then reload this page.'),
      field('Model', local?.length ? select('localModel', local.map(m => [m, m])) : input('localModel', 'text'))),
    h('section', { className: 'panel' }, h('h2', {}, 'Language of the cards'),
      select('language', [['auto', 'Same as the document'], ['French', 'French'], ['English', 'English']])),
    appearancePanel(),
    h('div', { 'data-sec': '' }, syncPanel()),
    await dataPanel(),
  ];
}

document.addEventListener('keydown', e => { if (e.key === 'Escape') closeReader(); });
window.addEventListener('beforeunload', e => { if (busy) e.preventDefault(); });
render();
if (new URLSearchParams(location.search).has('batch')) runBatch().catch(e => window.batchStatus = { error: e.message });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(console.warn);
