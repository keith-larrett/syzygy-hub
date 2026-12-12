// Undo toast: 6 seconds, brass bar drains. Ctrl-Z (Cmd-Z) also undoes.
import { h, clear } from '../lib/h.js';
import * as store from '../data/store.js';

const DURATION = 6000;
let host;
let timer;

export function initToasts() {
  host = h('div.toast-host', { role: 'status', 'aria-live': 'polite' });
  document.body.append(host);
  window.addEventListener('hub:undoable', (e) => showUndo(e.detail.label));
  window.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing && store.canUndo()) {
      e.preventDefault();
      doUndo();
    }
  });
}

function doUndo() {
  const label = store.undo();
  if (label) toast(`Undone: ${label}`);
}

export function toast(message, { action, duration = 3500 } = {}) {
  clearTimeout(timer);
  clear(host);
  const t = h('div.toast', h('span', message), action, h('i.drain', { style: { animationDuration: `${duration}ms` } }));
  host.append(t);
  timer = setTimeout(() => t.remove(), duration);
}

function showUndo(label) {
  toast(label, {
    duration: DURATION,
    action: h('button.btn', { type: 'button', onclick: () => { clear(host); doUndo(); } }, 'Undo'),
  });
}
