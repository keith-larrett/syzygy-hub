// Insurance list: every machine and tool with what it cost, its insured value, serial number,
// photos and receipt, grouped by kind with totals. Prints cleanly (or saves as PDF) and
// downloads as a spreadsheet for the insurer.
import { h } from '../lib/h.js';
import { icon } from '../lib/icons.js';
import * as store from '../data/store.js';
import { money, plural } from '../lib/format.js';
import { insuranceGroups, insuranceCsv, insuredCents } from '../lib/equipment.js';

const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const KEY = 'hub-ins-photos';

export function renderInsurance(root) {
  root.classList.add('wide');
  const list = store.equipment();
  const { groups, total, missing } = insuranceGroups(list);
  const showPhotos = localStorage.getItem(KEY) !== '0';
  const today = new Date().toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' });

  const download = () => {
    const blob = new Blob([`﻿${insuranceCsv(list)}`], { type: 'text/csv' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `Syzygy Woodworks equipment ${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const gap = (n, what) => (n ? h('span.chip.st-warn', icon('warn'), `${n} ${what}`) : null);

  root.append(
    h('a.linkish.no-print', { href: '#/equipment', style: { display: 'inline-flex', alignItems: 'center', minHeight: '44px' } }, icon('chevronLeft', { size: 18 }), 'Equipment'),
    h('div.page-head',
      h('div.grow',
        h('h1', 'Equipment for insurance'),
        h('p.muted', { style: { margin: '4px 0 0' } }, `Syzygy Woodworks · ${today} · ${plural(total.count, 'item')}. Insured value is the replacement value where you've set one, otherwise the price paid.`)),
      h('div.no-print', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
        h('label', { style: { display: 'inline-flex', gap: '8px', alignItems: 'center', minHeight: '44px' } },
          h('input', { type: 'checkbox', checked: showPhotos, onchange: (ev) => { localStorage.setItem(KEY, ev.target.checked ? '1' : '0'); root.querySelector('.ins')?.classList.toggle('no-photos', !ev.target.checked); } }), 'Photos'),
        h('button.btn', { type: 'button', onclick: download }, icon('download', { size: 18 }), 'Spreadsheet'),
        h('button.btn.primary', { type: 'button', onclick: () => window.print() }, icon('download', { size: 18 }), 'Print or save PDF'))),
    h('div.ins-summary',
      h('div.card.pad', h('p.eyebrow', 'Insured value'), h('p.ins-big.num', money(total.insuredCents, { whole: true }))),
      h('div.card.pad', h('p.eyebrow', 'Price paid'), h('p.ins-big.num', money(total.paidCents, { whole: true }))),
      h('div.card.pad.no-print', h('p.eyebrow', 'To fill in'),
        missing.price + missing.receipt + missing.serial + missing.photo
          ? h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, gap(missing.price, 'without a value'), gap(missing.serial, 'without a serial'), gap(missing.receipt, 'without a receipt'), gap(missing.photo, 'without a photo'))
          : h('p', { style: { margin: 0 } }, icon('check', { size: 16 }), ' Everything has a value, serial, receipt and photo.'))),
    !groups.length ? h('div.card.pad', h('p.muted', { style: { margin: 0 } }, 'No equipment yet. Add machines on the Equipment screen, or import your Airtable list in Settings.')) :
    h(`div.ins${showPhotos ? '' : '.no-photos'}`, groups.map((g) => h('section.card.table-wrap.ins-group',
      h('table.table',
        h('caption', h('div.ins-cap', h('span', g.kind), h('span.num', `${plural(g.items.length, 'item')} · ${money(g.insuredCents, { whole: true })}`))),
        h('thead', h('tr', h('th.ins-ph', h('span.sr-only', 'Photo')), h('th', 'Item'), h('th', 'Maker and model'), h('th', 'Serial'), h('th', 'Bought'), h('th.num', 'Paid'), h('th.num', 'Insured'), h('th', 'Receipt'))),
        h('tbody', g.items.map((e) => h('tr',
          h('td.ins-ph', e.photo ? h('img', { src: e.photo, alt: '', loading: 'lazy' }) : null),
          h('td', h('a', { href: `#/equipment/${e.id}` }, e.name), (e.photos?.length || 0) > 1 ? h('span.muted.small', ` · ${e.photos.length} photos`) : null),
          h('td', [e.maker, e.model].filter(Boolean).join(' · ') || '—'),
          h('td.num', e.serial || '—', e.serial && e.serialFromPhoto ? h('span.muted.small', ' (from photo)') : null),
          h('td.num', fmtDate(e.boughtAt)),
          h('td.num', e.priceCents != null ? money(e.priceCents) : '—'),
          h('td.num', insuredCents(e) ? money(insuredCents(e)) : '—'),
          h('td', e.receipts?.length ? h('span', icon('check', { size: 14 }), ' Yes') : h('span.muted', 'No'))))),
        h('tfoot', h('tr', h('td.ins-ph'), h('td', { colspan: '4' }, `${g.kind} total`), h('td.num', money(g.paidCents)), h('td.num', h('strong', money(g.insuredCents))), h('td'))))))),
    groups.length ? h('div.card.pad.ins-total', h('span', `All equipment · ${plural(total.count, 'item')}`), h('span.num', 'Paid ', money(total.paidCents)), h('strong.num', 'Insured ', money(total.insuredCents))) : null,
  );
}
