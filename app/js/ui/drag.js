// Pointer drag and drop for mouse, pen and touch (spec section 7).
// Mouse: press and move 6 px. Touch: long-press 400 ms (with a haptic tick), then drag.
// A dashed ghost stays at the origin, the lifted copy gets e2 elevation and a 1° tilt,
// and the drop target under the pointer is highlighted. Escape cancels.
//
// draggable(el, { data, targets: '[data-drop]', onDrop(target, data), canDrop(target, data) })
// Every drag also has a non-drag alternative on screen (a button or menu) for keyboard users.

const LONG_PRESS = 400;
const SLOP = 6;

export function draggable(el, { data, targets = '[data-drop]', onDrop, canDrop = () => true }) {
  el.classList.add('draggable');
  el.addEventListener('pointerdown', (down) => {
    if (down.button !== 0 || down.target.closest('button, a, input, select, textarea, label')) return;
    const touch = down.pointerType === 'touch';
    const start = { x: down.clientX, y: down.clientY };
    let active = false;
    let ghost = null;
    let over = null;
    let timer = null;
    let last = down;

    const begin = () => {
      active = true;
      try { el.setPointerCapture(down.pointerId); } catch { /* ignore */ }
      if (touch && navigator.vibrate) navigator.vibrate(10);
      const r = el.getBoundingClientRect();
      // A table row can't float on its own, so it travels as a card with its title.
      if (el.tagName === 'TR') {
        ghost = document.createElement('div');
        ghost.textContent = (el.querySelector('.title') || el.cells[0])?.textContent || '';
      } else ghost = el.cloneNode(true);
      ghost.classList.add('drag-ghost');
      Object.assign(ghost.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${el.tagName === 'TR' ? Math.min(r.width, 360) : r.width}px`, pointerEvents: 'none', zIndex: 80, fontWeight: 600 });
      ghost.dataset.dx = String(start.x - r.left);
      ghost.dataset.dy = String(start.y - r.top);
      document.body.append(ghost);
      el.classList.add('drag-origin');
      document.body.classList.add('dragging');
    };
    const move = (e) => {
      const dist = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      if (!active) {
        if (touch) { if (dist > 8) cleanup(); return; } // a plain swipe scrolls
        if (dist < SLOP) return;
        begin();
      }
      e.preventDefault();
      last = e;
      ghost.style.left = `${e.clientX - Number(ghost.dataset.dx)}px`;
      ghost.style.top = `${e.clientY - Number(ghost.dataset.dy)}px`;
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest(targets);
      const target = hit && canDrop(hit, data, e) ? hit : null;
      if (target !== over) { over?.classList.remove('drop-over'); over = target; over?.classList.add('drop-over'); }
      autoScroll(e.clientX, e.clientY);
    };
    const up = () => {
      const target = over;
      const was = active;
      cleanup();
      if (was) { el.dataset.justDragged = '1'; setTimeout(() => delete el.dataset.justDragged, 50); }
      if (was && target) onDrop(target, data, last);
      window.dispatchEvent(new Event('hub:dragend'));
    };
    const key = (e) => { if (e.key === 'Escape') cleanup(); };
    const blockTouchScroll = (e) => { if (active) e.preventDefault(); };
    function cleanup() {
      clearTimeout(timer);
      over?.classList.remove('drop-over');
      ghost?.remove();
      el.classList.remove('drag-origin');
      document.body.classList.remove('dragging');
      active = false;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('keydown', key);
      el.removeEventListener('touchmove', blockTouchScroll);
    }
    if (touch) timer = setTimeout(begin, LONG_PRESS);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cleanup);
    window.addEventListener('keydown', key);
    el.addEventListener('touchmove', blockTouchScroll, { passive: false });
  });
  // Suppress the click that follows a drag so the row doesn't also open.
  el.addEventListener('click', (e) => { if (el.dataset.justDragged) { e.stopPropagation(); e.preventDefault(); delete el.dataset.justDragged; } }, true);
}

function autoScroll(x, y) {
  const edge = 60;
  // Over the list beside the calendar, that's what scrolls.
  const tray = document.querySelector('.cal-tray');
  const r = tray?.getBoundingClientRect();
  if (r && x >= r.left && x <= r.right) {
    if (y < Math.max(0, r.top) + edge) tray.scrollBy(0, -12);
    else if (y > Math.min(window.innerHeight, r.bottom) - edge) tray.scrollBy(0, 12);
    return;
  }
  const sc = document.querySelector('.cal-scroll');
  const by = (d) => (sc ? sc.scrollBy(0, d) : window.scrollBy(0, d));
  if (y < edge + (sc ? sc.getBoundingClientRect().top : 0)) by(-12);
  else if (y > window.innerHeight - edge) by(12);
}
