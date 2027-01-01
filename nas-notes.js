/* Documents taken straight from the NAS, and your own scanned notes redrawn as a mind map.
   Loaded after reading.js, whose interactive mind map it reuses. */
'use strict';

/* ---------- your documents folder on the NAS: no file picker, so it works on the phone too ---------- */
let nasList = null, nasOld = false;
async function nasDocs() {
  if (!onNas) return [];
  try {
    const r = await fetch('sync/docs', { cache: 'no-store' });
    nasOld = r.status === 404; // the container still runs the previous server
    nasList = r.ok ? [await r.json()].flat() : [];
  } catch { nasList ||= []; }
  return nasList;
}
async function nasFile(path) {
  const r = await fetch(`sync/doc?path=${encodeURIComponent(path)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('The NAS did not send this file.');
  return new File([await r.blob()], path.split('/').pop());
}
const isDocument = name => /\.(pdf|pptx?|docx|txt|md)$/i.test(name);
const isScan = name => /\.(pdf|jpe?g|png)$/i.test(name);

/* A list of NAS files to tap, filled when opened. */
function nasPicker(label, wanted, pick) {
  const list = h('div', { className: 'nas-list' });
  const box = h('details', { className: 'nas-picker', ontoggle: async () => {
    if (!box.open) return;
    list.replaceChildren(h('small', {}, 'Looking on your NAS…'));
    const paths = (await nasDocs()).filter(wanted);
    if (!paths.length) return list.replaceChildren(h('small', {}, 'Nothing found. Put your files in “Mes documents” inside your Fichette sync folder on the NAS.'));
    list.replaceChildren(...paths.sort().map(path => h('button', { type: 'button', className: 'link', onclick: async () => {
      toast('Getting the file from your NAS…');
      try { await pick(await nasFile(path)); box.open = false; } catch (e) { toast(e.message); }
    } }, path)));
  } }, h('summary', {}, label), list);
  return box;
}

/* A document without its original gets it by itself when a file of the same name is in the folder. */
const attaching = new Map();
const sameName = path => path.split('/').pop().normalize().toLowerCase();
function autoAttach(d) {
  if (!attaching.has(d.id)) attaching.set(d.id, (async () => {
    const path = (await nasDocs()).find(p => sameName(p) === sameName(d.fileName));
    if (!path) return false;
    await keepOriginal(d, await getSource(d.id), await nasFile(path));
    toast('Original found on your NAS and attached.');
    if (route.page === 'doc' && route.id === d.id) render();
    return true;
  })().catch(e => { toast(e.message); return false; }).finally(() => attaching.delete(d.id)));
  return attaching.get(d.id);
}

/* On the NAS address a web page cannot browse folders: the server looks instead. */
{
  const byHand = originalFinder;
  window.originalFinder = (d, source, done) => {
    if (!onNas) return byHand(d, source, done);
    const name = d.fileName.split('/').pop();
    const status = h('span', {}, 'Looking on your NAS…');
    const input = h('input', { type: 'file', accept: '.pdf,.pptx,.ppt,.docx,.txt,.md', hidden: true, onchange: async () => {
      if (!input.files[0]) return;
      try { await keepOriginal(d, source, input.files[0]); toast('Original attached.'); done(); } catch (e) { toast(e.message); }
    } });
    autoAttach(d).then(found => {
      if (found) return route.page === 'doc' ? null : done();
      status.textContent = nasOld ? 'Your NAS server is out of date: restart the “fichette” container.' : `Put “${name}” in “Mes documents” on your NAS: it will attach by itself.`;
    });
    return h('span', { className: 'finder' }, status, h('label', { className: 'link' }, 'choose the file', input));
  };
}
/* ---------- your notes, redrawn ---------- */
const jpegOf = canvas => canvas.toDataURL('image/jpeg', 0.85);

/* Pictures of the scanned pages, small enough for the AI. */
async function scanImages(file) {
  if (/\.pdf$/i.test(file.name)) {
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    const out = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 8); i++) {
      const page = await pdf.getPage(i), size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1600 / Math.max(size.width, size.height) });
      const canvas = h('canvas', { width: viewport.width, height: viewport.height });
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise;
      out.push(jpegOf(canvas));
    }
    return out;
  }
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = h('canvas', { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return [jpegOf(canvas)];
}

/* Copies what is written, as an indented list. It must not improve it. */
async function transcribe(image) {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    body: JSON.stringify({ model: settings.localModel, stream: false, think: false, options: { temperature: 0, num_ctx: 8192 }, messages: [{ role: 'user',
      content: 'This picture is a page of handwritten notes or a mind map. Copy its text as an indented list: one item per line, two more spaces for each level below. Keep the exact words and language. Do not translate, correct, summarise or add anything. Write [?] for a word you cannot read. Answer with the list only.',
      images: [image.split(',')[1]] }] }),
  });
  if (!res.ok) throw new Error(`The AI on this PC could not read the picture (${res.status}). Choose a model that reads pictures in Settings.`);
  return (await res.json()).message.content.replace(/```\w*/g, '').replace(/\*\*|__/g, '').trim();
}

