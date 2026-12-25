/* The readable mind map, the schemes and the pictures of the source pages. */
'use strict';

/* Built from the fiches, so it carries real information and fits a phone screen. */
function mindmapView(d) {
  const groups = d.fiches.map((f, i) => {
    const essence = /^From p\./.test(f.essence) ? '' : f.essence;
    const points = f.key_points.slice(0, 4);
    return h('details', { className: 'node', open: d.fiches.length <= 12 || i < 4, style: `--c:${COLORS[i % COLORS.length]}` },
      h('summary', {}, h('span', {}, f.emoji), h('b', {}, f.title)),
      essence && h('p', {}, essence),
      points.length > 0 && h('ul', {}, points.map(p => h('li', {}, p))),
      h('button', { className: 'link', onclick: async () => {
        go('doc', { id: d.id, tab: 'fiches' });
        setTimeout(() => document.getElementById(`fiche-${i}`)?.scrollIntoView(), 400);
      } }, 'Open the card →'));
  });
  const toggle = open => () => groups.forEach(g => g.open = open);
  return [
    h('div', { className: 'row end' }, h('button', { className: 'chip', onclick: toggle(true) }, 'Open all'), h('button', { className: 'chip', onclick: toggle(false) }, 'Close all')),
    h('div', { className: 'mind' },
      h('div', { className: 'root' }, h('b', {}, `${d.emoji} ${d.title}`), h('p', {}, d.summary)),
      h('div', { className: 'branches' }, groups)),
  ];
}

/* A scheme described by the AI: steps, a cycle, a comparison or the parts of a whole. */
function scheme(diagram) {
  if (!diagram || diagram.kind === 'none' || !diagram.items?.length) return null;
  return h('figure', { className: `scheme ${diagram.kind}` },
    h('figcaption', {}, diagram.title),
    h('ol', {}, diagram.items.slice(0, 8).map(it => h('li', {}, h('b', {}, it.label), it.detail && h('span', {}, it.detail)))),
    diagram.kind === 'cycle' && h('p', {}, '↻ then it starts again'));
}

async function renderPage(source, n, width) {
  if (source.images?.[n]) return source.images[n];
  if (!source.pdf) return null;
  const page = await (await pdfOf(source.pdf)).getPage(n);
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  const canvas = h('canvas', { width: viewport.width, height: viewport.height });
  // 'print' keeps rendering even when the tab is in the background.
  await page.render({ canvasContext: canvas.getContext('2d'), viewport, intent: 'print' }).promise;
  return canvas.toDataURL('image/jpeg', 0.62);
}

/* Pictures load when you scroll to them. */
let renderQueue = Promise.resolve();
function illustrations(d, source, pages) {
  if (!source || !(source.pdf || source.images)) return null;
  const shown = pages.filter(n => source.pdf || source.images[n]).slice(0, 2);
  if (!shown.length) return null;
  return h('div', { className: 'thumbs' }, shown.map(n => {
    const img = h('img', { alt: `${unitOf(d.fileName)} ${n} of the document` });
    const button = h('button', { onclick: () => showSource(d, source, n, pages) }, img, h('span', {}, `${unitOf(d.fileName)} ${n}`));
    const seen = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      seen.disconnect();
      renderQueue = renderQueue.then(async () => { const url = await renderPage(source, n, 640); if (url) img.src = url; }).catch(console.warn);
    }, { rootMargin: '400px' });
    seen.observe(button);
    return button;
  }));
}
