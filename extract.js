/* Reads PDF and PPTX files in the browser. Nothing here touches the network. */
'use strict';

/* Minimal ZIP reader: only reads the parts it needs, so very large decks stay fast. */
async function openZip(file) {
  const tailStart = Math.max(0, file.size - 65557);
  const tail = new DataView(await file.slice(tailStart).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This file is not a valid .pptx (it may be damaged or password protected).');
  const count = tail.getUint16(end + 10, true);
  const dirSize = tail.getUint32(end + 12, true);
  const dirOffset = tail.getUint32(end + 16, true);
  const dir = new DataView(await file.slice(dirOffset, dirOffset + dirSize).arrayBuffer());
  const entries = new Map();
  let p = 0;
  for (let i = 0; i < count && p + 46 <= dir.byteLength; i++) {
    const method = dir.getUint16(p + 10, true);
    const csize = dir.getUint32(p + 20, true);
    const size = dir.getUint32(p + 24, true);
    const nameLen = dir.getUint16(p + 28, true);
    const extraLen = dir.getUint16(p + 30, true);
    const commentLen = dir.getUint16(p + 32, true);
    const offset = dir.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLen));
    entries.set(name, { method, csize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  async function blob(name) {
    const e = entries.get(name);
    if (!e) return null;
    const head = new DataView(await file.slice(e.offset, e.offset + 30).arrayBuffer());
    const start = e.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = file.slice(start, start + e.csize);
    if (e.method === 0) return raw;
    return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
  }
  return { entries, blob, text: async n => { const b = await blob(n); return b ? b.text() : ''; } };
}

function xmlText(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  return [...doc.getElementsByTagName('a:p')]
    .map(p => [...p.getElementsByTagName('a:t')].map(t => t.textContent).join(''))
    .filter(s => s.trim())
    .join('\n');
}

async function readPptx(file, onStep) {
  const zip = await openZip(file);
  const num = n => Number(n.match(/(\d+)\.xml$/)[1]);
  const slides = [...zip.entries.keys()]
    .filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => num(a) - num(b));
  // Slide file numbers do not always follow the on-screen order: use the deck's own list.
  const pres = new DOMParser().parseFromString(await zip.text('ppt/presentation.xml'), 'application/xml');
  const rels = new DOMParser().parseFromString(await zip.text('ppt/_rels/presentation.xml.rels'), 'application/xml');
  const target = new Map([...rels.getElementsByTagName('Relationship')]
    .map(r => [r.getAttribute('Id'), 'ppt/' + r.getAttribute('Target').replace(/^\/?(ppt\/)?/, '')]));
  const ordered = [...pres.getElementsByTagName('p:sldId')]
    .map(s => target.get(s.getAttribute('r:id'))).filter(n => zip.entries.has(n));
  const list = ordered.length ? ordered : slides;

  const out = [];
  for (let i = 0; i < list.length; i++) {
    onStep?.(`Reading slide ${i + 1} of ${list.length}`);
    let text = xmlText(await zip.text(list[i]));
    const relName = list[i].replace('slides/', 'slides/_rels/') + '.rels';
    const notes = (await zip.text(relName)).match(/notesSlide\d+\.xml/);
    if (notes) {
      const n = xmlText(await zip.text('ppt/notesSlides/' + notes[0])).replace(/^\d+$/gm, '').trim();
      if (n) text += '\n[Speaker notes] ' + n;
    }
    out.push(`--- Slide ${i + 1} ---\n${text}`);
  }
  return { text: out.join('\n'), pages: list.length, zip };
}

/* The slide files of a deck, in on-screen order. */
async function slideList(zip) {
  const num = n => Number(n.match(/(\d+)\.xml$/)[1]);
  const slides = [...zip.entries.keys()]
    .filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => num(a) - num(b));
  // Slide file numbers do not always follow the on-screen order: use the deck's own list.
  const pres = new DOMParser().parseFromString(await zip.text('ppt/presentation.xml'), 'application/xml');
  const rels = new DOMParser().parseFromString(await zip.text('ppt/_rels/presentation.xml.rels'), 'application/xml');
  const target = new Map([...rels.getElementsByTagName('Relationship')]
    .map(r => [r.getAttribute('Id'), 'ppt/' + r.getAttribute('Target').replace(/^\/?(ppt\/)?/, '')]));
  const ordered = [...pres.getElementsByTagName('p:sldId')]
    .map(s => target.get(s.getAttribute('r:id'))).filter(n => zip.entries.has(n));
  return ordered.length ? ordered : slides;
}

