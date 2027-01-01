/* The library (categories, sub-categories, filters), the Upload page, reading progress,
   card editing, the scroll buttons and starting Ollama. */
'use strict';

const filters = { group: '', cat: '', sub: '', modes: [], query: '' };
let managing = false;
let selecting = false;
const selected = new Set();

/* ---------- categories and sub-categories ---------- */
/* A folder inside a sub-category is a path, as deep as wanted: "Blades/Fatigue/Tests". */
const pathName = p => p.split('/').join(' › ');
const lastName = p => p.split('/').pop();
const parentPath = p => p.split('/').slice(0, -1).join('/');
const within = (p, folder) => p === folder || p.startsWith(folder + '/');
const childrenOf = (paths, folder) => paths.filter(p => parentPath(p) === folder).sort((a, b) => lastName(a).localeCompare(lastName(b)));
const inTreeOrder = (paths, folder = '') => childrenOf(paths, folder).flatMap(p => [p, ...inTreeOrder(paths, p)]);
function subOf(d) {
  if (d.sub !== undefined) return d.sub;
  const parts = d.fileName.split('/');
  return parts.length < 3 ? '' : parts[1].replace(/^\d+\s*[._-]\s*/, '').replace(/[_-]+/g, ' ').trim();
}

/* Re-reads the document before changing it, so a sync that happened meanwhile is not overwritten. */
let updates = Promise.resolve(); // one at a time: two cards read in the same second must both count
function updateDoc(id, change) {
  const run = updates.then(async () => {
    const d = await store('docs', 'readonly', s => s.get(id));
    if (!d) return null;
    change(d);
    await saveDoc(d);
    return d;
  });
  updates = run.catch(() => {});
  return run;
}

/* Three levels: main category > sub-category > documents. A document only stores its sub-category
   (d.category) and, sometimes, a topic (d.sub); the main categories are kept with the tree. */
const DEFAULT_GROUPS = ['Engineering', 'Books', 'Magazines', 'Notes et transferts'];
let grouping = { names: [...DEFAULT_GROUPS], of: Object.create(null) };
const byName = (a, b) => a.localeCompare(b);
const groupNames = () => [...grouping.names].sort((a, b) => DEFAULT_GROUPS.indexOf(a) - DEFAULT_GROUPS.indexOf(b) || byName(a, b));
function defaultGroup(cat) {
  const wanted = /lecture|derx|transfert|general|^note|^example$/i.test(cat) ? 'Notes et transferts' : 'Engineering';
  return grouping.names.includes(wanted) ? wanted : grouping.names[0];
}

/* The saved tree (it keeps empty categories) plus whatever the documents already use. */
async function getTree(docs) {
  const saved = await getMeta('tree', { at: 0, cats: {} });
  const cats = Object.assign(Object.create(null), structuredClone(saved.cats));
  for (const d of docs) {
    const cat = categoryOf(d), sub = subOf(d);
    cats[cat] ||= [];
    if (sub && !cats[cat].includes(sub)) cats[cat].push(sub);
  }
  for (const cat in cats) for (const p of [...cats[cat]]) for (let up = parentPath(p); up; up = parentPath(up)) if (!cats[cat].includes(up)) cats[cat].push(up);
  grouping = { names: saved.groups?.length ? [...saved.groups] : [...DEFAULT_GROUPS], of: Object.create(null) };
  for (const cat of [...Object.keys(cats), 'Example']) {
    const g = saved.groupOf && Object.hasOwn(saved.groupOf, cat) ? saved.groupOf[cat] : '';
    grouping.of[cat] = grouping.names.includes(g) ? g : defaultGroup(cat);
  }
  return cats;
}
const saveTree = cats => setMeta('tree', { at: Date.now(), cats: { ...cats }, groups: grouping.names, groupOf: { ...grouping.of } }).then(() => queueAuto());
const place = (d, cat, sub) => { d.category = cat; d.sub = sub; d.categoryAt = Date.now(); };

async function moveDocs(test, to) {
  for (const d of (await allDocs()).filter(test)) await updateDoc(d.id, x => place(x, ...to(x)));
}

function askName(title, current = '') {
  const name = prompt(title, current)?.replaceAll('/', '-').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name || name === current) return null;
  if (name === 'Example' || name === '__proto__') { toast('That name is reserved.'); return null; }
  return name;
}

async function newGroup() {
  const name = askName('Name of the new main category:');
  if (!name) return;
  const cats = await getTree(await allDocs());
  if (grouping.names.includes(name)) return toast('This main category already exists.');
  grouping.names.push(name);
  await saveTree(cats); render();
}
async function renameGroup(group) {
  const name = askName('New name for this main category:', group);
  if (!name) return;
  const cats = await getTree(await allDocs());
  if (grouping.names.includes(name)) return toast('This main category already exists.');
  grouping.names = grouping.names.map(n => n === group ? name : n);
  for (const c in grouping.of) if (grouping.of[c] === group) grouping.of[c] = name;
  if (filters.group === group) filters.group = name;
  await saveTree(cats); render();
}
async function deleteGroup(group) {
  const cats = await getTree(await allDocs());
  const rest = grouping.names.filter(n => n !== group);
  if (!rest.length) return toast('Keep at least one main category.');
  if (!confirm(`Delete the main category “${group}”? Its sub-categories and documents are kept and move to “${rest[0]}”.`)) return;
  grouping.names = rest;
  for (const c in grouping.of) if (grouping.of[c] === group) grouping.of[c] = rest[0];
  if (filters.group === group) filters.group = filters.cat = filters.sub = '';
  await saveTree(cats); render();
}
async function moveCategory(cat, group) {
  const cats = await getTree(await allDocs());
  grouping.of[cat] = group;
  await saveTree(cats); render();
}

