/* Settings: the size of the reading text, and how compact the cards are. Kept on each device. */
(() => {
  const SIZES = [['0.88', 'Small'], ['1', 'Normal'], ['1.12', 'Large'], ['1.25', 'Very large']];
  const SHAPES = [['', 'Comfortable'], ['dense', 'Dense'], ['fold', 'Foldable: key points hidden until you open them'], ['tight', 'Condensed: key points side by side']];
  const read = (key, fallback) => localStorage.getItem(key) ?? fallback;
  const apply = () => {
    document.documentElement.style.setProperty('--read-size', read('fichette-size', '1'));
    document.documentElement.dataset.cards = read('fichette-cards', '');
  };
  apply();

  const settingsPage = window.settingsView;
  window.settingsView = async (...args) => {
    const choose = (key, fallback, options) => h('select', { onchange: e => { localStorage.setItem(key, e.target.value); apply(); toast('Saved'); } },
      options.map(([value, text]) => h('option', { value, selected: read(key, fallback) === value }, text)));
    const panel = h('section', { className: 'panel' }, h('h2', {}, 'Reading comfort'),
      h('label', { className: 'field' }, h('b', {}, 'Text size'), choose('fichette-size', '1', SIZES), h('small', {}, 'Cards, summary and table of contents.')),
      h('label', { className: 'field' }, h('b', {}, 'Cards'), choose('fichette-cards', '', SHAPES), h('small', {}, 'Applies to all your cards, present and future.')),
      h('label', { className: 'field' }, h('b', {}, 'Mark cards as read'), choose('fichette-mark', 'manual', [['manual', 'By hand: tap the eye'], ['auto', 'Automatically, after reading']]), h('small', {}, 'On this device.')));
    const [title, ...rest] = await settingsPage(...args);
    return [title, panel, ...rest];
  };

  // the button that opens a card in "Foldable" (hidden in the other shapes)
  const cardsPage = window.fichesTab;
  window.fichesTab = (d, source) => {
    const out = cardsPage(d, source);
    for (const part of out) for (const card of part?.querySelectorAll?.('.fiche') ?? []) {
      const open = h('button', { type: 'button', className: 'chip unfold', 'aria-expanded': 'false', onclick: () => {
        const on = card.classList.toggle('unfolded');
        open.setAttribute('aria-expanded', String(on));
        open.textContent = on ? '▴ Less' : '▾ Key points';
      } }, '▾ Key points');
      card.querySelector('.essence')?.after(open);
    }
    return out;
  };
})();