/* Indented text to the shape of the mind map. Three levels are drawn; deeper lines join the third, so nothing is lost. */
function mapFromText(title, text) {
  const root = { children: [] }, stack = [{ indent: -1, node: root, level: 0 }];
  for (const raw of String(text).split('\n')) {
    const label = raw.trim().replace(/^([-–—•▪◦*+>]|#+)\s*/, '');
    if (!label) continue;
    const indent = raw.replace(/\t/g, '  ').search(/\S/);
    while (stack.at(-1).indent >= indent) stack.pop();
    while (stack.at(-1).level >= 3) stack.pop();
    const node = { label, children: [] };
    stack.at(-1).node.children.push(node);
    stack.push({ indent, node, level: stack.at(-1).level + 1 });
  }
  return { center: title, branches: root.children.map(b => ({ label: b.label, children: b.children.map(c => ({ label: c.label, children: c.children.map(x => x.label) })) })) };
}

function notesPanel(d, source) {
  const pictures = source?.notes || [];
  const area = h('textarea', { rows: 10, value: d.myMapText || '', placeholder: 'One idea per line, two spaces in for each level below:\nPrincipe de vol\n  Portance\n    Angle d’incidence' });
  const save = async change => { Object.assign(d, change); await saveDoc(d); queueAuto(); };
  const add = async file => {
    toast('Adding your notes…');
    try {
      const kept = (await getSource(d.id)) || { id: d.id, pageTexts: [] };
      kept.notes = [...(kept.notes || []), ...await scanImages(file)];
      await saveSource(kept);
      render();
    } catch (e) { toast(e.message); }
  };
  const input = h('input', { type: 'file', accept: 'image/*,.pdf', hidden: true, onchange: () => input.files[0] && add(input.files[0]) });
  const read = h('button', { type: 'button', className: 'btn ghost', onclick: async () => {
    read.disabled = true;
    try {
      const parts = [];
      for (const [i, image] of pictures.entries()) {
        read.textContent = `Reading page ${i + 1} of ${pictures.length}… this is slow`;
        parts.push(await transcribe(image));
      }
      area.value = [area.value.trim(), ...parts].filter(Boolean).join('\n');
      await save({ myMapText: area.value });
      toast('Read. Compare with your notes, correct, then draw.');
    } catch (e) { toast(e.message.includes('fetch') ? 'The AI on this PC is not reachable.' : e.message); }
    read.disabled = false; read.textContent = 'Read my notes with the AI on this PC';
  } }, 'Read my notes with the AI on this PC');
  return h('details', { className: 'notes', open: !!(d.myMapText && !d.myMap) || (pictures.length > 0 && !d.myMap) },
    h('summary', {}, 'My notes'),
    pictures.length > 0 && h('div', { className: 'note-pages' }, pictures.map((src, i) => h('img', { src, alt: `My notes, page ${i + 1}`, onclick: e => e.target.classList.toggle('big') }))),
    h('div', { className: 'row' }, h('label', { className: 'btn ghost' }, 'Add a scan', input),
      pictures.length > 0 && read,
      pictures.length > 0 && h('button', { type: 'button', className: 'link', onclick: async () => { if (!confirm('Remove the scanned pages from this device? The text and the map stay.')) return; delete source.notes; await saveSource(source); render(); } }, 'remove scans')),
    onNas && nasPicker('Take a scan from the NAS', isScan, add),
    area,
    h('div', { className: 'row' }, h('button', { type: 'button', className: 'btn', onclick: async () => {
      const map = mapFromText(d.title, area.value);
      if (!map.branches.length) return toast('Write or read your notes first.');
      await save({ myMapText: area.value, myMap: map, myMapAt: Date.now(), showMyMap: true });
      render();
    } }, 'Draw my mind map')));
}

{
  const drawn = window.mapTab;
  window.mapTab = (d, source) => {
    if (d.id === 'demo') return drawn(d, source);
    const mine = d.myMap && d.showMyMap !== false;
    const choose = (label, value) => h('button', { type: 'button', className: mine === value ? 'chip on' : 'chip', onclick: async () => { d.showMyMap = value; await saveDoc(d); render(); } }, label);
    return h('div', {},
      d.myMap && h('div', { className: 'row' }, choose('From my notes', true), choose('From the document', false)),
      drawn(mine ? { ...d, mindmap: d.myMap } : d, source),
      notesPanel(d, source));
  };
}