async function newCategory(group) {
  const name = askName(`New sub-category in “${group}” (a book title, an engineering subject…):`);
  if (!name) return;
  const cats = await getTree(await allDocs());
  if (cats[name]) return toast('This sub-category already exists.');
  cats[name] = [];
  grouping.of[name] = group;
  await saveTree(cats); render();
}
async function newSub(cat, parent = '') {
  const name = askName(`New folder in “${parent ? `${cat} › ${pathName(parent)}` : cat}”:`);
  if (!name) return;
  const cats = await getTree(await allDocs());
  const path = parent ? `${parent}/${name}` : name;
  if (cats[cat]?.includes(path)) return toast('This folder already exists.');
  (cats[cat] ||= []).push(path);
  await saveTree(cats); render();
}async function renameCategory(cat) {
  const name = askName('New name for this sub-category:', cat);
  if (!name) return;
  const cats = await getTree(await allDocs());
  if (cats[name] && !confirm(`“${name}” already exists. Merge “${cat}” into it?`)) return;
  grouping.of[name] = cats[name] ? grouping.of[name] : grouping.of[cat];
  cats[name] = [...new Set([...(cats[name] || []), ...cats[cat]])];
  delete cats[cat]; delete grouping.of[cat];
  await moveDocs(d => categoryOf(d) === cat, d => [name, subOf(d)]);
  if (filters.cat === cat) filters.cat = name;
  await saveTree(cats); render();
}
async function deleteCategory(cat) {
  if (!confirm(`Delete the sub-category “${cat}”? Its documents are kept and move to “General”.`)) return;
  await moveDocs(d => categoryOf(d) === cat, () => ['General', '']);
  const cats = await getTree(await allDocs());
  delete cats[cat]; delete grouping.of[cat];
  if (filters.cat === cat) filters.cat = filters.sub = '';
  await saveTree(cats); render();
}
async function renameSub(cat, sub) {
  const name = askName('New name for this folder:', lastName(sub));
  if (!name) return;
  const cats = await getTree(await allDocs());
  const to = parentPath(sub) ? `${parentPath(sub)}/${name}` : name;
  const renamed = p => within(p, sub) ? to + p.slice(sub.length) : p;
  cats[cat] = [...new Set(cats[cat].map(renamed))];
  await moveDocs(d => categoryOf(d) === cat && within(subOf(d), sub), d => [cat, renamed(subOf(d))]);
  if (filters.sub) filters.sub = renamed(filters.sub);
  await saveTree(cats); render();
}
async function deleteSub(cat, sub) {
  const up = parentPath(sub);
  if (!confirm(`Delete the folder “${lastName(sub)}” and the folders inside it? Its documents are kept and move to “${up ? pathName(up) : cat}”.`)) return;
  await moveDocs(d => categoryOf(d) === cat && within(subOf(d), sub), () => [cat, up]);
  const cats = await getTree(await allDocs());
  cats[cat] = cats[cat].filter(p => !within(p, sub));
  if (within(filters.sub, sub)) filters.sub = up;
  await saveTree(cats); render();
}
/* Moves a folder, with everything inside it, to another sub-category. */
async function linkSub(cat, sub, target) {
  const cats = await getTree(await allDocs());
  const moved = p => lastName(sub) + p.slice(sub.length);
  const inside = cats[cat].filter(p => within(p, sub));
  await moveDocs(d => categoryOf(d) === cat && within(subOf(d), sub), d => [target, moved(subOf(d))]);
  cats[cat] = cats[cat].filter(p => !within(p, sub));
  cats[target] = [...new Set([...cats[target], ...inside.map(moved)])];
  await saveTree(cats); render();
}
/* One list holding every sub-category and topic, gathered under the main categories. */
function placeSelect(cats, value, onchange, label) {
  const options = c => [[JSON.stringify([c, '']), c], ...inTreeOrder(cats[c]).map(s => [JSON.stringify([c, s]), `${c} › ${pathName(s)}`])];
  return h('select', { 'aria-label': label, onchange: e => e.target.value && onchange(...JSON.parse(e.target.value)) },
    !value && h('option', { value: '' }, label),
    groupNames().map(g => h('optgroup', { label: g }, Object.keys(cats).filter(c => grouping.of[c] === g).sort(byName).flatMap(options)
      .map(([v, text]) => h('option', { value: v, selected: v === value }, text)))));
}

