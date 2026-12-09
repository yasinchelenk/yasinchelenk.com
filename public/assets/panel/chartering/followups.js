// CHARTERING · Follow-ups: mails waiting for our answer or action, at the top of Fleet.
// The morning mail run adds them (one per message) and closes the ones answered in Sent Items; the desk adds, snoozes
// and closes them here. Due ones also appear in Fixtures → Deadlines and Market → Upcoming.
import { h, fill, toast, today, addDays, fmtDate, nowLocal } from '../core/dom.js';
import { get, post, put } from '../core/api.js';
import { modal } from '../core/ui.js';
import { specForm, dueBadge } from './ui.js';

const FORM = [
    ['subject', 'Mail subject', 'text', { span: 3 }], ['priority', 'Priority', 'select', { normal: 'Normal', high: 'High' }],
    ['from_name', 'From', 'text'], ['from_email', 'E-mail', 'email'], ['received_at', 'Received', 'datetime'], ['due', 'Answer by', 'date'],
    ['ask', 'What is asked / what we must do', 'textarea', { span: 4 }],
    ['mail_link', 'Link to the mail (Outlook web)', 'text', { span: 3 }], ['fleet_id', 'Vessel', 'select'],
    ['notes', 'Notes', 'text', { span: 4 }],
];

const ageText = (at) => {
    if (!at) return '';
    const hrs = (Date.now() - Date.parse(String(at).replace(' ', 'T'))) / 3600000;
    return !Number.isFinite(hrs) ? '' : hrs < 1 ? 'just now' : hrs < 48 ? `${Math.round(hrs)} h` : `${Math.round(hrs / 24)} d`;
};

function editor(fu, { vessels, onSaved }) {
    const w = { priority: 'normal', received_at: nowLocal().replace('T', ' ').slice(0, 16), due: today(), ...fu };
    // "v12" keys keep the "—" option first (numeric keys would be sorted before it)
    w.fleet_id = fu.fleet_id ? `v${fu.fleet_id}` : '';
    const spec = FORM.map((f) => (f[0] === 'fleet_id' ? ['fleet_id', 'Vessel', 'select', { '': '—', ...Object.fromEntries(vessels.map((v) => [`v${v.id}`, v.vessel])) }] : f));
    modal({ title: fu.id ? 'Follow-up' : 'New follow-up', width: 900, body: specForm(w, spec, { cols: 4 }),
        actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async () => {
            const data = Object.fromEntries(FORM.map(([k]) => [k, w[k] === undefined || w[k] === '' ? null : w[k]]));
            data.fleet_id = data.fleet_id ? Number(String(data.fleet_id).replace(/^v/, '')) : null;
            if (fu.id) await put(`chartering/followups/${fu.id}`, data); else await post('chartering/followups', data);
            toast('Kaydedildi.');
            onSaved?.();
        } }] });
}

/**
 * Fleet overview box. opts: { canEdit, vessels: [{id, vessel}], onOpenVessel }
 * Returns the section; .reload() refreshes it.
 */