const TOC_TITLE = /^(sommaire|table des mati[eè]res|table of contents|contents|agenda|plan( du cours)?)(\s*\(?(suite|\d+\s*\/\s*\d+|\d+)\)?)?\s*:?$/i;

/* The lines of one slide with their indentation, read column by column, top to bottom. */
function slideLines(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const boxes = ['p:sp', 'p:graphicFrame'].flatMap(tag => [...doc.getElementsByTagName(tag)]).map((shape, order) => {
    const kind = shape.getElementsByTagName('p:ph')[0]?.getAttribute('type') || '';
    const off = shape.getElementsByTagName('a:off')[0];
    const lines = [...shape.getElementsByTagName('a:p')].flatMap(p => {
      const pr = p.getElementsByTagName('a:pPr')[0];
      const level = Number(pr?.getAttribute('lvl') || 0), margin = Number(pr?.getAttribute('marL') || 0);
      const text = [...p.getElementsByTagName('*')].map(e => e.tagName === 'a:t' ? e.textContent : e.tagName === 'a:br' ? '\n' : e.tagName === 'a:tab' && e.parentNode.tagName !== 'a:tabLst' ? '\t' : '').join('');
      return text.split('\n').map(t => ({ text: t.trim(), level, margin }));
    }).filter(l => l.text && !/^[\d\s./-]+$/.test(l.text));
    return { kind, order, lines, column: Math.round(Number(off?.getAttribute('x') || 0) / 3e6), y: Number(off?.getAttribute('y') || 0) };
  }).filter(b => !['ftr', 'dt', 'sldNum'].includes(b.kind));
  boxes.sort((a, b) => a.column - b.column || a.y - b.y || a.order - b.order);
  const lines = boxes.flatMap(b => b.lines.map(l => ({ ...l, title: /title/i.test(b.kind) })));
  return { lines, titled: boxes.some(b => /title/i.test(b.kind) && b.lines.length) };
}

/* Turns { text, level, margin } lines into the outline text, sub-headings indented. */
function outlineText(found, step) {
  let lines = found.filter(l => !TOC_TITLE.test(l.text) && l.text.length < 90 && !/confidenti|propri[eé]t|copyright|©/i.test(l.text))
    .map(l => ({ ...l, text: l.text.replace(/(\s*([.·…]\s*){2,}\d*|\t\s*\d*)$/, '').replace(/\t/g, ' ').replace(/^\s*[•▪◦‣●■➢►*>–—-]+\s*/, '').trim() })).filter(l => l.text);
  // Page numbers written after a plain space: removed only when nearly every line ends with one.
  if (lines.filter(l => /\s\d{1,4}$/.test(l.text)).length > lines.length * 0.7) lines = lines.map(l => ({ ...l, text: l.text.replace(/\s+\d{1,4}$/, '') }));
  if (lines.length < 2) return '';
  const level = Math.min(...lines.map(l => l.level)), margin = Math.min(...lines.map(l => l.margin));
  return lines.map(l => (l.level > level || l.margin > margin + step ? '  ' : '') + l.text).join('\n');
}

async function pptxOutline(file) {
  const zip = await openZip(file);
  const list = await slideList(zip);
  const found = [];
  for (const name of list.slice(0, 12)) {
    const slide = slideLines(await zip.text(name));
    const headed = slide.lines.some(l => TOC_TITLE.test(l.text));
    // A second page of contents often has no title: short lines only, right after the first.
    const more = found.length && !slide.titled && slide.lines.length >= 3 && slide.lines.every(l => l.text.length < 70);
    if (headed || more) found.push(...slide.lines);
    else if (found.length) break;
  }
  return outlineText(found, 200000);
}