function manager(cats) {
  const names = Object.keys(cats).sort(byName);
  const tool = (label, title, onclick) => h('button', { className: 'icon', title, 'aria-label': title, onclick }, label);
  return h('section', { className: 'panel manager', 'data-sec': '' },
    h('h2', {}, 'Organise categories'),
    h('p', { className: 'muted' }, 'Rename, delete, add or move categories. Deleting never deletes a document.'),
    h('div', { className: 'manage-cat manage-groups' },
      h('b', {}, 'Main categories'),
      groupNames().map(g => h('div', { className: 'manage-row' }, h('span', {}, g),
        tool('✏️', `Rename ${g}`, () => renameGroup(g)), tool('🗑️', `Delete ${g}`, () => deleteGroup(g)))),
      h('button', { className: 'link', onclick: newGroup }, '+ main category')),
    h('div', { className: 'manage-grid' }, names.map(cat => h('div', { className: 'manage-cat' },
      h('div', { className: 'manage-row head' }, h('b', {}, cat), tool('✏️', `Rename ${cat}`, () => renameCategory(cat)),
        cat !== 'General' && tool('🗑️', `Delete ${cat}`, () => deleteCategory(cat))),
      h('div', { className: 'manage-row' }, h('small', {}, 'In: '),
        h('select', { 'aria-label': `Main category of ${cat}`, onchange: e => moveCategory(cat, e.target.value) },
          groupNames().map(g => h('option', { value: g, selected: g === grouping.of[cat] }, g)))),
      inTreeOrder(cats[cat]).map(sub => h('div', { className: 'manage-row', style: `padding-left:${(sub.split('/').length - 1) * 16}px` }, h('span', {}, lastName(sub)),
        h('select', { 'aria-label': `Sub-category of ${sub}`, onchange: e => linkSub(cat, sub, e.target.value) },
          names.map(n => h('option', { value: n, selected: n === cat }, n))),
        tool('＋', `New folder in ${lastName(sub)}`, () => newSub(cat, sub)),
        tool('✏️', `Rename ${lastName(sub)}`, () => renameSub(cat, sub)), tool('🗑️', `Delete ${lastName(sub)}`, () => deleteSub(cat, sub)))),
      h('button', { className: 'link', onclick: () => newSub(cat) }, '+ folder')))));
}
/* ---------- moving a document: one button, one list of folders, one tap ---------- */
const folderName = (cat, sub) => [grouping.of[cat], cat, sub && pathName(sub)].filter(Boolean).join(' › ');

function movedBar(text, undo) {
  document.querySelector('.moved')?.remove();
  const note = h('div', { className: 'moved', role: 'status' }, h('span', {}, text),
    h('button', { onclick: async () => { note.remove(); await undo(); } }, 'Undo'));
  document.body.append(note);
  setTimeout(() => note.remove(), 8000);
}

async function moveSheet(d) {
  const cats = await getTree(await allDocs());
  const fromCat = categoryOf(d), fromSub = subOf(d);
  let adding = '';
  const close = () => dialog.remove();
  const list = h('div', {});
  const dialog = h('dialog', { className: 'editor sheet move-sheet', oncancel: close, onclick: e => { if (e.target === dialog) close(); } },
    h('h2', {}, 'Where should it go?'), h('p', { className: 'muted' }, 'Tap a folder. That is all.'), list,
    h('button', { className: 'btn ghost', onclick: close }, 'Cancel'));
  const move = async (cat, sub) => {
    close();
    await updateDoc(d.id, x => place(x, cat, sub)); await render();
    movedBar(`Moved to ${folderName(cat, sub)}`, async () => { await updateDoc(d.id, x => place(x, fromCat, fromSub)); await render(); });
  };
  const create = async (group, input) => {
    const name = input.value.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return input.focus();
    if (name === 'Example' || name === '__proto__') return toast('That name is reserved.');
    if (!cats[name]) { cats[name] = []; grouping.of[name] = group; await saveTree(cats); }
    await move(name, '');
  };
  const dest = (cat, sub) => {
    const here = cat === fromCat && sub === fromSub;
    return h('div', { className: 'dest-row', style: `padding-left:${sub ? sub.split('/').length * 18 : 0}px` },
      h('button', { className: `dest${here ? ' here' : ''}`, 'aria-current': String(here), onclick: () => here ? close() : move(cat, sub) },
        h('span', {}, `📁 ${sub ? lastName(sub) : cat}`), here && h('small', {}, '✓ It is here')),
      h('button', { className: 'dest-add', 'aria-label': `New folder inside ${sub ? lastName(sub) : cat}`, onclick: async () => {
        const name = askName(`New folder inside “${sub ? pathName(sub) : cat}”:`);
        if (!name) return;
        const path = sub ? `${sub}/${name}` : name;
        if (!cats[cat].includes(path)) { cats[cat].push(path); await saveTree(cats); }
        await move(cat, path);
      } }, '＋'));
  };
  const draw = () => list.replaceChildren(...groupNames().flatMap(group => {
    const inGroup = Object.keys(cats).filter(c => grouping.of[c] === group && c !== 'Example').sort(byName);
    const input = h('input', { type: 'text', maxLength: 60, placeholder: 'Name of the new folder', 'aria-label': `New folder in ${group}`, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); create(group, input); } } });
    return [h('h3', {}, group),
      ...inGroup.flatMap(cat => [dest(cat, ''), ...inTreeOrder(cats[cat]).map(sub => dest(cat, sub))]),
      adding === group
        ? h('div', { className: 'new-folder' }, input, h('button', { className: 'btn', onclick: () => create(group, input) }, 'Create and move'))
        : h('button', { className: 'dest new', onclick: () => { adding = group; draw(); list.querySelector('input').focus(); } }, `+ New folder in ${group}`)];
  }));
  draw();
  document.body.append(dialog);
  dialog.showModal();
}
/* ---------- long press ---------- */
function categorySheet(cat) {
  let close;
  const move = h('select', { 'aria-label': 'Main category', onchange: e => { close(); moveCategory(cat, e.target.value); } },
    groupNames().map(g => h('option', { value: g, selected: g === grouping.of[cat] }, 'In: ' + g)));
  close = actionSheet(cat, [['Rename', () => renameCategory(cat)], move, cat !== 'General' && ['Delete', () => deleteCategory(cat)]]);
}
function documentSheet(d, cats) {
  let close;
  close = actionSheet(d.title, [['Rename', async () => {
    const name = prompt('New title for this document:', d.title)?.replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!name || name === d.title) return;
    await updateDoc(d.id, x => { x.title = name; x.titleAt = Date.now(); }); render();
  }], ['Move to another folder', () => moveSheet(d)], ['Delete', async () => {
    if (!confirm('Remove \u201c' + d.title + '\u201d from the app? The folder on your disk is kept.')) return;
    await removeDocs([d]); render();
  }]]);
}

