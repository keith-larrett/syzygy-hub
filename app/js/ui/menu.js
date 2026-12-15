// Context menu (right-click, long-press or a ⋯ button share it). Items: { label, icon, onClick, danger, disabled }.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';

let open = null;

export function closeMenu() {
  if (!open) return;
  open.remove(); open = null;
  window.dispatchEvent(new Event('hub:dragend')); // let a held-back redraw happen
}

export function openMenu(x, y, items) {
  closeMenu();
  const menu = h('div.menu.card.ctx-menu', { role: 'menu' }, items.filter(Boolean).map((it) =>
    h(`button${it.danger ? '.danger-item' : ''}`, { type: 'button', role: 'menuitem', disabled: it.disabled, onclick: () => { closeMenu(); it.onClick(); } },
      it.icon ? icon(it.icon, { size: 20 }) : null, it.label)));
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  open = menu;
  menu.querySelector('button:not([disabled])')?.focus();
  setTimeout(() => {
    const off = (e) => { if (!menu.contains(e.target)) { closeMenu(); document.removeEventListener('pointerdown', off, true); } };
    document.addEventListener('pointerdown', off, true);
  }, 0);
  menu.addEventListener('keydown', (e) => {
    const btns = [...menu.querySelectorAll('button:not([disabled])')];
    const i = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') closeMenu();
    else if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus(); }
  });
  return menu;
}

/** Open a menu below a button. */
export function menuFrom(btn, items) {
  const r = btn.getBoundingClientRect();
  return openMenu(r.right - 220, r.bottom + 4, items);
}
