/* The "Élan" page: the skills Élan asks for, the documents linked to each of them, and the progress sent back.
   Élan only ever receives percentages: titles and contents of documents stay in Fichette. */
'use strict';
(() => {
  const COLORS_DAY = ['#f0ece4', '#e4dac8', '#d6c6a8', '#c4ad85'];
  const NIGHT = {
    gold: { name: 'Doré', cols: ['#f8ecc8', '#f0d998', '#e3c16a', '#cda348'], acc: '#f2c46d' },
    rose: { name: 'Rose poudré', cols: ['#fbe8ed', '#f2c9d5', '#e6a8bb', '#d4859f'], acc: '#eeb4c5' },
  };
  const LEVELS = ['À commencer', 'En cours', 'À consolider', 'Maîtrisé'];
  const palette = () => NIGHT[settings.elanNight] || NIGHT.gold;

  let data = null;          // { besoins, liens, progres, at }
  let mode = localStorage.getItem('fichette-elan-vue') || 'path';
  const opened = new Set();
  let asking = null;        // sub-skill waiting for an AI answer: { id, engine }
  let status = '';

  const empty = () => ({ besoins: { at: 0, items: [] }, liens: { at: 0, map: {} }, progres: { map: {} }, at: 0 });
  const load = async () => (data ||= await getMeta('elanData', empty()));
  const keep = () => setMeta('elanData', data);

  async function remote(name, body) {
    const r = await fetch(`elan/${name}`, body ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    if (r.status === 404 && !body) return null;
    if (!r.ok) throw new Error(r.status);
    return body ? true : r.json();
  }

  const children = id => data.besoins.items.filter(x => (x.parent || '') === id).sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
  const leaves = item => { const c = children(item.id); return c.length ? c.flatMap(leaves) : [item]; };
  const pctOf = item => {
    const c = children(item.id);
    if (c.length) return Math.floor(c.reduce((s, x) => s + pctOf(x), 0) / c.length);
    return data.progres.map[item.id]?.pct || 0;
  };
  const levelOf = p => p === 100 ? 3 : p >= 80 ? 2 : p > 0 ? 1 : 0;

  /* Progress is computed from the linked documents. A device that does not have them all yet keeps the last figure. */
  async function measure() {
    const docs = new Map((await allDocs()).map(d => [d.id, d]));
    const removed = new Set(await getMeta('removed', []));
    const map = {};
    for (const item of data.besoins.items) {
      if (children(item.id).length) continue;
      const ids = (data.liens.map[item.id] || []).filter(id => !removed.has(id));
      const here = ids.map(id => docs.get(id)).filter(Boolean);
      if (!ids.length) map[item.id] = { pct: 0, lu: 0, docs: 0 };
      else if (here.length < ids.length) map[item.id] = data.progres.map[item.id] || { pct: 0, lu: 0, docs: ids.length };
      else map[item.id] = { pct: Math.floor(here.reduce((s, d) => s + mastery(d), 0) / here.length), lu: Math.floor(here.reduce((s, d) => s + readPercent(d), 0) / here.length), docs: here.length };
    }
    data.progres = { map: { ...data.progres.map, ...map } }; // parents are averaged from the fresh figures
    for (const item of data.besoins.items) if (children(item.id).length) {
      const l = leaves(item);
      map[item.id] = { pct: pctOf(item), lu: Math.floor(l.reduce((s, x) => s + (map[x.id]?.lu || 0), 0) / l.length), docs: l.reduce((s, x) => s + (map[x.id]?.docs || 0), 0) };
      data.progres.map[item.id] = map[item.id];
    }
    return map;
  }

  let running = null, tried = 0;
  function exchange() {
    tried = Date.now();
    return running ||= (async () => {
      await load();
      try {
        const [besoins, liens, sent] = [await remote('besoins'), await remote('liens'), await remote('progres')];
        if (besoins) data.besoins = besoins;
        if (liens && liens.at > data.liens.at) data.liens = liens;
        else if (data.liens.at > (liens?.at || 0)) await remote('liens', data.liens);
        if (sent) data.progres = sent;
        const map = await measure();
        if (JSON.stringify(map) !== JSON.stringify(sent?.map)) await remote('progres', { at: Date.now(), map });
        data.progres = { map };
        data.at = Date.now();
        status = '';
      } catch {
        data.progres = { map: await measure() };
        status = 'Élan injoignable : dernières valeurs connues.';
      }
      await keep();
    })().finally(() => { running = null; });
  }

  async function link(id, docIds) {
    data.liens = { at: Date.now(), map: { ...data.liens.map, [id]: [...new Set(docIds)] } };
    await keep(); await exchange(); render();
  }

  /* Suggestions compare words of the skill with document titles, on this device only. */
  const words = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z]{4,}/g) || [];
  const COMMON = new Set(['pour', 'avec', 'dans', 'projet', 'cours', 'base', 'bases', 'document', 'plan']);
  function suggestions(item, docs, linked) {
    const wanted = words(item.nom).filter(w => !COMMON.has(w));
    return docs.filter(d => !linked.includes(d.id) && words(`${d.title} ${d.fileName} ${categoryOf(d)} ${subOf(d)}`).some(w => wanted.includes(w))).slice(0, 3);
  }

  /* ---------- cards written by your own Claude or ChatGPT app ---------- */
  const promptFor = (item, parent) => `Crée du matériel d'étude en français pour apprendre : « ${item.nom} »${parent ? ` (dans la compétence « ${parent.nom} »)` : ''}, niveau chef de projet industriel.${item.detail ? `\nContenu attendu : ${item.detail}` : ''}
Il n'y a pas de document : appuie-toi sur des connaissances établies, n'invente aucun chiffre et ne cite aucune entreprise réelle.
Donne un résumé, des points à retenir, une carte mentale, 5 à 8 fiches, 12 à 20 flashcards et 8 à 10 questions de quiz à 4 choix.
Réponds avec un seul bloc de code JSON, exactement sous cette forme :
{"title":"","emoji":"","language":"fr","summary":"","takeaways":[""],
"mindmap":{"center":"","branches":[{"label":"","children":[{"label":"","children":[""]}]}]},
"fiches":[{"title":"","emoji":"","essence":"","key_points":[""],"explanation":"","going_further":"","example":"","remember":"","source_ids":[],"pages":[],"diagram":{"kind":"none","title":"","items":[]}}],
"flashcards":[{"question":"","answer":"","topic":""}],
"quiz":[{"question":"","choices":["","","",""],"correct_index":0,"why":""}],
"sources":[]}`;

  function askPanel(item, parent) {
    const question = promptFor(item, parent);
    const chatgpt = asking.engine === 'ChatGPT';
    const answer = h('textarea', { rows: 5, placeholder: `Colle ici toute la réponse de ${chatgpt ? 'ChatGPT' : 'Claude'}`, 'aria-label': 'Réponse de l’IA' });
    const failed = h('p', { className: 'why', hidden: true });
    return h('div', { className: 'el-ask' },
      h('button', { className: 'btn ghost', onclick: async () => {
        const ok = await copyPrompt(question);
        toast(ok ? 'Demande copiée : colle-la et envoie.' : 'Copie impossible sur cet appareil.');
        window.open(chatgpt ? 'https://chatgpt.com/' : 'https://claude.ai/new', '_blank', 'noopener');
      } }, `1. Copier et ouvrir ${chatgpt ? 'ChatGPT' : 'Claude'}`),
      answer, failed,
      h('button', { className: 'btn', onclick: async () => {
        let result;
        try { result = readChatgptAnswer(answer.value); }
        catch (e) { failed.textContent = e.message; failed.hidden = false; return; }
        const doc = { ...result, engine: chatgpt ? 'ChatGPT' : 'Claude, your plan (à vérifier)', id: `d${Date.now()}`, fileName: `${safeName(item.nom)}.txt`, created: Date.now(), confidential: false, progress: {} };
        place(doc, parent?.nom || item.nom, parent ? item.nom : '');
        await saveDoc(doc);
        asking = null;
        toast('Fiches créées, à vérifier.');
        await link(item.id, [...(data.liens.map[item.id] || []), doc.id]);
      } }, '2. Créer mes fiches'),
      h('button', { className: 'link', onclick: () => { asking = null; render(); } }, 'Annuler'));
  }

  const bar_ = p => h('div', { className: 'el-bar' }, h('i', { style: `width:${p}%` }));

  function leafBody(item, parent, docs) {
    const ids = data.liens.map[item.id] || [];
    const linked = ids.map(id => docs.find(d => d.id === id)).filter(Boolean);
    const found = suggestions(item, docs, ids);
    const lu = data.progres.map[item.id]?.lu || 0;
    return [
      item.detail && h('p', { className: 'el-detail' }, item.detail),
      linked.map(d => h('div', { className: 'el-doc' },
        h('button', { className: 'link', onclick: () => go('doc', { id: d.id, tab: 'cards' }) }, `${d.title} · appris ${mastery(d)} %`),
        h('button', { className: 'chip', 'aria-label': `Détacher ${d.title}`, onclick: () => link(item.id, ids.filter(i => i !== d.id)) }, '✕'))),
      ids.length > linked.length && h('p', { className: 'muted' }, `${ids.length - linked.length} document(s) pas encore arrivé(s) sur cet appareil.`),
      linked.length > 0 && h('p', { className: 'muted' }, `Lecture : ${lu} %`),
      found.map(d => h('button', { className: 'el-suggest', onclick: () => link(item.id, [...ids, d.id]) }, `➕ Rattacher « ${d.title} »`)),
      docs.length > 0 && h('select', { 'aria-label': 'Rattacher un document', onchange: e => e.target.value && link(item.id, [...ids, e.target.value]) },
        h('option', { value: '' }, 'Rattacher un document…'),
        docs.filter(d => !ids.includes(d.id)).sort((a, b) => a.title.localeCompare(b.title)).map(d => h('option', { value: d.id }, d.title))),
      asking?.id === item.id ? askPanel(item, parent) : h('div', { className: 'el-new' },
        h('span', { className: 'muted' }, 'Créer des fiches avec'),
        ['Claude', 'ChatGPT'].map(engine => h('button', { className: 'chip', onclick: () => { asking = { id: item.id, engine }; render(); } }, engine)),
        h('button', { className: 'chip', onclick: () => { destination = [parent?.nom || item.nom, parent ? item.nom : '']; go('upload'); } }, 'Un document')),
    ];
  }

  const whenOf = x => x.jalon || (x.semaines ? `S${x.semaines}` : '—');
  const parentOf = x => data.besoins.items.find(p => p.id === x.parent) || null;
  const whereOf = x => { const names = []; for (let p = parentOf(x); p; p = parentOf(p)) names.unshift(p.nom); return names.join(' › '); };
  const needs = () => data.besoins.items.filter(x => !children(x.id).length).sort((a, b) => (a.echeance || '9').localeCompare(b.echeance || '9') || (a.ordre || 0) - (b.ordre || 0));

  function node(item, num, parent, docs, where) {
    const kids = children(item.id), open = opened.has(item.id), p = pctOf(item);
    const due = item.echeance ? `Avant le ${new Date(item.echeance + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : parent ? '' : kids.length ? '' : 'Sans échéance';
    const line = [where, due].filter(Boolean).join(' · ');
    return h('div', { className: parent ? 'el-sub' : 'el-skill' },
      h('button', { className: 'el-head', 'aria-expanded': String(open), onclick: () => { open ? opened.delete(item.id) : opened.add(item.id); render(); } },
        h('span', {}, h('b', {}, `${open ? '▾' : '▸'} ${num ? `${num}. ` : ''}`, !kids.length && h('u', { className: 'el-j' }, whenOf(item)), item.nom), line && h('small', {}, line)),
        h('em', {}, `${p} %`)),
      bar_(p),
      open && (kids.length ? kids.map((k, i) => node(k, `${num}.${i + 1}`, item, docs)) : leafBody(item, parent, docs)));
  }

  function headline(list) {
    const next = list.filter(t => t.echeance && pctOf(t) < 100)[0];
    if (!next) return h('p', { className: 'el-next' }, list.length && list.every(t => pctOf(t) === 100) ? 'Tout est maîtrisé. Bravo.' : '« Petit à petit, l’oiseau fait son nid. »');
    const days = Math.ceil((new Date(next.echeance + 'T23:59') - Date.now()) / 864e5) - 1;
    return h('p', { className: 'el-next' }, h('b', {}, next.nom), ` ${days >= 0 ? `dans ${days} jour${days > 1 ? 's' : ''}` : `en retard de ${-days} jour${days < -1 ? 's' : ''}`} · ${pctOf(next)} %`);
  }

  const VIEWS = { path: 'Parcours', level: 'Niveau', domain: 'Domaines' };

  window.elanView = async () => {
    await load();
    if (Date.now() - tried > 20000) await exchange();
    else data.progres = { map: await measure() };
    const docs = await allDocs();
    const tops = children(''), list = needs();
    const night = document.body.classList.contains('night');
    const view = id => h('button', { className: mode === id ? 'on' : '', onclick: () => { mode = id; localStorage.setItem('fichette-elan-vue', id); render(); } }, VIEWS[id]);
    const current = list.find(t => pctOf(t) < 100);
    const path = () => list.map((t, i) => {
      const done = pctOf(t) === 100, now = t === current;
      return h('div', { className: `el-step${done ? ' done' : now ? ' now' : ''}` },
        h('i', {}, done ? '✓' : String(i + 1)),
        h('p', { className: 'el-when' }, done ? 'Terminé' : now ? 'À faire maintenant' : `Ensuite, après l’étape ${i}`),
        node(t, '', parentOf(t), docs, whereOf(t)));
    });
    const grid = () => LEVELS.map((label, k) => {
      const inside = list.filter(t => levelOf(pctOf(t)) === k);
      return h('div', { className: 'el-col', style: `--c:${(night ? palette().cols : COLORS_DAY)[k]}` },
        h('p', {}, h('b', {}, label), h('span', {}, String(inside.length))),
        inside.map(t => node(t, '', parentOf(t), docs, whereOf(t))));
    });
    const domains = () => tops.map((t, i) => node(t, String(i + 1), null, docs));
    const page = h('div', { className: 'el', style: `--night:${palette().acc}` },
      h('h1', {}, 'Élan'),
      headline(list),
      h('button', { className: 'btn el-pull', onclick: async e => {
        e.target.disabled = true;
        const before = new Set(data.besoins.items.map(x => x.id));
        await exchange();
        const added = data.besoins.items.filter(x => !before.has(x.id)).length;
        toast(status || (added ? `${added} nouveau(x) besoin(s) reçu(s) d’Élan.` : 'Aucun nouveau besoin.'));
        render();
      } }, 'Actualiser les besoins d’Élan'),
      status && h('p', { className: 'muted' }, status),
      list.length ? h('div', { className: `el-list ${mode}` }, mode === 'level' ? grid() : mode === 'domain' ? domains() : path())
        : h('p', { className: 'panel' }, 'Aucune compétence pour le moment. Dans Élan, ouvre l’onglet « Compétences » et ajoute ton premier besoin.'),
      h('div', { className: 'el-views' }, Object.keys(VIEWS).map(view)));
    return [page];
  };

  /* colour of the night, and the time of the last exchange, live in Settings */
  const baseSettings = settingsView;
  settingsView = async () => {
    await load();
    return [...await baseSettings(), h('section', { className: 'panel' }, h('h2', {}, 'Page Élan'),
      h('label', { className: 'field' }, h('b', {}, 'Couleur en mode nuit'),
        h('select', { onchange: e => { settings.elanNight = e.target.value; saveSettings(); toast('Saved'); } },
          Object.entries(NIGHT).map(([id, n]) => h('option', { value: id, selected: palette() === n }, n.name)))),
      h('p', { className: 'muted' }, data.at ? `Dernière synchro avec Élan : ${new Date(data.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Pas encore synchronisé avec Élan.'))];
  };

  /* progress goes back to Élan shortly after you study, and when the app is left or reopened */
  const quietly = () => exchange().catch(() => {});
  setTimeout(quietly, 4000);
  setInterval(() => { if (!document.hidden) quietly(); }, 60000);
  document.addEventListener('visibilitychange', quietly);
})();
