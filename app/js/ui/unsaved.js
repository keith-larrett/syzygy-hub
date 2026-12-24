// "Save your changes?" when you leave a screen that has some.
import { h } from '../lib/h.js';
import { setLeaveGuard } from '../lib/router.js';
import { openSheet } from './sheet.js';

/**
 * Call each time the screen draws.
 *   dirty(): are there unsaved changes?   save(): Promise<true when saved>   discard(): forget them
 */
export function guardUnsaved({ what, dirty, save, discard }) {
  let open = false;
  setLeaveGuard({
    blocks: dirty,
    ask(go) {
      if (open) return;
      open = true;
      const { close } = openSheet({
        title: 'You haven\'t saved',
        body: h('p', { style: { margin: 0 } }, `Your changes to ${what()} will be lost if you leave now. Close this to go back to them.`),
        actions: [
          h('button.btn', { type: 'button', onclick: () => { close(); discard(); go(); } }, 'Leave without saving'),
          h('button.btn.primary', { type: 'button', onclick: async () => { close(); if (await save()) go(); } }, 'Save and leave'),
        ],
        onClose: () => { open = false; },
      });
    },
  });
}