/* ---------- progress ---------- */
const readPercent = d => {
  const seen = d.read?.seen || [];
  if (!seen.length) return d.read?.times ? 100 : 0;
  return d.fiches.length ? Math.round(100 * d.fiches.filter(f => seen.includes(f.title)).length / d.fiches.length) : 0;
};
const bar = (label, value, kind) => h('span', { className: `progress-line ${kind}` },
  h('small', {}, label), h('span', { className: 'meter' }, h('i', { style: `width:${value}%` })), h('small', {}, `${value}%`));
const timesRead = d => { const n = d.read?.times || 0; return n === 0 ? 'Not yet read in full' : n === 1 ? 'Read in full once' : `Read in full ${n} times`; };

/* ---------- library ---------- */
const MODE_NAMES = { none: 'No AI', local: 'AI on this PC', plan: 'Claude, your plan', chatgpt: 'ChatGPT', online: 'Claude online', demo: 'Example' };
const hue = name => COLORS[[...name].reduce((n, c) => n + c.codePointAt(0), 0) % COLORS.length];

async function libraryView() {
  const docs = (await allDocs()).sort((a, b) => b.created - a.created);
  const cats = await getTree(docs);
  if (filters.cat && !cats[filters.cat] && filters.cat !== 'Example') filters.cat = filters.sub = '';
  if (filters.cat) filters.group = grouping.of[filters.cat];
  if (filters.group && !grouping.names.includes(filters.group)) filters.group = filters.cat = filters.sub = '';
  if (filters.cat && filters.sub && !cats[filters.cat]?.includes(filters.sub)) filters.sub = '';
  for (const id of selected) if (!docs.some(d => d.id === id)) selected.delete(id);
  const noDemo = await getMeta('hideDemo', false);
  const list = noDemo ? docs : [...docs, DEMO];
  if (noDemo && filters.cat === 'Example') filters.cat = filters.sub = '';
  const folders = groupNames().flatMap(group => Object.keys(cats).filter(c => grouping.of[c] === group && c !== 'Example').sort(byName)
    .flatMap(cat => ['', ...inTreeOrder(cats[cat])].map(sub => ({ group, cat, sub }))));
  const dropOn = async (d, cat, sub) => {
    const was = [categoryOf(d), subOf(d)];
    await updateDoc(d.id, x => place(x, cat, sub)); await render();
    movedBar(`Moved to ${folderName(cat, sub)}`, async () => { await updateDoc(d.id, x => place(x, ...was)); await render(); });
  };
  const showDemo = async shown => { await setMeta('hideDemo', !shown); await render(); };
  const demoSheet = () => actionSheet('Example card', [['Delete', async () => { await showDemo(false); movedBar('Example card deleted', () => showDemo(true)); }]]);
  const crumbs = h('nav', { className: 'crumbs', 'aria-label': 'Where you are' });
  const results = h('div', {});
  const tiles = h('div', {});
  const subRow = h('div', { className: 'sub-row' });
  const aiOf = d => ({ none: 'none', local: 'offline', demo: '' })[modeOf(d)] ?? 'online';
  const chipRow = h('div', { className: 'sub-row made' });
  const bulk = h('div', { className: 'bulk' });
  const add = h('button', {});

  const card = d => {
    const canPick = selecting && d.id !== 'demo';
    const tile = h('button', { className: selected.has(d.id) ? 'book picked' : 'book', style: `--c:${hue(categoryOf(d))}`, onclick: () => {
      if (!canPick) return go('doc', { id: d.id, tab: 'summary' });
      selected.has(d.id) ? selected.delete(d.id) : selected.add(d.id);
      draw();
    } },
      h('span', { className: 'book-body' },
        canPick && h('span', { className: 'pick' }, selected.has(d.id) ? '☑' : '☐'),
        badge(modeOf(d)),
        h('span', { className: 'category' }, [categoryOf(d), subOf(d) && pathName(subOf(d))].filter(Boolean).join(' › ')),
        h('b', {}, d.title),
        h('small', {}, d.timeline ? `${(d.frise || []).length} dates` : d.maps ? `${d.maps.length} mind maps · ${d.quiz.length} quiz` : `${d.fiches.length} cards · ${d.flashcards.length} flashcards · ${d.quiz.length} quiz`),
        !d.maps && !d.timeline && bar('Reading', readPercent(d), 'reading'),
        !d.maps && bar('Learning', mastery(d), 'learning'),
        !d.maps && !d.timeline && h('small', {}, timesRead(d))));
    if (!selecting) tile.hold = d.id === 'demo' ? demoSheet : () => dragCard(tile, {
      title: d.title, folders, here: { cat: categoryOf(d), sub: subOf(d) },
      menu: () => documentSheet(d, cats), drop: (cat, sub) => dropOn(d, cat, sub),
    });
    return tile;
  };

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const open = (group, cat = '') => { Object.assign(filters, { group, cat, sub: '' }); draw(); };
  const catTile = (colour, label, detail, onclick, hold, cat, sub = '') => Object.assign(h('button', { className: 'cat', style: `--c:${hue(colour)}`, onclick, ...(cat && cat !== 'Example' ? { 'data-cat': cat, 'data-sub': sub } : {}) }, h('b', {}, label), h('span', {}, detail)), { hold });

  function draw() {
    const { group, cat } = filters;
    const groupOfDoc = d => grouping.of[categoryOf(d)];
    const inScope = list.filter(d => cat ? categoryOf(d) === cat && (!filters.sub || within(subOf(d), filters.sub)) : !group || groupOfDoc(d) === group);
    const count = test => inScope.filter(test).length;
    const catsIn = g => [...Object.keys(cats), ...(cats.Example || noDemo ? [] : ['Example'])].filter(c => grouping.of[c] === g).sort(byName);

    crumbs.replaceChildren(...[['All categories', () => open('')], group && [group, () => open(group)], cat && [cat, () => open(group, cat)],
      ...(cat && filters.sub ? filters.sub.split('/').map((name, i, all) => [name, () => { filters.sub = all.slice(0, i + 1).join('/'); draw(); }]) : [])]
      .filter(Boolean).flatMap(([label, onclick], i) => [i ? h('span', {}, '›') : null, h('button', { onclick }, label)]).filter(Boolean));
    add.textContent = cat ? '+ Folder' : group ? '+ Sub-category' : '+ Main category';
    add.onclick = () => cat ? newSub(cat, filters.sub) : group ? newCategory(group) : newGroup();
    add.hidden = cat === 'Example';

    const searching = filters.query || filters.modes.length;
    

    if (cat && !searching) {
      tiles.className = 'cat-grid';
      tiles.replaceChildren(...childrenOf(cats[cat] || [], filters.sub).map(p => catTile(p, `📁 ${lastName(p)}`,
        plural(list.filter(d => categoryOf(d) === cat && within(subOf(d), p)).length, 'document'), () => { filters.sub = p; draw(); },
        () => actionSheet(lastName(p), [['Rename', () => renameSub(cat, p)], ['New folder inside', () => newSub(cat, p)], ['Delete', () => deleteSub(cat, p)]]), cat, p)));
    } else if (searching) tiles.replaceChildren();
    else if (!group) {
      tiles.className = 'cat-grid big';
      tiles.replaceChildren(...groupNames().map(g => catTile(g, g,
        `${plural(catsIn(g).length, 'sub-category').replace('categorys', 'categories')} · ${plural(list.filter(d => groupOfDoc(d) === g).length, 'document')}`, () => open(g), () => actionSheet(g, [['Rename', () => renameGroup(g)], ['Delete', () => deleteGroup(g)]]))));
    } else {
      tiles.className = 'cat-grid';
      const inGroup = catsIn(group);
      tiles.replaceChildren(...(inGroup.length
        ? inGroup.map(c => catTile(c, c, plural(list.filter(d => categoryOf(d) === c).length, 'document'), () => open(group, c), c === 'Example' ? null : () => categorySheet(c), c))
        : [h('p', { className: 'panel' }, 'Nothing here yet. Add a sub-category (a book title, a magazine…).')]));
    }

    const chip = (label, on, onclick) => h('button', { className: on ? 'chip on' : 'chip', onclick }, label);
    subRow.hidden = true;
    chipRow.replaceChildren(h('small', {}, 'Made with:'), chip(`All (${inScope.length})`, !filters.modes.length, () => { filters.modes = []; draw(); }),
      ...[['online', 'Online AI'], ['offline', 'Offline AI'], ['none', 'No AI']].map(([m, name]) => chip(`${name} (${count(d => aiOf(d) === m)})`, filters.modes.includes(m), () => { filters.modes = filters.modes.includes(m) ? filters.modes.filter(x => x !== m) : [...filters.modes, m]; draw(); })));
    const shown = inScope.filter(d => (!filters.modes.length || filters.modes.includes(aiOf(d)))
      && (!filters.query || [d.title, d.fileName, ...d.fiches.map(f => f.title)].join(' ').toLowerCase().includes(filters.query)));

    bulk.hidden = !selecting;
    if (selecting) bulk.replaceChildren(
      h('b', {}, `${selected.size} selected`),
      h('button', { className: 'link', onclick: () => { shown.forEach(d => d.id !== 'demo' && selected.add(d.id)); draw(); } }, 'select all shown'),
      h('button', { className: 'link', onclick: () => { selected.clear(); draw(); } }, 'clear'),
      placeSelect(cats, '', async (to, sub) => {
        if (!selected.size) return toast('First tick the documents to move.');
        const n = selected.size;
        await moveDocs(d => selected.has(d.id), () => [to, sub]);
        selected.clear(); selecting = false; toast(`${n} document(s) moved.`); render();
      }, 'Move to…'));

    // Grouped by sub-category, so the scroll buttons can jump from one group to the next.
    const headings = [...new Set(shown.map(categoryOf))].sort(byName);
    results.replaceChildren(...(headings.length ? headings.map(g => {
      const inGroup = shown.filter(d => categoryOf(d) === g);
      return h('section', { 'data-sec': '', ...(g === 'Example' ? {} : { 'data-cat': g, 'data-sub': filters.cat === g ? filters.sub : '' }) }, h('h3', { className: 'category-title' }, g, h('small', {}, inGroup.length)), h('div', { className: 'shelf' }, inGroup.map(card)));
    }) : [h('p', { className: 'panel' }, 'No document here yet.')]));
  }
  draw();

  return [
    h('section', { className: 'library-head', 'data-sec': '' },
      h('h1', {}, 'My library')),
    crumbs,
    tiles,
    managing && manager(cats),
    subRow, chipRow,
    h('input', { type: 'search', className: 'search', value: filters.query, placeholder: 'Search a document or a topic…', 'aria-label': 'Search the library', oninput: e => { filters.query = e.target.value.trim().toLowerCase(); draw(); } }),
    bulk,
    results,
    h('div', { className: 'dock' },
      add,
      h('button', { className: managing ? 'on' : '', onclick: async () => { managing = !managing; await render(); document.querySelector('.manager')?.scrollIntoView({ behavior: 'smooth' }); } }, 'Organise'),
      h('button', { className: selecting ? 'on' : '', onclick: () => { selecting = !selecting; selected.clear(); render(); } }, 'Select to move')),
  ];
}

