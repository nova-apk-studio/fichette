/* Keeps the original document and lets you read it beside the fiches. */
'use strict';

/* PowerPoint → PDF, done by the PowerPoint on this PC through the local launcher. */
async function slidesToPdf(file, signal) {
  const ext = file.name.split('.').pop().toLowerCase();
  let res;
  try { res = await fetch(`${HELPER}convert?ext=${ext}`, { method: 'POST', headers: { 'X-Fichette': '1' }, body: file, signal }); }
  catch (e) { signal?.throwIfAborted(); throw new Error('PowerPoint could not be reached: the helper on your laptop is not running.'); }
  if (!res.ok) throw new Error(`PowerPoint could not convert this deck. ${res.status === 500 ? (await res.text()).slice(0, 200) : 'Restart your laptop to update the helper.'}`);
  return new Blob([await res.arrayBuffer()], { type: 'application/pdf' });
}
const splitPages = text => text.split(/^--- (?:Slide|Page) \d+ ---$/m).slice(1).map(t => t.trim());
const isPdfName = name => /\.pdf$/i.test(name);
const unitOf = name => /\.pptx?$/i.test(name) ? 'Slide' : 'Page';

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
async function showSource(d, source, page, wanted = []) {
  const turn = ++readerTurn;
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
    wanted.length > 0 && h('div', { className: 'chips' }, h('small', {}, 'This fiche:'), wanted.map(n =>
      h('button', { className: n === page ? 'chip on' : 'chip', onclick: () => go(n) }, `${unit} ${n}`))),
    stage,
    h('div', { className: 'reader-foot' },
      h('button', { className: 'btn ghost', disabled: page <= 1, onclick: () => go(page - 1) }, '← Previous'),
      h('span', {}, `${unit} ${page} of ${total}`),
      h('button', { className: 'btn ghost', disabled: page >= total, onclick: () => go(page + 1) }, 'Next →'),
      (pdfBlob || source.file) && h('button', { className: 'btn', onclick: openFile }, pdfBlob ? 'Open full file ↗' : 'Download file')));
  panel.hidden = false;
  document.body.classList.add('reading');

  if (!pdfBlob && source.images?.[page]) {
    stage.replaceChildren(h('img', { src: source.images[page], alt: `${unit} ${page}` }));
    return;
  }
  if (!pdfBlob) {
    stage.replaceChildren(h('p', { className: 'note' }, 'Slide pictures are not available (start the app with “Start Fichette.cmd” and have PowerPoint installed). Here is the text of the slide:'),
      h('pre', {}, source.pageTexts[page - 1] || '(no text on this slide)'));
    return;
  }
  try {
    const pdfPage = await (await pdfOf(pdfBlob)).getPage(page);
    if (turn !== readerTurn) return;
    const scale = (Math.max(320, stage.clientWidth - 24) / pdfPage.getViewport({ scale: 1 }).width) * Math.min(2, devicePixelRatio || 1);
    const viewport = pdfPage.getViewport({ scale });
    const canvas = h('canvas', { width: viewport.width, height: viewport.height });
    await pdfPage.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (turn === readerTurn) stage.replaceChildren(canvas);
  } catch (e) {
    stage.replaceChildren(h('p', { className: 'error' }, `This page could not be displayed: ${e.message}`));
  }
}