/* The lines of one PDF page with their left position, read column by column, top to bottom. */
async function pdfLines(page) {
  const half = page.getViewport({ scale: 1 }).width / 2;
  const items = (await page.getTextContent()).items.filter(t => t.str.trim())
    .map(t => ({ s: t.str, x: t.transform[4], y: t.transform[5], end: t.transform[4] + t.width }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const t of items) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row.y - t.y) < 3) row.items.push(t); else rows.push({ y: t.y, items: [t] });
  }
  const lines = [];
  for (const row of rows) {
    let line = null;
    for (const t of row.items.sort((a, b) => a.x - b.x)) {
      // A wide gap starts another column, unless what follows is only a page number.
      if (line && (t.x - line.end < 40 || /^[\s.·…\d]+$/.test(t.s))) { line.text += (t.x - line.end > 1 ? ' ' : '') + t.s; line.end = t.end; }
      else lines.push(line = { text: t.s, margin: t.x, end: t.end, y: row.y, level: 0 });
    }
  }
  return lines.map(l => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim(), column: l.margin > half ? 1 : 0 }))
    .filter(l => l.text && !/^[\d\s./-]+$/.test(l.text))
    .sort((a, b) => a.column - b.column || b.y - a.y)
    .map(l => ({ ...l, margin: l.margin - l.column * half }));
}

async function pdfOutline(file) {
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  const found = [];
  for (let i = 1; i <= Math.min(12, pdf.numPages); i++) {
    const lines = await pdfLines(await pdf.getPage(i));
    const at = lines.findIndex(l => TOC_TITLE.test(l.text));
    const listed = lines.filter(l => /\s\d{1,4}$|^\d+(\.\d+)*[.)]?\s/.test(l.text)).length;
    if (at >= 0) found.push(...lines.slice(found.length ? 0 : at));
    else if (found.length && listed >= 3 && listed >= lines.length * 0.7) found.push(...lines);
    else if (found.length) break;
  }
  const written = outlineText(found, 12);
  if (written) return written;
  // No contents page: use the bookmarks of the PDF, when they are real headings.
  const marks = (await pdf.getOutline()) || [];
  const flat = marks.flatMap(m => [{ text: m.title, level: 0 }, ...(m.items || []).map(c => ({ text: c.title, level: 1 }))])
    .filter(l => !/^(slide|diapositive|page)\s*\d+/i.test(l.text)).map(l => ({ ...l, margin: 0 }));
  return outlineText(flat, 0);
}

/* The table of contents of a document, or '' when none can be read (for instance one made of a picture). */
/* Lines typed under a "Sommaire" title, up to the first long line or the first heading seen again. */
function typedContents(lines) {
  const at = lines.findIndex(l => TOC_TITLE.test(l.text));
  if (at < 0) return [];
  const found = [], seen = new Set();
  const bare = t => t.replace(/[\s.·…\d]+$/, '').replace(/^[\s\d.)-]+/, '').toLowerCase();
  for (const l of lines.slice(at + 1, at + 120)) {
    if (l.text.length >= 90 || seen.has(bare(l.text))) break;
    seen.add(bare(l.text)); found.push(l);
  }
  return found;
}

async function docxOutline(file) {
  const xml = new DOMParser().parseFromString(await (await openZip(file)).text('word/document.xml'), 'application/xml');
  const lines = [...xml.getElementsByTagName('w:p')].map(p => {
    const value = (tag, attribute) => p.getElementsByTagName(tag)[0]?.getAttribute(attribute) || '';
    const text = [...p.getElementsByTagName('*')].map(e => e.tagName === 'w:t' ? e.textContent : e.tagName === 'w:tab' && e.parentNode.tagName !== 'w:tabs' ? '\t' : '').join('').trim();
    return { text, style: value('w:pStyle', 'w:val'), level: Number(value('w:ilvl', 'w:val') || 0), margin: Number(value('w:ind', 'w:left') || value('w:ind', 'w:start') || 0) };
  }).filter(l => l.text);
  // Word's own table of contents first, then what is typed under "Sommaire", then the heading styles.
  const styled = pattern => lines.map(l => ({ text: l.text, level: Number(l.style.match(pattern)?.[1] || 0), margin: 0 })).filter(l => l.level === 1 || l.level === 2);
  return outlineText(styled(/^(?:TOC|TM)\s*(\d)$/i), 0) || outlineText(typedContents(lines), 200) || outlineText(styled(/^(?:Heading|Titre)\s*(\d)$/i), 0);
}