/* ---------- Upload page ---------- */
let destination = null; // [category, sub] for the next import

async function uploadView() {
  const [docs, folder] = await Promise.all([allDocs(), libraryFolder()]);
  const cats = await getTree(docs);
  const sum = f => docs.reduce((n, d) => n + f(d), 0);
  const stat = (n, label) => h('div', { className: 'stat' }, h('b', {}, n), h('span', {}, label));
  const table = (title, key) => {
    const counts = {};
    for (const d of docs) counts[key(d)] = (counts[key(d)] || 0) + 1;
    return h('div', { className: 'panel' }, h('h3', {}, title), Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, n]) =>
      h('div', { className: 'split' }, h('span', {}, name), h('span', { className: 'meter' }, h('i', { style: `width:${Math.round(100 * n / docs.length)}%` })), h('b', {}, n))));
  };
  return [
    h('section', { 'data-sec': '' }, h('h1', {}, 'Upload'),
      h('div', { className: 'stat-grid' },
        stat(docs.length, 'documents'), stat(sum(d => d.fiches.length), 'cards'), stat(sum(d => d.flashcards.length), 'flashcards'),
        stat(sum(d => d.flashcards.filter((_, k) => isDue(d, k)).length), 'to review'), stat(sum(d => d.quiz.length), 'quiz questions'),
        stat(`${docs.length ? Math.round(sum(readPercent) / docs.length) : 0}%`, 'average reading'),
        stat(`${docs.length ? Math.round(sum(mastery) / docs.length) : 0}%`, 'average learning'),
        stat(sum(d => d.read?.times || 0), 'full reads'))),
    failures.map(f => h('p', { className: 'error' }, '⚠️ ', f)),
    h('div', { 'data-sec': '' },
      !busy && reportPanel(await loadWaiting()),
      !busy && h('p', { className: 'destination' }, 'Put new documents in: ',
        placeSelect(cats, destination ? JSON.stringify(destination) : '', (cat, sub) => { destination = [cat, sub]; }, 'Automatic (from the folder)')),
      await importPanel(folder),
      h('div', { className: 'panel new-timeline' },
        h('div', {}, h('h3', {}, 'Create a timeline without a document'), h('p', {}, 'By hand, automatic or with AI.')),
        h('button', { className: 'btn', onclick: () => window.newTimeline() }, '+ Timeline'))),
    docs.length > 0 && h('div', { className: 'two', 'data-sec': '' }, table('By means of creation', d => MODE_NAMES[modeOf(d)]), table('By category', categoryOf)),
  ];
}

