/* The Timeline tab, for documents made of dates: a list by period (shown first), boxes, and practice.
   The dates come from d.frise when the document has its own, otherwise from the lines that start with
   a date in the original and in your notes, with repetitions merged. Loaded after nas-notes.js. */
'use strict';
(() => {
  const COLOURS = ['#b5651d', '#6c4ee6', '#c58a00', '#b83b5e', '#2f7f8f', '#d4612a', '#3d6fd1', '#3d8b5f'];
  const MONTH = '(?:janv|févr|fevr|mars|avr|mai|juin|juil|août|aout|sept|oct|nov|déc|dec)[a-zéûÉ]*\\.?';
  const LINE = new RegExp(`^\\s*[-–—•*▪]?\\s*((?:(?:\\d{1,2}(?:er)?\\s+)?${MONTH}\\s+)?(-?\\d{3,4})(?:\\s*[-–]\\s*(\\d{3,4}))?)(?![\\d%])\\s*[:–—;|]?\\s*(.*)$`, 'i');

  /* Lines that begin with a date. A date alone on its line takes the line that follows it. */
  function read(text, src) {
    const out = [];
    let waiting = null;
    for (const line of String(text || '').split('\n')) {
      const m = line.match(LINE);
      if (m && Number(m[2]) <= 2100) {
        const e = { y: Number(m[2]), end: Number(m[3] || m[2]), date: m[1].trim(), text: m[4].trim(), src };
        if (e.text.length > 3) { out.push(e); waiting = null; } else waiting = e;
      } else if (waiting && line.trim().length > 3) { out.push({ ...waiting, text: line.trim() }); waiting = null; }
    }
    return out.filter(e => /\p{L}{3}/u.test(e.text));
  }

  const wordsIn = s => new Set(plain(s).split(' ').filter(w => w.length > 3).map(w => w.slice(0, 5)));
  /* The same event said twice (same year, mostly the same words) is kept once, in its fuller wording. */
  function merge(list) {
    const out = [];
    for (const e of list) {
      const mine = wordsIn(e.text);
      const twin = out.find(o => {
        if (e.y > o.end || o.y > e.end) return false;
        const theirs = wordsIn(o.text), shared = [...mine].filter(w => theirs.has(w)).length;
        return shared / (Math.min(mine.size, theirs.size) || 1) >= (o.src === e.src ? 0.6 : 0.34);
      });
      if (!twin) { out.push({ ...e }); continue; }
      if (e.text.length > twin.text.length) { twin.text = e.text; twin.date = e.date; }
      if (twin.src !== e.src) twin.src = 'b';
    }
    return out.sort((a, b) => a.y - b.y);
  }

  /* Every full date is written the same way: 14 juil 1789. */
  const FULL = /\b(\d{1,2})(?:er)?\s+(janv(?:ier|\.)?|févr(?:ier|\.)?|mars|avr(?:il|\.)?|mai|juin|juil(?:let|\.)?|août|sept(?:embre|\.)?|oct(?:obre|\.)?|nov(?:embre|\.)?|déc(?:embre|\.)?)\s+(\d{4})/gi;
  const SHORT = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
  const short = text => String(text)
    .replace(FULL, (_, day, month, year) => `${day.padStart(2, '0')} ${SHORT.find(s => month.toLowerCase().startsWith(s))} ${year}`)
    .replace(/^Mai (?=\d{4}$)/, 'mai ');
  /* The same for the cards and the quiz of a document with dates. */
  window.shortDates = d => {
    (d.fiches || []).forEach(f => { f.key_points = (f.key_points || []).map(short); });
    (d.quiz || []).forEach(q => { q.question = short(q.question); q.why = short(q.why); });
    (d.flashcards || []).forEach(c => { c.question = short(c.question); c.answer = short(c.answer); });
  };

  const eventsOf = (d, source) => (d.frise?.length ? d.frise
    : merge([...read((source?.pageTexts || []).join('\n'), 'l'), ...read(d.myMapText, 'n')]))
    .map(e => ({ ...e, date: short(e.date) }))
    .sort((a, b) => a.y - b.y || dayOf(a) - dayOf(b));
  /* Where a date falls inside its year, so that 05 mai comes before 14 juil. */
  const dayOf = e => { const m = e.date.match(/^(?:(\d\d) )?(\S+) \d{4}$/); return m ? (SHORT.indexOf(m[2]) + 1) * 100 + Number(m[1] || 0) : 0; };
  window.friseEvents = eventsOf;
  window.hasFrise = (d, source) => d.id !== 'demo' && eventsOf(d, source).length >= (d.frise?.length ? 1 : 8);

  /* Periods and boxes: the document's own when it has them, otherwise centuries. */
  const century = y => y < 0 ? 'Before our era' : `${Math.floor((y - 1) / 100) + 1}th century`.replace(/\b(\d*?)(1?\d)th/, (_, a, b) => a + b + ({ 1: 'st', 2: 'nd', 3: 'rd' }[b] || 'th'));
  function shape(d, events) {
    const own = d.friseSpec || d.frisePeriods; // periods you typed, on an ordinary document
    if (own) {
      if (own.boxes?.length) return own;
      const all = own.periods;
      return { periods: all, boxes: all.map((p, i) => ({ name: p.name, label: '', from: p.from, to: (all[i + 1]?.from ?? 9999) - 1, period: i })) };
    }
    const names = [...new Set(events.map(e => century(e.y)))];
    const periods = names.map((name, i) => ({ name, color: COLOURS[i % COLOURS.length] }));
    const boxes = names.map((name, i) => { const inside = events.filter(e => century(e.y) === name); return { name, label: `${inside.length} dates`, from: inside[0].y, to: inside.at(-1).y, period: i }; });
    return { periods, boxes };
  }
  const periodOf = (spec, e) => {
    if (e.p !== undefined && spec.periods[e.p]) return e.p;
    if (!spec.periods[0].from && spec.periods[0].from !== 0) return Math.max(0, spec.periods.findIndex(p => p.name === century(e.y)));
    return Math.max(0, spec.periods.findLastIndex(p => e.y >= p.from));
  };

  const asText = events => events.map(e => [e.date, e.text, { l: 'booklet', n: 'notes', b: 'both' }[e.src] || 'both', e.warn].filter(Boolean).join(' | ')).join('\n');
  const fromText = (text, before) => text.split('\n').map(line => {
    const [date, what, from, ...note] = line.split('|').map(s => s.trim());
    if (!date || !what) return null;
    const old = before.find(e => e.date === date && (e.text === what || e.warn === note.join(' | ')));
    const year = old?.date === date ? old.y : Number(date.match(/-?\d{3,4}/)?.[0]);
    if (!Number.isFinite(year)) return null;
    return { y: year, end: old?.end ?? Number(date.match(/\d{4}\s*[-–]\s*(\d{4})/)?.[1] ?? year), date, text: what, src: { booklet: 'l', notes: 'n' }[from] || 'b', ...(note.length && { warn: note.join(' | ') }) };
  }).filter(Boolean).sort((a, b) => a.y - b.y);

  const chosen = new Map(); // per document, while the app is open: view, filter and box
  const shuffle = list => list.map(v => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);

  window.friseTab = (d, source) => {
    const events = eventsOf(d, source);
    if (!events.length) return h('p', { className: 'panel' }, 'No dates were found in this document.');
    const spec = shape(d, events), state = chosen.get(d.id) || { view: 'list', box: 0 };
    chosen.set(d.id, state);
    const body = h('div', { className: 'frise-body' });
    const chip = (label, on, onclick) => h('button', { type: 'button', className: on ? 'chip on' : 'chip', onclick }, label);
    const set = (key, value) => { state[key] = value; draw(); };
    const colour = e => `--c:${spec.periods[periodOf(spec, e)].color}`;
    const row = e => h('div', { className: 'fz-ev', style: colour(e) }, h('b', {}, e.date), h('i', {}),
      h('div', {}, e.text, e.warn && h('span', { className: 'fz-warn' }, e.warn)));
    const heading = (name, color, n) => h('div', { className: 'fz-period', style: `--c:${color}` }, h('span', {}, name), h('small', {}, `${n} ${n === 1 ? 'date' : 'dates'}`));

    const list = () => [h('div', { className: 'fz-periods' }, spec.periods.map((p, i) => { const inside = events.filter(e => periodOf(spec, e) === i); return inside.length > 0 && h('div', {}, heading(p.name, p.color, inside.length), inside.map(row)); }))];
    const boxes = () => {
      const box = spec.boxes[state.box] || spec.boxes[0];
      // A box holds either the dates it names, or every date between two years.
      const holds = (b, e) => b.dates ? b.dates.includes(e.date) : e.y >= b.from && e.y <= b.to;
      const tint = b => b.color || spec.periods[b.period].color;
      const inside = events.filter(e => holds(box, e));
      return [h('div', { className: 'fz-boxes' },
        h('div', { className: 'fz-grid' }, spec.boxes.map((b, i) => h('button', { type: 'button', className: i === state.box ? 'on' : '', style: `--c:${tint(b)}`, onclick: () => set('box', i) }, b.name, h('small', {}, b.label || `${events.filter(e => holds(b, e)).length} dates`)))),
        h('div', {}, heading(box.name, tint(box), inside.length),
        ...(inside.length ? inside.map(row) : [h('p', { className: 'muted' }, 'No date for this box in this document.')])))];
    };
    const views = h('div', { className: 'fz-row fz-views' });
    function draw() {
      views.replaceChildren(...[['list', 'Timeline'], ['boxes', 'Boxes']].map(([k, label]) => chip(label, state.view === k, () => set('view', k))));
      body.replaceChildren(...{ list, boxes }[state.view]().flat().filter(Boolean));
    }
    draw();
    const area = h('textarea', { rows: 12, value: asText(events) });
    const editor = h('details', { className: 'toc-edit' }, h('summary', {}, 'Correct or add dates'),
      h('p', { className: 'muted' }, 'One per line: date | event | booklet, notes or both | remark'), area,
      h('button', { type: 'button', className: 'btn', onclick: async () => {
        const typed = fromText(area.value, events);
        if (!typed.length) return toast('Write at least one date.');
        await updateDoc(d.id, x => { x.frise = typed; x.friseAt = Date.now(); });
        queueAuto(); render();
      } }, 'Save the dates'));
    return h('div', { className: 'frise', lang: 'fr' }, views, body, editor);
  };
  /* The Quiz of a document with dates has three sections: its questions, find the date, put in order.
     The two games look and run like the questions: a bar, a counter, choices, Next, then a score. */
  const sections = new Map();
  function game(d, source, kind, zone) {
    const events = eventsOf(d, source), spec = shape(d, events);
    const key = e => e.y * 10000 + dayOf(e);
    let rounds;
    if (kind === 'date') {
      rounds = shuffle(events).map(good => {
        const near = shuffle(events).filter(e => e.date !== good.date).sort((a, b) => (periodOf(spec, a) !== periodOf(spec, good)) - (periodOf(spec, b) !== periodOf(spec, good)));
        return { good, choices: shuffle([good, ...[...new Map(near.map(e => [e.date, e])).values()].slice(0, 3)]) };
      });
    } else {
      let left = shuffle([...new Map(shuffle(events).map(e => [key(e), e])).values()]);
      rounds = [];
      while (left.length >= 4) { rounds.push(left.slice(0, 4)); left = left.slice(4); }
    }
    rounds = rounds.slice(0, ROUND); // ten, drawn at random (rounds are already shuffled)
    const area = h('div', { className: 'study' });
    let i = 0, score = 0;
    const next = () => {
      if (i >= rounds.length) {
        area.replaceChildren(h('div', { className: 'panel center' }, h('div', { className: 'owl' }, score / rounds.length >= 0.7 ? '\u{1F389}' : '\u{1F4AA}'),
          h('h2', {}, `${score} / ${rounds.length}`),
          h('div', { className: 'row' }, h('button', { type: 'button', className: 'btn', onclick: () => game(d, source, kind, zone) }, '\u{1F500} New round'))));
        return;
      }
      const round = rounds[i];
      const why = h('p', { className: 'why', hidden: true });
      const forward = h('button', { type: 'button', className: 'btn', hidden: true, onclick: () => { i++; next(); } }, 'Next \u2192');
      const finish = (ok, text) => { if (ok) score++; why.textContent = text; why.hidden = forward.hidden = false; };
      const choice = (label, onclick) => h('button', { type: 'button', className: 'choice', onclick: ev => onclick(ev.currentTarget) }, label);
      let buttons, question;
      if (kind === 'date') {
        question = round.good.text;
        buttons = round.choices.map(e => choice(e.date, button => {
          const ok = e === round.good;
          buttons.forEach(b => b.disabled = true);
          if (!ok) button.classList.add('wrong');
          buttons[round.choices.indexOf(round.good)].classList.add('right');
          finish(ok, `${ok ? '\u2705 Correct! ' : '\u274C Not quite. '}${round.good.date}`);
        }));
      } else {
        const right = [...round].sort((a, b) => key(a) - key(b));
        let found = 0, slips = 0;
        question = 'Tap them from the oldest to the most recent';
        buttons = round.map(e => choice(e.text, button => {
          buttons.forEach(b => b.classList.remove('wrong'));
          if (e !== right[found]) { slips++; return button.classList.add('wrong'); }
          button.classList.add('right'); button.disabled = true; button.textContent = `${++found}. ${e.date} \u2014 ${e.text}`;
          if (found === right.length) finish(!slips, slips ? '\u274C In order now, with a few slips.' : '\u2705 Correct!');
        }));
      }
      area.replaceChildren(h('progress', { value: i, max: rounds.length }),
        h('div', { className: 'card' }, h('small', {}, `Question ${i + 1} of ${rounds.length}`), h('p', { className: 'question' }, question), buttons, why, forward));
    };
    next();
    zone.replaceChildren(area);
  }  const questionsTab = window.quizTab;
  window.quizTab = (d, source) => {
    if (!window.hasFrise(d, source)) return questionsTab(d, source);
    const tabs = h('div', { className: 'fz-row fz-views' }), zone = h('div', { className: 'frise-body' });
    const draw = () => {
      const on = sections.get(d.id) || 'questions';
      tabs.replaceChildren(...[['questions', 'Questions'], ['date', 'Find the date'], ['order', 'Put in order']].map(([k, label]) =>
        h('button', { type: 'button', className: on === k ? 'chip on' : 'chip', onclick: () => { sections.set(d.id, k); draw(); } }, label)));
      if (on === 'questions') zone.replaceChildren(questionsTab(d, source));
      else game(d, source, on, zone);
    };
    draw();
    return h('div', { className: 'frise quiz-sections', lang: 'fr' }, tabs, zone);
  };
})();
