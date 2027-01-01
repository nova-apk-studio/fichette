/* The schemes and the pictures of the source pages. */
'use strict';

/* A scheme described by the AI: steps, a cycle, a comparison or the parts of a whole. */
function scheme(diagram) {
  if (!diagram || diagram.kind === 'none' || !diagram.items?.length) return null;
  return h('figure', { className: `scheme ${diagram.kind}` },
    h('figcaption', {}, diagram.title),
    h('ol', {}, diagram.items.slice(0, 8).map(it => h('li', {}, h('b', {}, it.label), it.detail && h('span', {}, it.detail)))),
    diagram.kind === 'cycle' && h('p', {}, '↻ then it starts again'));
}

async function renderPage(source, n, width, quality = 0.85) {
  if (!source.pdf && source.images?.[n]) return trimmedPicture(source.images[n]);
  if (!source.pdf) return null;
  const page = await (await pdfOf(source.pdf)).getPage(n);
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = h('canvas', { width: viewport.width, height: viewport.height });
  // 'print' keeps rendering even when the tab is in the background.
  await page.render({ canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise;
  return withoutMargins(canvas).toDataURL('image/jpeg', quality);
}

/* Pictures load when you scroll to them. */
let renderQueue = Promise.resolve();
function illustrations(d, source, pages) {
  if (!source || !(source.pdf || source.images)) return null;
  const shown = pages.filter(n => source.pdf || source.images[n]).slice(0, 2);
  if (!shown.length) return null;
  // folded until you open them; a picture is only made once it is on screen
  return h('details', { className: 'previews' }, h('summary', {}, 'Original pages'), h('div', { className: 'thumbs' }, shown.map(n => {
    const img = h('img', { alt: `${unitOf(d.fileName)} ${n} of the document` });
    const button = h('button', { onclick: () => showSource(d, source, n, pages) }, img, h('span', {}, `${unitOf(d.fileName) === 'Page' ? 'p' : unitOf(d.fileName)} ${n}`));
    const seen = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      seen.disconnect();
      renderQueue = renderQueue.then(async () => { const url = await renderPage(source, n, 1300); if (url) img.src = url; }).catch(console.warn);
    }, { rootMargin: '400px' });
    seen.observe(button);
    return button;
  })));
}