/* ---------- reading tracker: a card counts once it has stayed on screen long enough to be read ---------- */
let readTimer = 0;
function markRead(d, title, article, done) {
  if (d.id === 'demo' || done.has(title)) return;
  done.add(title);
  article.classList.add('seen');
  updateDoc(d.id, x => {
    const read = x.read ||= { seen: [], times: 0 };
    if (!read.seen.includes(title)) read.seen.push(title);
    read.at = Date.now();
    if (x.fiches.every(f => read.seen.includes(f.title))) {
      read.times++; read.seen = [];
      toast('You have read all the cards of this document. 🎉');
    }
  }).then(x => {
    const line = document.getElementById('read-state');
    if (x && line) line.replaceChildren(bar('Reading', readPercent(x), 'reading'), bar('Learning', mastery(x), 'learning'), h('small', {}, timesRead(x)));
    if (x) { d.read = x.read; }
  });
}
/* Cards you unticked yourself: they are not ticked again just because they stay on screen. */
const unticked = new Set(JSON.parse(localStorage.getItem('fichette-unticked') || '[]'));
const keepUnticked = () => localStorage.setItem('fichette-unticked', JSON.stringify([...unticked].slice(-500)));
function markUnread(d, title, article, done) {
  done.delete(title);
  article.classList.remove('seen');
  updateDoc(d.id, x => {
    if (!x.read) return;
    x.read.seen = x.read.seen.filter(t => t !== title);
    x.read.at = Date.now();
  }).then(x => {
    const line = document.getElementById('read-state');
    if (x && line) line.replaceChildren(bar('Reading', readPercent(x), 'reading'), bar('Learning', mastery(x), 'learning'), h('small', {}, timesRead(x)));
    if (x) { d.read = x.read; queueAuto(); }
  });
}
function trackReading(d, articles) {
  clearInterval(readTimer);
  const done = new Set(d.read?.seen || []), dwell = new Map();
  articles.forEach((a, i) => a.classList.toggle('seen', done.has(d.fiches[i].title)));
  readTimer = setInterval(() => {
    if (!articles[0]?.isConnected) return; // not drawn yet, or the page changed
    if (localStorage.getItem('fichette-mark') !== 'auto') return; // ticked by hand unless chosen in Settings
    if (document.hidden || document.querySelector('dialog[open]')) return;
    articles.forEach((a, i) => {
      if (unticked.has(`${d.id}:${d.fiches[i].title}`)) return;
      const r = a.getBoundingClientRect(), room = innerHeight - 70;
      if (Math.min(r.bottom, innerHeight) - Math.max(r.top, 70) < Math.min(r.height, room) * 0.6) return;
      const words = a.querySelector('.fiche-body').innerText.split(/\s+/).length;
      dwell.set(i, (dwell.get(i) || 0) + 1);
      if (dwell.get(i) >= Math.min(20, Math.max(4, words / 6))) markRead(d, d.fiches[i].title, a, done);
    });
  }, 1000);
  // the box beside the title: tick or untick
  return (i) => {
    const title = d.fiches[i].title, key = `${d.id}:${title}`, on = articles[i].classList.contains('seen');
    if (on) unticked.add(key); else unticked.delete(key);
    keepUnticked();
    (on ? markUnread : markRead)(d, title, articles[i], done);
    articles[i].querySelector('.mark')?.setAttribute('aria-pressed', String(!on));
  };
}

