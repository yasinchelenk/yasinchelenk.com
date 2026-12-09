// CHARTERING · Fleet · Open positions: where and when each vessel opens, as a position list for brokers.
// Port and dates default to the redelivery range and the min / max redelivery; what the desk types is kept on the
// vessel (open_port, open_from, open_to, open_specs, open_note, open_hide — modules/chartering_open.php).
// Nothing is sent from here: the text is copied or opened in the user's own mail client.
import { h, fill, toast, copyText, today, daysBetween } from '../core/dom.js';
import { put } from '../core/api.js';
import { modal } from '../core/ui.js';

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const d = (iso) => ({ day: Number(iso.slice(8, 10)), mon: MON[Number(iso.slice(5, 7)) - 1], year: iso.slice(0, 4) });

/** "20-25 DEC 2026", "28 DEC 2026 - 05 JAN 2027", "PROMPT" */
export function openDates(from, to, t = today()) {
    if (!from && !to) return 'PROMPT';
    if (from && from <= t && (!to || to <= t)) return 'PROMPT';
    const a = d(from ?? to);
    const b = d(to ?? from);
    if (!to || from === to) return `${String(a.day).padStart(2, '0')} ${a.mon} ${a.year}`;
    if (a.mon === b.mon && a.year === b.year) return `${String(a.day).padStart(2, '0')}-${String(b.day).padStart(2, '0')} ${a.mon} ${a.year}`;
    return `${String(a.day).padStart(2, '0')} ${a.mon}${a.year !== b.year ? ' ' + a.year : ''} - ${String(b.day).padStart(2, '0')} ${b.mon} ${b.year}`;
}

/** What the list shows for a vessel: typed values, else the redelivery. */
export function openOf(f, t = today()) {
    const port = f.open_port || f.redel_place || null;
    const from = f.open_from || f.redel_min || null;
    const to = f.open_to || f.redel_max || null;
    const specs = f.open_specs || [f.vessel_type, f.dwt ? `${Number(f.dwt).toLocaleString('en-US')} DWT` : null, f.teu ? `${f.teu} TEU` : null].filter(Boolean).join(' / ') || null;
    const days = from ? daysBetween(t, from) : null;
    // Shown unless hidden: vessels already open, or opening within 60 days
    const auto = ['open', 'idle'].includes(f.status) || (days !== null && days <= 60) || (!f.charterers && !f.redel_min);
    const show = f.open_hide === null || f.open_hide === undefined ? auto : !Number(f.open_hide);
    return { port, from, to, specs, days, show, auto, typed: !!(f.open_port || f.open_from || f.open_to) };
}

/** The e-mail text (Alpay abi's style: short, every line a fact). */
export function positionText(list, { user, intro = 'Please find below our open tonnage:', outro = 'Looking for suitable employment — please propose firm biz.' } = {}) {
    const items = list.map((f) => {
        const o = openOf(f);
        return [`M/V ${f.vessel}${o.specs ? ' – ' + o.specs : ''}`, `OPEN ${o.port ?? 'TBA'} ${openDates(o.from, o.to)}`.replace(/\s+/g, ' ').trim(), f.open_note ? f.open_note : null].filter(Boolean).join('\n');
    });
    return ['Good day,', '', intro, '', items.join('\n\n'), '', outro, '', 'Best regards,', user?.name ?? ''].join('\n').trim();
}

/** Dialog over the whole fleet. opts: { canEdit, user, onChange } */
export function openPositionsDialog(fleet, { canEdit, user, onChange } = {}) {
    const rows = fleet.map((f) => ({ ...f }));
    const textBox = h('textarea.op-text', { rows: 14, spellcheck: false });
    const subj = h('input', { type: 'text', value: `Open tonnage – ${MON[Number(today().slice(5, 7)) - 1]} ${today().slice(0, 4)}`, style: { width: '100%' } });
    const draw = () => {
        textBox.value = positionText(rows.filter((f) => openOf(f).show), { user });
    };
    const save = async (f, field, value) => {
        if (!canEdit) return;
        f[field] = value;
        const upd = await put(`chartering/fleet/${f.id}`, { [field]: value });
        Object.assign(f, upd);
        draw();
        onChange?.();
    };
    const table = h('table.ch-table.op-table',
        h('thead', h('tr', ['In list', 'Vessel', 'Spec line', 'Opens at', 'From', 'To', 'Note (printed)', ''].map((x) => h('th', x)))),
        h('tbody', rows.map((f) => {
            const o = openOf(f);
            const inp = (field, ph, w = '150px', type = 'text') => h('input', { type, value: f[field] ?? '', placeholder: ph ?? '', style: { width: w }, disabled: !canEdit,
                on: { change: (e) => save(f, field, e.target.value || null).catch(() => {}) } });
            return h('tr' + (o.show ? '' : '.is-off'),
                h('td', h('input', { type: 'checkbox', checked: o.show, disabled: !canEdit, title: o.auto ? 'Önerilen: açık ya da 60 gün içinde açılıyor' : '', on: { change: (e) => save(f, 'open_hide', e.target.checked ? 0 : 1).catch(() => {}) } })),
                h('td', h('b', f.vessel), o.days !== null ? h('small.dim', o.days <= 0 ? ' · open' : ` · in ${o.days} d`) : null),
                h('td', inp('open_specs', o.specs ?? 'SDBC / 37,000 DWT / 2008 / GEARED', '240px')),
                h('td', inp('open_port', f.redel_place ?? 'port / range')),
                h('td', inp('open_from', null, '135px', 'date')),
                h('td', inp('open_to', null, '135px', 'date')),
                h('td', inp('open_note', 'e.g. ballast, 4x30t cranes', '180px')),
                h('td.dim', o.typed ? '' : f.redel_min ? 'from redelivery' : ''));
        })));
    draw();
    modal({ title: 'Open positions — position list for brokers', width: 1250,
        body: h('div.op-dialog',
            h('p.dim', 'Boş bırakılan liman ve tarihler redelivery range / min–max redelivery’den gelir. Burada yazılan değerler gemide saklanır; liste her açılışta güncel kalır.'),
            h('div.ch-scroll', table),
            h('label.ch-field', h('span.ch-field__label', 'Subject'), subj),
            h('label.ch-field', h('span.ch-field__label', 'E-mail text (edit freely before copying)'), textBox)),
        actions: [{ label: 'Close' },
            { label: 'Open in mail', onClick: () => { location.href = `mailto:?subject=${encodeURIComponent(subj.value)}&body=${encodeURIComponent(textBox.value)}`; return false; } },
            { label: 'Copy text', primary: true, onClick: async () => { await copyText(`${subj.value}\n\n${textBox.value}`); toast('Pozisyon listesi kopyalandı.'); return false; } }] });
}

