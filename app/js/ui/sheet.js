// Modal sheet: a centred dialog on laptop and tablet, a bottom sheet on phone.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';

/**
 * openSheet({ title, body, actions }) -> { close, el }
 * body: Node; actions: Node[] for the footer.
 */
export function openSheet({ title, body, actions = [], onClose }) {
  const dlg = h('dialog.sheet', { 'aria-label': title },
    h('div.sheet-head',
      h('h2', title),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: () => close() }, icon('close'))),
    h('div.sheet-body', body),
    actions.length ? h('div.sheet-foot', actions) : null);
  document.body.append(dlg);
  dlg.addEventListener('close', () => { dlg.remove(); onClose?.(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.showModal();
  function close() { if (dlg.open) dlg.close(); }
  return { close, el: dlg };
}

/** Promise-based confirm. */
export function confirmSheet({ title, message, confirmLabel = 'Delete', danger = true }) {
  return new Promise((resolve) => {
    let answered = false;
    const { close } = openSheet({
      title,
      body: h('p', { style: { margin: 0 } }, message),
      actions: [
        h('button.btn', { type: 'button', onclick: () => close() }, 'Cancel'),
        h(`button.btn.${danger ? 'primary' : 'primary'}`, { type: 'button', onclick: () => { answered = true; resolve(true); close(); } }, confirmLabel),
      ],
      onClose: () => { if (!answered) resolve(false); },
    });
  });
}