/* ---------- editing and deleting cards: a title and its card are the same thing ---------- */
async function deleteCard(d, i) {
  const f = d.fiches[i];
  if (!confirm(`Delete the card “${f.title}” and its title? Its flashcards are deleted too.`)) return;
  await updateDoc(d.id, x => {
    const [gone] = x.fiches.splice(i, 1);
    const shared = x.fiches.some(o => o.title === gone.title);
    const cards = [], progress = {};
    x.flashcards.forEach((c, k) => {
      if (!shared && (c.topic === gone.title || c.topic === gone.essence)) return;
      if (x.progress[k]) progress[cards.length] = x.progress[k];
      cards.push(c);
    });
    x.flashcards = cards; x.progress = progress; x.editedAt = Date.now();
    if (x.read) x.read.seen = x.read.seen.filter(t => t !== gone.title);
  });
  toast('Card deleted.');
  render();
}

function editCard(d, i) {
  const f = d.fiches[i];
  const field = (label, control) => h('label', { className: 'field' }, h('b', {}, label), control);
  const title = h('input', { value: f.title, maxLength: 160 });
  const essence = h('textarea', { rows: 3, value: f.essence });
  const points = h('textarea', { rows: 7, value: f.key_points.join('\n') });
  const remember = h('textarea', { rows: 2, value: f.remember || '' });
  const close = () => dialog.remove();
  const dialog = h('dialog', { className: 'editor', oncancel: close },
    h('h2', {}, 'Edit the card'), field('Title', title), field('Essence', essence), field('Key points, one per line', points), field('Remember', remember),
    h('div', { className: 'row end' },
      h('button', { className: 'btn ghost', onclick: close }, 'Cancel'),
      h('button', { className: 'btn', onclick: async () => {
        const name = title.value.trim();
        if (!name) return toast('A card needs a title.');
        await updateDoc(d.id, x => {
          const card = x.fiches[i], old = card.title;
          Object.assign(card, { title: name, essence: essence.value.trim(), remember: remember.value.trim(), key_points: points.value.split('\n').map(s => s.trim()).filter(Boolean) });
          x.flashcards.forEach(c => { if (c.topic === old) c.topic = name; });
          if (x.read) x.read.seen = x.read.seen.map(t => t === old ? name : t);
          x.editedAt = Date.now();
        });
        close(); render();
      } }, 'Save')));
  document.body.append(dialog);
  dialog.showModal();
}

/* The list of titles, several per line across the whole window. */
function titleList(d, articles) {
  const editable = d.id !== 'demo';
  return h('nav', { className: 'titles', 'aria-label': 'Card titles', 'data-sec': '' }, d.fiches.map((f, i) => h('div', { className: 'title-item', style: `--c:${COLORS[i % COLORS.length]}` },
    h('button', { className: 'go', onclick: () => articles[i].scrollIntoView({ behavior: 'smooth', block: 'start' }) }, `${f.emoji} ${f.title}`),
    editable && h('button', { className: 'mini', title: 'Edit', 'aria-label': `Edit ${f.title}`, onclick: () => editCard(d, i) }, '✏️'),
    editable && h('button', { className: 'mini', title: 'Delete', 'aria-label': `Delete ${f.title}`, onclick: () => deleteCard(d, i) }, '🗑️'))));
}

