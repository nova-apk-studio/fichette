/* Keeps the original document and lets you read it beside the fiches. */
'use strict';

/* PowerPoint → PDF, done by the PowerPoint on this PC through the local launcher. */
async function slidesToPdf(file, signal) {
  const ext = file.name.split('.').pop().toLowerCase();
  // At the NAS address, the laptop's own helper is asked: PowerPoint is there, not on the NAS.
  const fromNas = /^fichette\..+\.ts\.net$/.test(location.hostname) && /Windows/.test(navigator.userAgent);
  const url = `${fromNas ? 'http://localhost:8791/' : HELPER || '/'}convert?ext=${ext}`;
  let res;
  try { res = await fetch(url, { method: 'POST', headers: { 'X-Fichette': '1' }, body: file, signal }); }
  catch (e) { signal?.throwIfAborted(); throw new Error('PowerPoint could not be reached from this page.'); }
  if (!res.ok) throw new Error('PowerPoint could not convert this deck.');
  return new Blob([await res.arrayBuffer()], { type: 'application/pdf' });
}

const splitPages = text => text.split(/^--- (?:Slide|Page) \d+ ---$/m).slice(1).map(t => t.trim());
const isPdfName = name => /\.pdf$/i.test(name);
const unitOf = name => isPdfName(name) ? 'Page' : 'Slide';

