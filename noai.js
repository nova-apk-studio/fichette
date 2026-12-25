/* No-AI mode: builds fiches from the document's own headings and lines.
   Nothing is invented, researched or sent anywhere. */
'use strict';

const BOILERPLATE_SHARE = 0.4; // a line on this share of pages is a header or footer

function pagesOf(text) {
  const pages = text.split(/^--- (?:Slide|Page) \d+ ---$/m).slice(1)
    .map((t, i) => ({ n: i + 1, lines: t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length > 1 && !/^[\d\s./-]+$/.test(l)) }));
  const seen = new Map();
  for (const p of pages) for (const l of new Set(p.lines)) seen.set(l, (seen.get(l) || 0) + 1);
  const limit = Math.max(3, pages.length * BOILERPLATE_SHARE);
  for (const p of pages) p.lines = p.lines.filter(l => seen.get(l) <= limit);
  return pages.filter(p => p.lines.length);
}

/* "ABC : meaning", "Term: meaning" and "Full Name (ABC)" */
function definitionsIn(lines) {
  const found = new Map();
  for (const line of lines) {
    let m = line.match(/^[•\-–▪]?\s*([\p{L}][\p{L}\p{N} '’/&-]{1,40}?)\s*(?::|=)\s+(.{20,220})$/u);
    if (m && m[1].split(' ').length <= 5) found.set(m[1].trim(), m[2].trim());
    for (const a of line.matchAll(/((?:[\p{L}'’-]+\s+){1,7})\(([A-Z][A-Z0-9]{1,6})\)/gu)) {
      const words = a[1].trim().split(/\s+/).slice(-a[2].length);
      if (words.length >= 2 && words[0][0].toUpperCase() === a[2][0]) found.set(a[2], words.join(' '));
    }
  }
  return [...found].map(([term, meaning]) => ({ term, meaning }));
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

function generateWithoutAI(doc, fileName) {
  const pages = pagesOf(doc.text);
  if (!pages.length) throw new Error('No readable text: this document is probably made of images. It needs one of the AI modes.');

  // Consecutive pages with the same heading make one fiche.
  const topics = [];
  for (const p of pages) {
    const title = p.lines[0].slice(0, 80);
    const key = title.toLowerCase().replace(/[\s\d()/.:-]+$/, '');
    const last = topics[topics.length - 1];
    if (last && last.key === key) { last.lines.push(...p.lines.slice(1)); last.to = p.n; last.pages.push(p.n); }
    else topics.push({ key, title, lines: p.lines.slice(1), from: p.n, to: p.n, pages: [p.n] });
  }
  const useful = topics.filter(t => t.lines.length);
  const list = useful.length ? useful : topics;
  const where = t => t.from === t.to ? `p. ${t.from}` : `p. ${t.from}–${t.to}`;

  const fiches = list.map(t => ({
    title: t.title, emoji: '📌', essence: `From ${where(t)}`,
    key_points: [...new Set(t.lines.filter(l => l.length > 12))].slice(0, 6).map(l => l.slice(0, 220)),
    explanation: t.lines.join('\n'), going_further: '', example: '', remember: '', source_ids: [], pages: t.pages,
  }));

  const definitions = definitionsIn(pages.flatMap(p => p.lines)).slice(0, 60);
  const flashcards = [
    ...definitions.map(d => ({ question: `What is “${d.term}”?`, answer: d.meaning, topic: 'Definitions' })),
    ...fiches.filter(f => f.key_points.length >= 2).slice(0, 40)
      .map(f => ({ question: `What are the key points about “${f.title}”?`, answer: f.key_points.slice(0, 4).join(' · '), topic: f.essence })),
  ];
  const meanings = [...new Set(definitions.map(d => d.meaning))];
  const quiz = meanings.length < 4 ? [] : shuffle([...definitions]).slice(0, 15).map(d => {
    const choices = shuffle([d.meaning, ...shuffle(meanings.filter(m => m !== d.meaning)).slice(0, 3)]);
    return { question: `What is “${d.term}”?`, choices, correct_index: choices.indexOf(d.meaning), why: `The document says: ${d.term} — ${d.meaning}` };
  });

  // Mind map: the document in up to 6 consecutive sections, with their headings.
  const size = Math.ceil(fiches.length / 6);
  const branches = [];
  for (let i = 0; i < fiches.length; i += size) {
    const group = list.slice(i, i + size);
    branches.push({
      label: group[0].from === group[group.length - 1].to ? `Page ${group[0].from}` : `Pages ${group[0].from}–${group[group.length - 1].to}`,
      children: group.slice(0, 8).map(t => ({ label: t.title, children: [] })),
    });
  }
  const title = fileName.replace(/\.[^.]+$/, '').replace(/[_+]+/g, ' ').trim();
  return {
    title, emoji: '📘', language: 'document', sources: [], engine: 'No AI (on this PC)', cost: 0,
    summary: `${doc.pages} pages or slides, organised into ${fiches.length} topics from the document's own headings.`,
    takeaways: list.slice(0, 8).map(t => t.title),
    mindmap: { center: title, branches }, fiches, flashcards, quiz,
  };
}