/* ---------- scroll buttons ---------- */
function jumpSection(step) {
  if (window.stepCard?.(step)) return; // on the Cards tab the arrows go card by card
  const tops = [...document.querySelectorAll('main [data-sec], main .fiche')].filter(e => !e.checkVisibility || e.checkVisibility()).map(e => Math.round(e.getBoundingClientRect().top + scrollY - 76));
  const marks = [...new Set(tops.map(t => Math.max(0, t)))].sort((a, b) => a - b);
  const next = step > 0 ? marks.find(t => t > scrollY + 4) : marks.reverse().find(t => t < scrollY - 4);
  scrollTo({ top: next ?? (step > 0 ? document.documentElement.scrollHeight : 0), behavior: 'smooth' });
}
function scrollButtons() {
  const button = (label, title, onclick) => h('button', { title, 'aria-label': title, onclick }, label);
  document.body.append(h('div', { className: 'scroller' },
    button('⤒', 'All the way to the top', () => scrollTo({ top: 0, behavior: 'smooth' })),
    button('↑', 'Previous section', () => jumpSection(-1)),
    button('↓', 'Next section', () => jumpSection(1)),
    button('⤓', 'All the way to the bottom', () => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }))));
}
addEventListener('DOMContentLoaded', scrollButtons);

/* ---------- starting Ollama ----------
   A web page cannot run a program. The installer registers the address "fichette-ollama:" in Windows,
   which starts Ollama and nothing else. */
const canStartOllama = () => /Windows/.test(navigator.userAgent);
let starting = null;
function startOllama() {
  return starting ||= (async () => {
    toast('Starting Ollama… If Windows asks, allow it.');
    location.href = 'fichette-ollama:start';
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 1500));
      try { await localModels(); toast('Ollama is running.'); return true; } catch { /* not yet */ }
    }
    toast('Ollama did not start. Run “installer-lancement-ollama.ps1” once on this PC, or start Ollama yourself.');
    return false;
  })().finally(() => { starting = null; });
}

/* ---------- your data (in Settings): add, save, remove, bring back ---------- */
async function removeDocs(docs) {
  await setMeta('removed', [...new Set([...await getMeta('removed', []), ...docs.map(d => d.id)])]); // so sync does not bring them back
  for (const d of docs) {
    await store('files', 'readwrite', s => s.delete(d.id));
    await store('docs', 'readwrite', s => s.delete(d.id));
  }
}

async function dataPanel() {
  const docs = (await allDocs()).sort((a, b) => a.title.localeCompare(b.title));
  const removed = await getMeta('removed', []);
  const categories = [...new Set(docs.map(categoryOf))].sort((a, b) => a.localeCompare(b));
  const what = h('select', { 'aria-label': 'What to remove' },
    h('option', { value: '' }, 'Choose what to remove…'),
    h('optgroup', { label: 'A whole sub-category' }, categories.map(c => h('option', { value: `c:${c}` }, `${c} (${docs.filter(d => categoryOf(d) === c).length})`))),
    h('optgroup', { label: 'One document' }, docs.map(d => h('option', { value: `d:${d.id}` }, d.title))),
    docs.length > 0 && h('option', { value: 'all' }, `All documents, this device only (${docs.length})`));
  const addRow = () => {
    const row = backupButtons();
    row.append(h('button', { className: 'btn ghost', onclick: () => go('upload') }, 'Add new documents'));
    return row;
  };
  return h('section', { className: 'panel', 'data-sec': '' },
    h('h2', {}, 'Your data'),
    h('h3', {}, 'Save or add'),
    h('p', { className: 'muted' }, 'A backup is a file holding your documents and progress. Restoring one adds its documents to those already here.'),
    addRow(),
    h('h3', {}, 'Remove'),
    h('p', { className: 'muted' }, 'Removes documents from this device only. The copy on the NAS is kept, and other devices are not changed.'),
    h('div', { className: 'row' }, what,
      h('button', { className: 'btn red', onclick: async () => {
        const v = what.value;
        const list = v === 'all' ? docs : v.startsWith('c:') ? docs.filter(d => categoryOf(d) === v.slice(2)) : docs.filter(d => d.id === v.slice(2));
        if (!list.length) return toast('Choose what to remove first.');
        if (!confirm(`Remove ${list.length} document(s) from this device?`)) return;
        await removeDocs(list);
        toast(`${list.length} document(s) removed.`); render();
      } }, 'Remove')),
    h('h3', {}, 'Start again from zero'),
    h('p', { className: 'muted' }, onNas
      ? 'Deletes every document, its progress and your categories, here, on the NAS and on your other devices at their next sync. This cannot be undone: save a backup first.'
      : 'Deletes every document, its progress and your categories on this device. This cannot be undone: save a backup first.'),
    h('div', { className: 'row' }, h('button', { className: 'btn red', onclick: async () => {
      if (!confirm(`Delete ALL data (${docs.length} documents)? This cannot be undone.`)) return;
      if ((prompt('Type DELETE to confirm') || '').trim().toUpperCase() !== 'DELETE') return toast('Nothing was deleted.');
      try { toast('Deleting…'); await wipeAll(); toast('All data is deleted.'); }
      catch (e) { console.error(e); toast(`Not finished: ${e.message}. Run it again.`); }
      render();
    } }, 'Delete all data')),
    removed.length > 0 && [h('h3', {}, 'Bring back'),
      h('p', { className: 'muted' }, `${removed.length} document(s) were removed from this device.`),
      h('div', { className: 'row' }, h('button', { className: 'btn ghost', onclick: async () => {
        await setMeta('removed', []);
        await syncFolder();
        render();
      } }, 'Bring them back from the NAS'))]);
}