/* ---------- finding the original again, in your documents folder (on the NAS for instance) ---------- */
async function searchFolder(dir, name, depth = 0, path = '', found = []) {
  try {
    for await (const [entry, handle] of dir.entries()) {
      if (/^[#@$.~]/.test(entry)) continue; // recycle bins, system and temporary files
      if (handle.kind === 'directory') { if (depth < 8) await searchFolder(handle, name, depth + 1, `${path}${entry}/`, found); }
      else if (entry.toLowerCase() === name) found.push({ path: path + entry, handle });
    }
  } catch (e) { if (!depth) throw e; console.warn(e); } // a locked sub-folder is skipped
  return found;
}

/* The file of the same name; among several, the one with the same size, then the same sub-folder. */
async function findInFolder(dir, d) {
  const wanted = d.fileName.toLowerCase();
  const found = await searchFolder(dir, wanted.split('/').pop());
  let best = null, bestScore = -1;
  for (const f of found) {
    const file = await f.handle.getFile();
    const score = (d.fileSize === file.size ? 2 : 0) + (f.path.toLowerCase().endsWith(wanted) ? 1 : 0);
    if (score > bestScore) { best = file; bestScore = score; }
  }
  return best;
}

/* Keeps the file beside the cards, without running the AI again. */
async function keepOriginal(d, source, file) {
  const kept = source || { id: d.id };
  delete kept.pictureError; delete kept.making;
  kept.file = file;
  if (isPdfName(file.name)) kept.pdf = file;
  // An old .ppt has no readable text before conversion. Other slides get their pictures when you read them,
  // so attaching never waits for PowerPoint.
  else if (/\.ppt$/i.test(file.name)) kept.pdf = await slidesToPdf(file);
  if (!kept.pageTexts) {
    const readable = /\.ppt$/i.test(file.name) ? new File([kept.pdf], 'deck.pdf') : file;
    kept.pageTexts = splitPages((await readDocument(readable, false)).text);
  }
  await saveSource(kept);
  window.originals?.send(); // on the NAS address, your other devices can then fetch it
}

/* One button that looks for the file, and a link to pick it by hand. */
function originalFinder(d, source, done) {
  const name = d.fileName.split('/').pop();
  const attach = async file => {
    toast('Importing the file…');
    try { await keepOriginal(d, source, file); toast('Original attached.'); done(); } catch (e) { toast(e.message); }
  };
  const input = h('input', { type: 'file', accept: '.pdf,.pptx,.ppt,.docx,.txt,.md', hidden: true, onchange: () => input.files[0] && attach(input.files[0]) });
  const search = async change => {
    try {
      let dir = change ? null : await getMeta('originalsDir');
      if (!dir) { toast('Choose the folder of your documents on the NAS.'); dir = await showDirectoryPicker({ id: 'fichette-originals' }); }
      if (await dir.requestPermission({ mode: 'read' }) !== 'granted') return toast('The folder was not opened.');
      await setMeta('originalsDir', dir);
      toast(`Looking for ${name} in “${dir.name}”…`);
      const file = await findInFolder(dir, d);
      if (!file) return toast(`${name} is not in “${dir.name}”. Use “other folder” or “choose the file”.`);
      await attach(file);
    } catch (e) { if (e.name !== 'AbortError') toast(`The folder could not be read: ${e.message}`); }
  };
  const canSearch = !!window.showDirectoryPicker; // phones cannot open a folder from a web page
  return h('span', { className: 'finder' },
    canSearch && h('button', { className: 'link', onclick: () => search(false) }, 'Find it'),
    canSearch && h('button', { className: 'link', onclick: () => search(true) }, 'other folder'),
    h('label', { className: 'link' }, 'choose the file', input));
}

/* When a fiche has no page numbers, find the pages sharing the most words with it. */
function guessPages(fiche, pageTexts) {
  const words = s => new Set((s.toLowerCase().match(/\p{L}{5,}/gu) || []));
  const wanted = words([fiche.title, fiche.essence, ...fiche.key_points].join(' '));
  return pageTexts
    .map((t, i) => ({ n: i + 1, score: [...words(t)].filter(w => wanted.has(w)).length }))
    .filter(p => p.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3).map(p => p.n).sort((a, b) => a - b);
}

function pagesFor(fiche, source) {
  const total = source?.pageTexts?.length || Infinity;
  const stated = [...new Set(fiche.pages || [])].filter(n => Number.isInteger(n) && n >= 1 && n <= total).sort((a, b) => a - b);
  if (stated.length) return { pages: stated, guessed: false };
  return { pages: source?.pageTexts ? guessPages(fiche, source.pageTexts) : [], guessed: true };
}

let openPdf = { blob: null, doc: null };
async function pdfOf(blob) {
  if (openPdf.blob !== blob) openPdf = { blob, doc: await pdfjsLib.getDocument({ data: await blob.arrayBuffer(), isEvalSupported: false }).promise };
  return openPdf.doc;
}

function closeReader() {
  document.getElementById('reader').hidden = true;
  document.body.classList.remove('reading');
}

/* The side panel: the real page on the right, your fiche stays on the left. */
let readerTurn = 0;

/* Cuts the empty border around a page so the writing is shown larger. Specks, crop marks near the edge
   and a lone page number at the top or bottom do not count as writing. */
function withoutMargins(canvas) {
  const { width, height } = canvas;
  const scale = Math.min(1, 500 / width), w = Math.round(width * scale), ht = Math.round(height * scale);
  const small = h('canvas', { width: w, height: ht });
  small.getContext('2d').drawImage(canvas, 0, 0, w, ht);
  const px = small.getContext('2d').getImageData(0, 0, w, ht).data;
  const edge = Math.max(2, Math.round(w * 0.015));
  // the paper colour: the one met most often just inside the edges
  const seen = new Map();
  const sample = (x, y) => { const i = (y * w + x) * 4, key = [px[i], px[i + 1], px[i + 2]].map(v => v >> 4).join(); const e = seen.get(key) || [0, i]; e[0]++; seen.set(key, e); };
  for (let x = edge; x < w - edge; x++) { sample(x, edge); sample(x, ht - 1 - edge); }
  for (let y = edge; y < ht - edge; y++) { sample(edge, y); sample(w - 1 - edge, y); }
  const paper = [...seen.values()].sort((a, b) => b[0] - a[0])[0][1];
  const ink = (x, y) => { const i = (y * w + x) * 4; return Math.abs(px[i] - px[paper]) + Math.abs(px[i + 1] - px[paper + 1]) + Math.abs(px[i + 2] - px[paper + 2]) > 60; };

  // bands of written rows, with how far each one spreads sideways
  const bands = [];
  for (let y = edge; y < ht - edge; y++) {
    let count = 0, first = w, last = 0;
    for (let x = edge; x < w - edge; x++) if (ink(x, y)) { count++; first = Math.min(first, x); last = x; }
    if (count < 2) continue;
    const band = bands.at(-1);
    if (band && y - band.bottom <= 2) { band.bottom = y; band.left = Math.min(band.left, first); band.right = Math.max(band.right, last); }
    else bands.push({ top: y, bottom: y, left: first, right: last });
  }
  const lone = (b, next) => next && b.bottom - b.top < ht * 0.03 && b.right - b.left < w * 0.2 && Math.max(next.top - b.bottom, b.top - next.bottom) > ht * 0.03;
  while (lone(bands[0] ?? {}, bands[1])) bands.shift();
  while (lone(bands.at(-1) ?? {}, bands.at(-2))) bands.pop();
  if (!bands.length) return canvas; // an empty page

  const pad = w * 0.008, at = v => Math.round(v / scale);
  const left = Math.max(0, at(Math.min(...bands.map(b => b.left)) - pad)), right = Math.min(width, at(Math.max(...bands.map(b => b.right)) + 1 + pad));
  const top = Math.max(0, at(bands[0].top - pad)), bottom = Math.min(height, at(bands.at(-1).bottom + 1 + pad));
  if (right - left < width * 0.2 || bottom - top < height * 0.05) return canvas;
  const cut = h('canvas', { width: right - left, height: bottom - top });
  cut.getContext('2d').drawImage(canvas, left, top, cut.width, cut.height, 0, 0, cut.width, cut.height);
  return cut;
}

/* The same for a page kept as a picture (synced from another device). */
async function trimmedPicture(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = h('canvas', { width: img.naturalWidth, height: img.naturalHeight });
  canvas.getContext('2d').drawImage(img, 0, 0);
  const cut = withoutMargins(canvas);
  return cut === canvas ? url : cut.toDataURL('image/jpeg', 0.9);
}
async function showSource(d, source, page, wanted = []) {
  const turn = ++readerTurn;
  await window.originals?.fill(d, source);
  if (turn !== readerTurn) return;
  const panel = document.getElementById('reader');
  const pdfBlob = source.pdf;
  const total = source.pageTexts.length;
  const unit = unitOf(d.fileName);
  page = Math.min(Math.max(1, page), total);
  const go = n => showSource(d, source, n, wanted);
  const openFile = () => {
    const url = URL.createObjectURL(pdfBlob || source.file);
    if (pdfBlob) window.open(`${url}#page=${page}`, '_blank');
    else h('a', { href: url, download: d.fileName }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const stage = h('div', { className: 'stage' }, h('p', {}, 'Opening…'));
  panel.replaceChildren(
    h('div', { className: 'reader-head' },
      h('div', {}, h('small', {}, 'Reading the source'), h('b', {}, d.fileName)),
      h('button', { className: 'icon', title: 'Close', 'aria-label': 'Close source', onclick: closeReader }, '✕')),
    wanted.length ? h('div', { className: 'chips' }, h('small', {}, 'This fiche:'), wanted.map(n =>
      h('button', { className: n === page ? 'chip on' : 'chip', onclick: () => go(n) }, `${unit} ${n}`))) : '',
    stage,
    h('div', { className: 'reader-foot' },
      h('button', { className: 'btn ghost', disabled: page <= 1, onclick: () => go(page - 1) }, '← Previous'),
      h('span', {}, `${unit} ${page} of ${total}`),
      h('button', { className: 'btn ghost', disabled: page >= total, onclick: () => go(page + 1) }, 'Next →'),
      (pdfBlob || source.file) && h('button', { className: 'btn', onclick: openFile }, pdfBlob ? 'Open full file ↗' : 'Download file')));
  panel.hidden = false;
  document.body.classList.add('reading');

  const finder = () => h('p', { className: 'note' }, 'Original not on this device. ', originalFinder(d, source, () => go(page)));
  if (!pdfBlob && source.images?.[page]) {
    const picture = h('img', { src: source.images[page], alt: ` ${page}` });
    stage.replaceChildren(picture, source.file ? '' : finder());
    trimmedPicture(source.images[page]).then(url => { picture.src = url; }).catch(console.warn);
    return;
  }
  if (!pdfBlob) {
    const text = h('pre', {}, source.pageTexts[page - 1] || '(no text on this slide)');
    if (!source.file) return stage.replaceChildren(finder(), text);
    // The pictures could not be made at import time: try now from the kept original.
    if (!source.pictureError) {
      stage.replaceChildren(h('p', { className: 'note' }, 'Preparing the slide pictures…'), text);
      try {
        source.making ||= slidesToPdf(source.file);
        const pdf = await source.making;
        if (!source.pdf) { delete source.making; source.pdf = pdf; await saveSource(source); window.originals?.resend(d.id, pdf); }
        if (turn === readerTurn) showSource(d, source, page, wanted);
        return;
      } catch (e) { delete source.making; source.pictureError = e.message; }
      if (turn !== readerTurn) return;
    }
    stage.replaceChildren(h('p', { className: 'note' }, 'No slide pictures yet: they are made by PowerPoint on the laptop, with Start Fichette running and local network access allowed. ',
      h('button', { className: 'link', onclick: () => { delete source.pictureError; go(page); } }, 'Try again')), text);
    return;
  }
  try {
    const pdfPage = await (await pdfOf(pdfBlob)).getPage(page);
    if (turn !== readerTurn) return;
    // sharp on fine screens, even once the margins are cut (capped so a phone can hold it)
    const width = Math.min(2600, Math.max(320, stage.clientWidth) * Math.min(3, devicePixelRatio || 1) * 1.8);
    const scale = width / pdfPage.getViewport({ scale: 1 }).width;
    const viewport = pdfPage.getViewport({ scale });
    const canvas = h('canvas', { width: viewport.width, height: viewport.height });
    await pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (turn === readerTurn) stage.replaceChildren(withoutMargins(canvas));
  } catch (e) {
    stage.replaceChildren(h('p', { className: 'error' }, `This page could not be displayed: ${e.message}`));
  }
}
