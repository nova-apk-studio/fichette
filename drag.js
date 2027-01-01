/* Long press lifts a card: drag it onto a folder to move it, or let go without moving to get its menu. */
'use strict';
(() => {
  let down = false, at = [0, 0], drag = null;
  addEventListener('pointerdown', e => { down = e.button === 0; at = [e.clientX, e.clientY]; }, true);
  addEventListener('pointermove', e => { at = [e.clientX, e.clientY]; drag?.move(); }, true);
  addEventListener('pointerup', () => { down = false; drag?.end(true); }, true);
  addEventListener('pointercancel', () => { down = false; drag?.end(false); }, true);
  addEventListener('keydown', e => { if (e.key === 'Escape') drag?.end(false); });
  /* registered from the start, so the page can be kept still once a card is lifted */
  addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });

  const el = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text || '' });

  /* folders: [{ group, cat, sub }] ; here: the folder the card is in ; menu() ; drop(cat, sub) */
  window.dragCard = (card, { title, folders, here, menu, drop }) => {
    if (!down) return menu(); // right click: no drag
    const from = [...at];
    let ghost = null, tray = null, over = null, frame = 0;
    window.cardDragging = true;
    card.classList.add('lifted');

    const start = () => {
      ghost = el('div', 'drag-ghost', title);
      tray = el('div', 'drag-tray');
      tray.append(el('p', '', 'Drop it on a folder'));
      let group = null, row;
      for (const f of folders) {
        if (f.group !== group) { group = f.group; row = el('div', 'drag-row'); tray.append(el('h3', '', group), row); }
        const mine = f.cat === here.cat && f.sub === here.sub;
        const chip = el('span', `drag-folder${mine ? ' here' : ''}`, `${mine ? '✓ ' : '📁 '}${f.sub ? `${f.cat} › ${f.sub.split('/').join(' › ')}` : f.cat}`);
        chip.dataset.cat = f.cat; chip.dataset.sub = f.sub;
        row.append(chip);
      }
      document.body.append(tray, ghost);
      scroll();
    };

    /* near the top of the screen or of the folder list, the page or the list scrolls by itself */
    const scroll = () => {
      const [x, y] = at, box = tray.getBoundingClientRect();
      if (y < 90) scrollBy(0, -12);
      else if (y > box.top - 60 && y < box.top) scrollBy(0, 12);
      else if (y >= box.top && y < box.top + 44) tray.scrollTop -= 8;
      else if (y > box.bottom - 44) tray.scrollTop += 8;
      aim(x, y);
      frame = requestAnimationFrame(scroll);
    };

    const aim = (x, y) => {
      const next = document.elementFromPoint(x, y)?.closest('[data-cat]') || null;
      if (next === over) return;
      over?.classList.remove('drop-here');
      over = next;
      over?.classList.add('drop-here');
    };

    drag = {
      move() {
        if (!ghost && Math.hypot(at[0] - from[0], at[1] - from[1]) > 12) start();
        if (ghost) { ghost.style.transform = `translate(${at[0]}px, ${at[1]}px)`; aim(at[0], at[1]); }
      },
      end(released) {
        const target = released && over ? { cat: over.dataset.cat, sub: over.dataset.sub || '' } : null;
        const moved = !!ghost;
        cancelAnimationFrame(frame);
        over?.classList.remove('drop-here');
        ghost?.remove(); tray?.remove();
        card.classList.remove('lifted');
        drag = null;
        setTimeout(() => { window.cardDragging = false; });
        if (!released) return;
        if (!moved) return menu();
        if (target && !(target.cat === here.cat && target.sub === here.sub)) drop(target.cat, target.sub);
      },
    };
  };
})();
