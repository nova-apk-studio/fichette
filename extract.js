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