async function textOutline(file) {
  const raw = (await file.text()).split('\n').filter(l => l.trim());
  const lines = raw.map(l => ({ text: l.trim().replace(/^#+\s*|^[-*+]\s+/, ''), level: 0, margin: l.replace(/\t/g, '  ').search(/\S/), head: /^#/.test(l) }));
  // A Markdown heading ends the list typed under "Sommaire".
  const at = lines.findIndex(l => TOC_TITLE.test(l.text)), next = lines.findIndex((l, i) => i > at && l.head);
  const typed = outlineText(typedContents(at >= 0 && next > at ? lines.slice(0, next) : lines), 1);
  if (typed) return typed;
  let heads = raw.map(l => l.match(/^(#{1,4})\s+(.+?)\s*#*$/)).filter(Boolean).map(m => ({ text: m[2], level: m[1].length, margin: 0 }));
  if (heads.filter(h => h.level === 1).length === 1) heads = heads.filter(h => h.level > 1); // the single top title is the document's name
  const top = Math.min(...heads.map(h => h.level));
  return outlineText(heads.filter(h => h.level <= top + 1), 0);
}

/* The table of contents of a document, or '' when none can be read (for instance one made of a picture). */
async function readOutline(file) {
  const read = { pptx: pptxOutline, pdf: pdfOutline, docx: docxOutline, txt: textOutline, md: textOutline }[file.name.split('.').pop().toLowerCase()];
  return read ? read(file) : '';
}

/* The largest pictures of a deck (diagrams, photos), shrunk for the online AI. */
async function pptxImages(zip, max = 16) {
  const media = [...zip.entries]
    .filter(([n, e]) => /^ppt\/media\/.*\.(png|jpe?g)$/i.test(n) && e.size > 25000)
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, max);
  const images = [];
  for (const [name] of media) {
    try {
      const bmp = await createImageBitmap(await zip.blob(name));
      const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k));
      c.height = Math.max(1, Math.round(bmp.height * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      images.push(c.toDataURL('image/jpeg', 0.8).split(',')[1]);
    } catch { /* unreadable picture: skip it */ }
  }
  return images;
}

async function readPdf(file, onStep) {
  if (!window.pdfjsLib) throw new Error('The PDF reader did not load. Check your internet connection and reload the page.');
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  const out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    onStep?.(`Reading page ${i} of ${pdf.numPages}`);
    const content = await (await pdf.getPage(i)).getTextContent();
    out.push(`--- Page ${i} ---\n` + content.items.map(t => t.str + (t.hasEOL ? '\n' : ' ')).join(''));
  }
  return { text: out.join('\n'), pages: pdf.numPages };
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/* Returns { text, pages, pdfBase64?, images? }. `online` adds what only the online AI uses. */
/* Word and text files have no pages: cut them into page-sized pieces so cards can point to a place. */
function asPages(text) {
  const parts = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if (cur && cur.length + line.length > 3000) { parts.push(cur); cur = ''; }
    cur += line + '\n';
  }
  if (cur.trim()) parts.push(cur);
  return { text: parts.map((p, i) => `--- Page ${i + 1} ---\n${p}`).join('\n'), pages: parts.length };
}

async function readDocx(file) {
  const xml = new DOMParser().parseFromString(await (await openZip(file)).text('word/document.xml'), 'application/xml');
  return [...xml.getElementsByTagName('w:p')]
    .map(p => [...p.getElementsByTagName('w:t')].map(t => t.textContent).join(''))
    .filter(s => s.trim()).join('\n');
}

/* Returns { text, pages, pdfBase64?, images? }. `online` adds what only the online AI uses. */
async function readDocument(file, online, onStep) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (ext === 'ppt') throw new Error('Old .ppt format: open it in PowerPoint, choose “Save as” → .pptx, then import that copy.');
  if (ext === 'pptx') {
    const d = await readPptx(file, onStep);
    const images = online ? await pptxImages(d.zip) : [];
    if (!d.text.replace(/--- Slide \d+ ---/g, '').trim() && !images.length) throw new Error('No readable text in this deck.');
    return { text: d.text, pages: d.pages, images };
  }
  if (ext === 'pdf') {
    const d = await readPdf(file, onStep);
    // Sending the PDF itself lets the online AI see diagrams and scanned pages.
    const whole = online && file.size <= 20e6 && d.pages <= 600;
    if (!whole && d.text.replace(/--- Page \d+ ---/g, '').trim().length < 40) {
      throw new Error('This PDF has no readable text (scanned images). Use ChatGPT and attach the file there.');
    }
    return { ...d, pdfBase64: whole ? await fileToBase64(file) : null };
  }
  if (['docx', 'txt', 'md'].includes(ext)) {
    const d = asPages(ext === 'docx' ? await readDocx(file) : await file.text());
    if (!d.pages) throw new Error('No readable text in this file.');
    return d;
  }
  throw new Error('Please import a PDF, PowerPoint, Word (.docx) or text file.');
}
