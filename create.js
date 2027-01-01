/* Timelines you make yourself, by hand or with an AI, with or without a document; and "Run again as a new upload".
   Nothing is saved before you have read it and pressed Save. Loaded after frise.js. */
'use strict';
(() => {
  const COLOURS = ['#b5651d', '#6c4ee6', '#2f7f8f', '#b83b5e', '#c58a00', '#3d8b5f', '#3d6fd1', '#d4612a'];
  const CHECK = 'To check: from the AI’s memory';
  const yearOf = date => Number(String(date).match(/-?\d{3,4}/)?.[0]);

  /* ---------- reading dates ---------- */
  const SCHEMA = obj({ periods: arr(obj({ name: S, from: { type: 'integer' } })), events: arr(obj({ date: S, text: S, uncertain: { type: 'boolean' } })) });
  const ask = (subject, text, language) => `Make a timeline${subject ? ` about "${subject}"` : ''}: the main dated events in order, each said in one short sentence, and 2 to 6 periods, each with a short name and the year it starts. Write each date like "14 juil 1789" or "1789" (negative years for before our era). Set "uncertain" to true when you are not sure of a date. ${languageRule(language)}${text ? ` Use only dates written in the text below.\n<text>\n${text}\n</text>` : ''}`;

  function clean(answer, fromMemory) {
    const events = (Array.isArray(answer?.events) ? answer.events : []).map(e => {
      const date = String(e?.date || '').trim(), text = String(e?.text || '').trim(), y = yearOf(date);
      const warn = fromMemory ? CHECK : e?.uncertain ? 'Date to check' : '';
      return date && text && Number.isFinite(y) ? { y, end: y, date, text, src: 'l', ...(warn && { warn }) } : null;
    }).filter(Boolean);
    const periods = (Array.isArray(answer?.periods) ? answer.periods : [])
      .map(p => ({ name: String(p?.name || '').trim(), from: Number(p?.from) })).filter(p => p.name && Number.isInteger(p.from));
    return { events, periods };
  }

  /* Dates written in a text, without AI: every line, or sentence, that holds a year. */
  function datesIn(text) {
    const DATE = /(?:\d{1,2}(?:er)?\s+)?(?:(?:janv|févr|fevr|mars|avr|mai|juin|juil|août|aout|sept|oct|nov|déc|dec)[\p{L}.]*\s+)?(?<![\d.,])(?:1\d{3}|20\d{2})(?![\d%])/iu;
    return String(text).split(/\n|(?<=[.!?])\s+/).map(line => {
      const m = line.match(DATE);
      if (!m) return null;
      // A date at the start is taken off the sentence; inside a sentence, the sentence stays whole.
      const rest = (m.index < 4 ? line.slice(m.index + m[0].length) : line).replace(/^[\s:–—,;|•*-]+|[\s:–—,;|-]+$/g, '').replace(/\s{2,}/g, ' ').trim();
      return rest.length > 3 ? { y: yearOf(m[0]), end: yearOf(m[0]), date: m[0].trim(), text: rest, src: 'l' } : null;
    }).filter(Boolean);
  }

  async function withClaude(prompt, onStep, signal) {
    const start = await fetch(`${HELPER}claude/start`, { method: 'POST', headers: BRIDGE, body: JSON.stringify({ model: settings.model, research: false, system: 'You make accurate, short timelines for a student.', schema: JSON.stringify(SCHEMA), pdf: '', prompt }) });
    if (!start.ok) throw new Error('The link to Claude Code did not start.');
    const { id } = await start.json();
    for (;;) {
      await new Promise(r => setTimeout(r, 2000));
      if (signal.aborted) { await fetch(`${HELPER}claude/stop?id=${id}`, { method: 'POST', headers: BRIDGE }); signal.throwIfAborted(); }
      onStep('Claude is writing your timeline…');
      const job = await (await fetch(`${HELPER}claude/job?id=${id}`, { headers: BRIDGE })).json();
      if (!job.done) continue;
      let answer;
      try { answer = JSON.parse(job.output); } catch { throw new Error(`Claude Code failed. ${String(job.error).slice(0, 300)}`); }
      if (answer.is_error || !answer.structured_output) throw new Error(`Claude Code: ${String(answer.result || answer.subtype).slice(0, 300)}`);
      return answer.structured_output;
    }
  }

  async function withOllama(subject, text, onStep) {
    if (busy) throw new Error('A document is being processed: wait for it to finish.');
    const controller = jobAbort = new AbortController();
    try {
      const all = { periods: [], events: [] };
      const parts = text ? chunk(text, 12000) : [''];
      for (const [i, part] of parts.entries()) {
        const r = await ollamaJson(settings.localModel, ask(subject, part, settings.language), SCHEMA, onStep, `Part ${i + 1} of ${parts.length}`);
        all.events.push(...r.events);
        if (!all.periods.length) all.periods = r.periods;
      }
      return all;
    } finally { if (jobAbort === controller) jobAbort = null; }
  }

  /* ---------- the window ---------- */
  function modal(title) {
    const body = h('div', {});
    const box = h('dialog', { className: 'sheet maker' }, h('h2', {}, title), body);
    const stop = new AbortController();
    const close = () => { stop.abort(); if (jobAbort) jobAbort.abort(); box.close(); box.remove(); };
    box.addEventListener('cancel', e => { e.preventDefault(); close(); });
    document.body.append(box);
    box.showModal();
    return { body, close, signal: stop.signal, show: (...nodes) => body.replaceChildren(...nodes.flat(3).filter(Boolean)) };
  }
  const button = (label, onclick, ghost) => h('button', { type: 'button', className: ghost ? 'btn ghost' : 'btn', onclick }, label);
  const choice = (label, help, onclick, off) => h('button', { type: 'button', className: 'choice', disabled: !!off, onclick }, h('span', {}, h('b', {}, label), h('br'), h('small', {}, off || help)));

  /* d is the document the timeline belongs to, or null for a new one made from nothing. */
  async function maker(d, how) {
    const doc = d && await getDoc(d.id);
    const source = doc && await getSource(doc.id);
    const docText = doc ? [(source?.pageTexts || []).join('\n'), doc.myMapText].filter(Boolean).join('\n').trim()
      || doc.fiches.map(f => [f.title, f.essence, ...f.key_points, f.explanation].join('\n')).join('\n') : '';
    const win = modal(doc ? 'Timeline' : 'New timeline');
    const title = h('input', { type: 'text', maxLength: 120, placeholder: 'Title, for example: La Révolution française' });
    const text = h('textarea', { rows: 6, placeholder: 'Paste a course or notes here (optional with AI: the title alone is enough)' });
    const confidential = !!doc?.confidential;
    let destination = filters.cat && filters.cat !== 'Example' ? [filters.cat, filters.sub || ''] : null;
    const cats = doc ? null : await getTree(await allDocs());
    const named = () => { if (doc || title.value.trim()) return true; toast('First give it a title.'); title.focus(); return false; };
    const input = () => doc ? docText : text.value.trim();

    const chooser = () => win.show(
      !doc && [title, placeSelect(cats, destination ? JSON.stringify(destination) : '', (c, s) => { destination = [c, s]; }, 'Folder: General'), text],
      h('div', { className: 'maker-choices' },
        choice('✍️ By hand', 'You write the dates and the periods.', () => named() && review({ events: [], periods: [] }, 'No AI (manual timeline)')),
        choice(doc ? '🔎 Automatic' : '🔎 From the pasted text', 'The dates written in the text, without AI.', () => {
          if (!named()) return;
          const events = datesIn(input());
          if (!events.length) return toast(doc ? 'No date found in this document.' : 'No date found: paste a text with years in it.');
          review({ events, periods: [] }, 'No AI (dates from a text)');
        }),
        choice('✨ With AI', 'Dates and periods proposed, for you to check.', () => named() && engines())),
      h('div', { className: 'row' }, button('Cancel', win.close, true)));

    const engines = async () => {
      win.show(h('p', {}, 'Looking for your AI…'));
      const ready = await readiness();
      const closed = confidential ? 'Confidential document: only the AI that stays on this PC.' : '';
      const subject = doc ? doc.title : title.value.trim(), material = input(), fromMemory = !material;
      const run = async (engine, work) => {
        const step = h('p', {}, 'Starting…');
        win.show(step, h('div', { className: 'row' }, button('Stop', win.close, true)));
        try {
          const result = clean(await work(s => { step.textContent = s; }), fromMemory);
          if (!result.events.length) throw new Error('The AI gave no usable date.');
          if (!win.signal.aborted) review(result, engine);
        } catch (e) { if (!win.signal.aborted) { toast(e.message); engines(); } }
      };
      win.show(
        h('p', { className: 'muted' }, fromMemory ? 'No text given: the AI answers from memory, so every date will be marked “to check”.' : 'The AI reads your text.'),
        h('div', { className: 'maker-choices' },
          choice('Claude on my PC', 'Sends the text to Claude.', () => run(`Claude, your plan (${settings.model})`, onStep => withClaude(ask(subject, material, settings.language), onStep, win.signal)), closed || ready.plan),
          choice('ChatGPT', 'Copy the question, paste the answer.', () => chatgpt(ask(subject, material, settings.language), fromMemory), closed),
          choice('AI on this PC (Ollama)', 'Stays on this PC. Slower: check it closely.', () => run(`On this PC (${settings.localModel})`, onStep => withOllama(subject, material, onStep)), ready.local)),
        h('div', { className: 'row' }, button('Back', chooser, true)));
    };

    const chatgpt = (question, fromMemory) => {
      const prompt = `${question}\nAnswer with one JSON code block and nothing else, in this shape: {"periods":[{"name":"","from":1789}],"events":[{"date":"","text":"","uncertain":false}]}`;
      const answer = h('textarea', { rows: 6, placeholder: 'Paste ChatGPT’s whole answer here' });
      win.show(
        h('div', { className: 'row' }, button('📋 Copy and open ChatGPT', async () => { if (!await copyPrompt(prompt)) return toast('Copy failed.'); window.open('https://chatgpt.com/', '_blank', 'noopener'); })),
        h('details', {}, h('summary', {}, 'See the question'), h('textarea', { rows: 5, readOnly: true, value: prompt })),
        answer,
        h('div', { className: 'row' }, button('Read the answer', () => {
          let result;
          try { result = clean(JSON.parse(answer.value.slice(answer.value.indexOf('{'), answer.value.lastIndexOf('}') + 1)), fromMemory); }
          catch { return toast('No complete answer found: copy ChatGPT’s whole reply.'); }
          if (!result.events.length) return toast('No usable date in this answer.');
          review(result, 'ChatGPT');
        }), button('Back', engines, true)));
    };

    const review = (found, engine) => editor(win, doc, found, engine, { title: title.value.trim(), text: text.value.trim(), destination });

    if (how === 'edit') editor(win, doc, null, null, {});
    else if (how === 'ai') engines();
    else chooser();
  }

  /* ---------- check, correct, save ---------- */
  async function editor(win, doc, found, engine, meta) {
    let events, periods;
    // A document whose boxes were drawn for it keeps its periods: only its dates are edited here.
    const fixed = !!doc?.friseSpec?.boxes?.length;
    if (found) ({ events, periods } = found);
    else {
      events = window.friseEvents(doc, await getSource(doc.id));
      periods = (doc.friseSpec || doc.frisePeriods)?.periods || [];
    }
    const rows = events.map(e => ({ keep: true, date: e.date, text: e.text, was: e }));
    if (!rows.length) rows.push({ keep: true, date: '', text: '' });
    const marks = periods.map(p => ({ name: p.name, from: p.from ?? '', color: p.color }));
    marks.forEach((p, i) => p.color ||= COLOURS[i % COLOURS.length]);
    let touched = false; // periods changed
    const field = (object, key, props) => h('input', { ...props, value: object[key], oninput: e => { object[key] = e.target.value; if (marks.includes(object)) touched = true; } });
    const draw = () => win.show(
      h('p', { className: 'muted' }, engine?.startsWith('No AI (manual') ? 'Write each date and what happened.' : 'Check before saving: correct, or untick a line to leave it out.'),
      !fixed && [h('h3', {}, 'Periods (optional)'),
        marks.map((p, i) => h('div', { className: 'maker-period' }, field(p, 'name', { type: 'text', placeholder: 'Name' }), field(p, 'from', { type: 'number', placeholder: 'Starts in' }), field(p, 'color', { type: 'color' }),
          button('×', () => { marks.splice(i, 1); touched = true; draw(); }, true))),
        button('+ Period', () => { marks.push({ name: '', from: '', color: COLOURS[marks.length % COLOURS.length] }); touched = true; draw(); }, true)],
      fixed && h('p', { className: 'muted' }, 'This timeline keeps its own periods and boxes.'),
      h('h3', {}, 'Dates'),
      rows.map((r, i) => h('div', { className: 'maker-date' },
        h('input', { type: 'checkbox', checked: r.keep, onchange: e => r.keep = e.target.checked }),
        field(r, 'date', { type: 'text', placeholder: '14 juil 1789' }), field(r, 'text', { type: 'text', placeholder: 'Event' }),
        button('×', () => { rows.splice(i, 1); draw(); }, true),
        r.was?.warn && h('small', { className: 'fz-warn' }, '⚠ ' + r.was.warn))),
      button('+ Date', () => { rows.push({ keep: true, date: '', text: '' }); draw(); }, true),
      h('div', { className: 'row' }, button('Save the timeline', save), button('Cancel', win.close, true)));

    async function save() {
      const kept = [];
      for (const r of rows) {
        if (!r.keep || (!r.date.trim() && !r.text.trim())) continue;
        const date = r.date.trim(), text = r.text.trim(), same = r.was && r.was.date === date;
        const y = same ? r.was.y : yearOf(date);
        if (!Number.isFinite(y) || !text) return toast(`Each line needs a date with a year and an event: “${date || text}”.`);
        const e = { ...(r.was || { src: 'b' }), y, end: same ? r.was.end : Number(date.match(/\d{4}\s*[-–]\s*(\d{4})/)?.[1] ?? y), date, text };
        if (!same || (touched && !fixed)) delete e.p;
        kept.push(e);
      }
      if (!kept.length) return toast('Write at least one date.');
      if (!fixed && marks.some(p => (p.name.trim() || p.from !== '') && !(p.name.trim() && Number.isInteger(Number(p.from)) && p.from !== ''))) return toast('Each period needs a name and a starting year.');
      kept.sort((a, b) => a.y - b.y);
      const list = marks.filter(p => p.name.trim()).map(p => ({ name: p.name.trim(), from: Number(p.from), color: p.color })).sort((a, b) => a.from - b.from);
      const apply = x => {
        x.frise = kept; x.friseAt = Date.now();
        if (!fixed) {
          const spec = list.length ? { periods: list } : null;
          if (x.friseSpec) x.friseSpec = spec || undefined; else x.frisePeriods = spec;
        }
        if (x.timeline) Object.assign(x, cardsFrom(kept), { quizAt: Date.now() });
      };
      let id = doc?.id;
      if (doc) await updateDoc(id, apply);
      else {
        id = `d${Date.now()}`;
        const saved = { id, title: meta.title, emoji: '📅', language: 'document', summary: '', takeaways: [], mindmap: { center: meta.title, branches: [] }, fiches: [], flashcards: [], quiz: [], sources: [], engine, cost: 0, fileName: meta.title.replace(/\//g, '-'), created: Date.now(), confidential: true, noSource: true, timeline: true, progress: {} };
        apply(saved);
        if (meta.destination) place(saved, ...meta.destination);
        if (meta.text) await saveSource({ id, pageTexts: [meta.text] });
        await saveDoc(saved);
      }
      queueAuto(); win.close(); toast('Timeline saved.');
      go('doc', { id, tab: 'frise' });
    }
    draw();
  }

  /* A timeline on its own has flashcards (and so a quiz) made from its dates. */
  const cardsFrom = events => ({ flashcards: events.map(e => ({ question: e.text, answer: e.date, topic: 'Dates' })), progress: {}, quizStats: {} });

  /* ---------- inside a document ---------- */
  const timelineTab = window.friseTab;
  window.friseTab = (d, source) => {
    if (d.id === 'demo') return timelineTab(d, source);
    const view = timelineTab(d, source);
    if (!view.classList.contains('frise')) return h('section', { className: 'panel center' },
      h('p', {}, 'No timeline yet.'), button('📅 Create a timeline', () => maker(d)));
    view.querySelector('.toc-edit')?.remove();
    const saved = d.frise?.length;
    view.append(h('div', { className: 'row' }, button('✏️ Edit', () => maker(d, 'edit'), true),
      button(saved ? 'Make it again' : '✨ Improve with AI', () => {
        if (saved && !confirm('Make this timeline again? The saved one is only replaced when you press Save.')) return;
        maker(d, saved ? null : 'ai');
      }, true)));
    return view;
  };

  window.newTimeline = () => maker(null);

  /* ---------- the same document once more, as if you had just uploaded it ---------- */
  window.runAgain = async d => {
    if (busy) return toast('A document is already being processed.');
    const source = await getSource(d.id) || { id: d.id, pageTexts: [] };
    if (!source.file && !source.pdf) { await originals.list(); await originals.fill(d, source); }
    let file = source.file || source.pdf;
    if (!file) return toast('The original file is not available here. Attach it, or turn Tailscale on.');
    const name = d.fileName.split('/').pop();
    file = new File([file], !source.file && !/\.pdf$/i.test(name) ? name.replace(/\.[^.]+$/, '') + '.pdf' : name, { type: file.type });
    destination = [categoryOf(d), subOf(d)];
    window.runningAgain = true;
    go('upload');
    chooseFiles([file]);
    toast('Choose how to make the cards. The document you have now is kept.');
  };
})();