export function followupsBox({ canEdit, vessels = [], onOpenVessel } = {}) {
    const el = h('section.ch-sec.cat-red.fu-box');
    let showDone = false;
    const reload = async () => {
        const [open, done] = await Promise.all([get('chartering/followups'), showDone ? get('chartering/followups', { status: 'done' }) : []]);
        draw(open, done);
    };
    const set = async (fu, data, msg) => { await put(`chartering/followups/${fu.id}`, data); toast(msg); reload(); };
    const row = (fu, done = false) => {
        const snoozed = fu.snooze_until && fu.snooze_until > today();
        return h('tr' + (fu.priority === 'high' ? '.is-high' : '') + (snoozed ? '.is-snoozed' : ''),
            h('td', fu.priority === 'high' ? h('span.ch-badge.red', 'high') : null, done ? h('span.ch-badge.green', fu.status === 'dismissed' ? 'dismissed' : 'done') : null),
            h('td.nowrap', h('span', { title: fu.received_at ?? '' }, ageText(fu.received_at)), h('small.dim', fu.received_at ? ` ${fu.received_at.slice(8, 10)}-${fu.received_at.slice(5, 7)}` : '')),
            h('td', h('b', fu.from_name ?? fu.from_email ?? ''), fu.from_email && fu.from_name ? h('small.dim', ` ${fu.from_email}`) : null),
            h('td.fu-subject', fu.mail_link ? h('a', { href: fu.mail_link, target: '_blank', rel: 'noopener', title: 'Maili Outlook’ta aç' }, fu.subject ?? '(no subject)') : (fu.subject ?? ''),
                fu.ask ? h('div.fu-ask', fu.ask) : null),
            h('td', fu.vessel ? h('button.ch-link', { type: 'button', on: { click: () => onOpenVessel?.(fu.fleet_id) } }, fu.vessel) : ''),
            h('td.nowrap', done ? h('small.dim', fu.done_at ? fmtDate(fu.done_at.slice(0, 10)) : '') : snoozed ? h('span.ch-badge.gray', `snoozed to ${fmtDate(fu.snooze_until)}`) : dueBadge(fu.due)),
            h('td.nowrap', !canEdit ? null : done
                ? h('button.tiny.ghost', { type: 'button', on: { click: () => set(fu, { status: 'open' }, 'Yeniden açıldı.') } }, 'Reopen')
                : [h('button.tiny', { type: 'button', title: 'Cevaplandı / yapıldı', on: { click: () => set(fu, { status: 'done' }, 'Tamamlandı.') } }, '✓ Done'), ' ',
                    h('select.tiny', { title: 'Ertele', on: { change: (e) => { const v = e.target.value; e.target.value = ''; if (v) set(fu, { snooze_until: addDays(today(), Number(v)), due: addDays(today(), Number(v)) }, 'Ertelendi.'); } } },
                        h('option', { value: '' }, 'Snooze'), h('option', { value: 1 }, 'tomorrow'), h('option', { value: 3 }, '3 days'), h('option', { value: 7 }, '1 week')), ' ',
                    h('button.tiny.ghost', { type: 'button', on: { click: () => editor(fu, { vessels, onSaved: reload }) } }, 'Edit'), ' ',
                    h('button.tiny.ghost', { type: 'button', title: 'Gerek yok (kapat)', on: { click: () => set(fu, { status: 'dismissed' }, 'Kapatıldı.') } }, '✕')]));
    };
    const draw = (open, done) => {
        const active = open.filter((x) => !(x.snooze_until && x.snooze_until > today()));
        const late = active.filter((x) => x.due && x.due < today()).length;
        fill(el,
            h('header.ch-sec__head.is-static', h('span.ch-sec__title', 'Waiting on us'), h('span.ch-sec__badge', String(active.length)),
                late ? h('span.ch-badge.red', `${late} overdue`) : null, h('span.dim.fl-hint', 'Mails asking us for an answer or action — the morning run adds them and closes the answered ones'),
                h('span.spacer'),
                h('label.check', h('input', { type: 'checkbox', checked: showDone, on: { change: (e) => { showDone = e.target.checked; reload(); } } }), 'show closed'),
                canEdit ? h('button.primary.tiny', { type: 'button', on: { click: () => editor({}, { vessels, onSaved: reload }) } }, '+ Follow-up') : null),
            h('div.ch-sec__body',
                open.length || done.length ? h('div.ch-scroll', h('table.ch-table.fu-table',
                    h('thead', h('tr', ['', 'Age', 'From', 'Subject / what is asked', 'Vessel', 'Due', ''].map((x) => h('th', x)))),
                    h('tbody', open.map((x) => row(x)), done.map((x) => row(x, true)))))
                    : h('p.dim', '✓ Cevap bekleyen mail yok.')));
    };
    el.append(h('div.empty-state', 'Loading…'));
    reload().catch(() => fill(el, h('p.dim', 'Follow-up listesi yüklenemedi.')));
    el.reload = reload;
    return el;
}
