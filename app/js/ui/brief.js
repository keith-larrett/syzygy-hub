// Daily Brief email: the "Send Daily Brief Now" button (Today and Settings) and its part of Settings.
import { h, clear } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import { localDate } from '../lib/time.js';
import * as store from '../data/store.js';
import * as brief from '../data/brief.js';
import { confirmSheet } from './sheet.js';
import { toast } from './toast.js';

/** Keep `el` drawn by `draw` while it's on the page. */
function live(el, draw) {
  const made = Date.now();
  const off = brief.onChange(() => { if (el.isConnected) draw(); else if (Date.now() - made > 1000) off(); });
  draw();
  return el;
}
const problem = (e) => toast(e?.message || 'That didn\'t work');

export function sendBriefButton() {
  const btn = h('button.btn', { type: 'button', onclick: async () => {
    try {
      const r = await brief.sendNow();
      if (r) toast(r.missing?.length ? 'Daily Brief sent, but some of the hub\'s data could not be read. The email says which.' : `Daily Brief sent to ${r.to}`);
    } catch (e) { problem(e); }
  } });
  return live(btn, () => {
    const { busy } = brief.getState();
    btn.disabled = busy;
    clear(btn).append(icon('mail', { size: 18 }), busy ? 'Working…' : 'Send Daily Brief Now');
  });
}

const whenText = (iso) => { const d = new Date(iso); return `${localDate(d) === localDate() ? 'today' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`; };

export function briefSection(section) {
  const demo = store.backendKind() !== 'firestore';
  const box = h('div', { style: { display: 'grid', gap: '14px' } });
  const st0 = brief.getState();
  if (!demo && !st0.status && !st0.error) brief.check();
  live(box, () => {
    const { status: st, error, notDeployed, busy } = brief.getState();
    const line = demo ? h('p.notice', icon('warn'), 'The email is sent by the real hub, not in demo mode.')
      : error ? h('p.notice', icon('warn'), notDeployed ? 'The part that sends the email isn\'t deployed yet. Follow docs/DAILY-BRIEF-SETUP.md.' : error)
        : !st ? h('p.muted', { style: { margin: 0 } }, 'Checking…')
          : h('p', { style: { margin: 0, display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
            st.connected ? h('span.chip.st-good', icon('check'), 'Connected') : h('span.chip.st-warn', icon('warn'), 'Not connected'),
            h('span.muted', st.lastSent ? `Last sent ${whenText(st.lastSent)}${st.lastKind === 'manual' ? ', by hand' : ''}` : 'Not sent yet'));
    clear(box).append(...[line,
      st?.lastError ? h('p.notice', icon('warn'), `The last try, ${whenText(st.lastErrorAt)}, didn't go: ${st.lastError}`) : null,
      h('div', { style: { display: 'flex', gap: '10px', flexWrap: 'wrap' } },
        h(`button.btn${st?.connected ? '' : '.primary'}`, { type: 'button', disabled: demo || busy, onclick: () => brief.connect().then(() => toast('Daily Brief connected. The first one comes at 4:00 am.'), problem) }, icon('mail', { size: 18 }), st?.connected ? 'Connect again' : 'Connect Gmail'),
        st?.connected ? sendBriefButton() : null,
        st?.connected ? h('button.btn.ghost.danger', { type: 'button', disabled: busy, onclick: async () => {
          if (await confirmSheet({ title: 'Stop the Daily Brief?', message: 'No more emails at 4:00 am, and the hub gives up its permission to send mail. You can connect again any time.', confirmLabel: 'Stop' })) brief.disconnect().then(() => toast('Daily Brief stopped'), problem);
        } }, 'Stop') : null)].filter(Boolean));
  });
  return section('Daily Brief email', 'Your schedule, tasks and projects, emailed to your Gmail at 4:00 am Eastern every day, for ChatGPT\'s 4:30 brief. The hub can only send with this, never read your mail.', box);
}
