// CHARTERING · Claims: one file per claim or P&I case — parties, P&I club and reference, amounts, the time bar and
// what it rests on, the next action, and a timeline of mails, calls, notes and documents (modules/chartering_claims.php).
// Time bars and next actions also appear in Fixtures → Deadlines and Market → Upcoming.
import { h, fill, toast, debounce, fmtDate, today, addDays, copyText, matches, nowLocal } from '../core/dom.js';
import { get, post, put, del } from '../core/api.js';
import { confirmPop, segmented } from '../core/ui.js';
import { live } from '../core/live.js';
import { specForm, dueBadge, fmt } from '../chartering/ui.js';

export const KINDS = { cargo: 'Cargo claim', demurrage: 'Demurrage / despatch', offhire: 'Off-hire', performance: 'Speed & consumption', hire: 'Hire / deductions',
    damage: 'Damage (stevedore / contact)', bunker: 'Bunker quality / quantity', pi: 'P&I case', charterparty: 'Other CP dispute', other: 'Other' };
const SIDES = { claimant: 'We claim', respondent: 'Claim against us', notify: 'Notification only' };
const STATUS = { open: ['Open', 'amber'], notified: ['Notified', 'blue'], under_review: ['Under review', 'blue'], negotiating: ['Negotiating', 'purple'],
    settled: ['Settled', 'green'], rejected: ['Rejected', 'gray'], withdrawn: ['Withdrawn', 'gray'], closed: ['Closed', 'gray'] };
const EVENT_KINDS = { mail_in: '✉ Mail in', mail_out: '✉ Mail out', call: '☎ Call', note: 'Note', document: 'Document', payment: 'Payment', deadline: 'Deadline' };
const CLOSED = ['settled', 'rejected', 'withdrawn', 'closed'];

/** Time bar presets: [label, days | years, from which date] — the CP / B/L / law of the case prevails. */
const TIME_BARS = [
    ['Hague / Hague-Visby — 1 year from delivery of the cargo', { years: 1 }, 'incident_date'],
    ['Hamburg Rules — 2 years from delivery', { years: 2 }, 'incident_date'],
    ['CP clause — 90 days', { days: 90 }, 'incident_date'],
    ['English law contract claim — 6 years', { years: 6 }, 'incident_date'],
];

const FORM = (vessels) => [
    ['ref', 'Ref', 'text'], ['status', 'Status', 'select', Object.fromEntries(Object.entries(STATUS).map(([k, [l]]) => [k, l]))],
    ['kind', 'Kind', 'select', KINDS], ['our_side', 'Our side', 'select', SIDES],
    ['title', 'Title (e.g. “Cargo shortage Poti”)', 'text', { span: 2 }], ['fleet_id', 'Vessel (Fleet)', 'select', { '': '—', ...Object.fromEntries(vessels.map((v) => [`v${v.id}`, v.vessel])) }], ['vessel', 'Vessel name (if not in Fleet)', 'text'],
    ['counterparty', 'Counterparty', 'text'], ['counterparty_ref', 'Their ref', 'text'], ['pi_club', 'P&I club / correspondent', 'text'], ['pi_ref', 'P&I ref', 'text'],
    ['incident_date', 'Incident / delivery date', 'date'], ['notified_date', 'Notified on', 'date'], ['pi_notified', 'P&I notified on', 'date'], ['time_bar', 'Time bar', 'date'],
    ['time_bar_basis', 'Time bar based on', 'text', { span: 2 }], ['currency', 'Currency', 'select', { USD: 'USD', EUR: 'EUR', GBP: 'GBP', TRY: 'TRY' }], ['amount', 'Amount claimed', 'num'],
    ['settled_amount', 'Settled amount', 'num'], ['next_due', 'Next action by', 'date'], ['next_action', 'Next action', 'text', { span: 2 }],
    ['documents', 'Documents in hand / still needed (CP, B/L, SOF, survey report …)', 'textarea', { span: 2 }], ['notes', 'Notes', 'textarea', { span: 2 }],
];

const badge = (s) => { const [l, c] = STATUS[s] ?? [s, 'gray']; return h('span.ch-badge.' + c, l); };
const amount = (c) => (c.amount ? `${c.currency ?? 'USD'} ${fmt(c.amount, 2)}` : '');

/** Short text of the file for a mail to P&I / brokers */
function summaryText(c, events) {
    return [
        `${c.ref} – ${c.vessel ? 'MV ' + c.vessel + ' – ' : ''}${c.title}`,
        `Kind: ${KINDS[c.kind] ?? c.kind} (${SIDES[c.our_side] ?? ''})`,
        c.counterparty ? `Counterparty: ${c.counterparty}${c.counterparty_ref ? ` (ref ${c.counterparty_ref})` : ''}` : null,
        c.pi_club ? `P&I: ${c.pi_club}${c.pi_ref ? ` (ref ${c.pi_ref})` : ''}${c.pi_notified ? `, notified ${fmtDate(c.pi_notified)}` : ''}` : null,
        c.incident_date ? `Incident / delivery: ${fmtDate(c.incident_date)}` : null,
        c.amount ? `Amount claimed: ${amount(c)}` : null,
        c.time_bar ? `Time bar: ${fmtDate(c.time_bar)}${c.time_bar_basis ? ` (${c.time_bar_basis})` : ''}` : null,
        `Status: ${STATUS[c.status]?.[0] ?? c.status}${c.next_action ? ` · next: ${c.next_action}${c.next_due ? ` by ${fmtDate(c.next_due)}` : ''}` : ''}`,
        events.length ? '' : null,
        events.length ? 'Timeline:' : null,
        ...[...events].reverse().map((e) => `${e.at.slice(8, 10)}.${e.at.slice(5, 7)}.${e.at.slice(0, 4)} – ${EVENT_KINDS[e.kind]?.replace(/^\W+\s*/, '') ?? e.kind}: ${e.text}`),
    ].filter((x) => x !== null).join('\n');
}

export async function mount(el, ctx, param) {
    el.lang = 'en';
    const canEdit = ctx.allowed('ch-claims');
    let view = 'open';
    let search = '';
    let list = [];
    let current = null;
    const vessels = ctx.allowed('ch-fleet') ? await get('chartering/fleet').catch(() => []) : [];
    const body = h('div.cl');

    async function load() {
        list = await get('chartering/claims', { status: view });
        if (current) await openClaim(current.id, true); else drawList();
    }

    function drawList() {
        current = null;
        const rows = list.filter((c) => matches([c.ref, c.title, c.vessel, c.counterparty, c.pi_club, c.pi_ref, c.counterparty_ref, c.notes].join(' '), search));
        fill(body,
            h('div.toolbar',
                canEdit ? h('button.primary', { type: 'button', on: { click: () => openClaim(null) } }, '+ New claim') : null,
                h('input.search-input', { type: 'search', placeholder: 'Ref, vessel, counterparty, P&I…', value: search, style: { width: '240px' },
                    on: { input: debounce((e) => { search = e.target.value; drawList(); body.querySelector('input[type=search]')?.focus(); }, 200) } }),
                segmented([{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All' }], view, (v) => { view = v; load(); }),
                h('span.spacer'), h('span.dim', `${rows.length} file${rows.length === 1 ? '' : 's'}`)),
            rows.length ? h('div.ch-scroll', h('table.ch-table.cl-table',
                h('thead', h('tr', ['Ref', 'Vessel', 'Title', 'Kind', 'Side', 'Counterparty', 'P&I', 'Amount', 'Time bar', 'Next action', 'Status', 'Last'].map((x, i) => h(i === 7 ? 'th.r' : 'th', x)))),
                h('tbody', rows.map((c) => h('tr.cl-row' + (c.time_bar && c.time_bar < addDays(today(), 30) && !CLOSED.includes(c.status) ? '.is-late' : ''), { on: { click: () => openClaim(c.id) } },
                    h('td', h('b', c.ref)), h('td', c.vessel ?? ''), h('td', c.title), h('td', KINDS[c.kind] ?? c.kind), h('td', h('small', SIDES[c.our_side] ?? '')),
                    h('td', c.counterparty ?? ''), h('td', c.pi_club ? h('span', c.pi_club, c.pi_ref ? h('small.dim', ` ${c.pi_ref}`) : null) : ''), h('td.r', amount(c)),
                    h('td.nowrap', c.time_bar ? h('span', fmtDate(c.time_bar), ' ', CLOSED.includes(c.status) ? null : dueBadge(c.time_bar)) : h('span.dim', '—')),
                    h('td', c.next_action ? h('span', c.next_action, c.next_due ? [' ', dueBadge(c.next_due)] : null) : ''),
                    h('td', badge(c.status)), h('td', h('small.dim', c.last_event ? fmtDate(c.last_event.slice(0, 10)) : '')))))))
                : h('div.empty-state', view === 'open' ? 'Açık claim / P&I dosyası yok. “+ New claim” ile dosya açın: taraflar, P&I, tutar, time bar ve yazışma zaman çizelgesi bir arada durur; time bar Deadlines’a düşer.' : 'Kayıt yok.'));
    }

    async function openClaim(id, keep = false) {
        const c = id ? await get(`chartering/claims/${id}`) : { status: 'open', kind: 'other', our_side: 'respondent', currency: 'USD', notified_date: today() };
        const events = id ? await get(`chartering/claims/${id}/events`) : [];
        current = id ? c : null;
        const scroll = keep ? window.scrollY : 0;
        const w = { ...c, fleet_id: c.fleet_id ? `v${c.fleet_id}` : '' };
        const formBox = h('div');
        const drawForm = () => fill(formBox, specForm(w, FORM(vessels), { cols: 4 }));
        drawForm();
        const data = () => {
            const d = Object.fromEntries(FORM(vessels).map(([k]) => [k, w[k] === undefined || w[k] === '' ? null : w[k]]));
            d.fleet_id = d.fleet_id ? Number(String(d.fleet_id).replace(/^v/, '')) : null;
            return d;
        };
        const tb = h('select', { on: { change: (e) => {
            const p = TIME_BARS[Number(e.target.value)];
            e.target.value = '';
            if (!p) return;
            const base = w[p[2]] || today();
            const dt = new Date(base + 'T00:00:00Z');
            if (p[1].years) dt.setUTCFullYear(dt.getUTCFullYear() + p[1].years);
            if (p[1].days) dt.setUTCDate(dt.getUTCDate() + p[1].days);
            w.time_bar = dt.toISOString().slice(0, 10);
            w.time_bar_basis = `${p[0]} (from ${fmtDate(base)})`;
            drawForm();
        } } }, h('option', { value: '' }, 'Time bar from…'), TIME_BARS.map(([l], i) => h('option', { value: i }, l)));

        const ev = { kind: 'note', at: nowLocal().replace('T', ' ').slice(0, 16), text: '', link: '' };
        const evForm = h('div');
        const drawEv = () => fill(evForm, specForm(ev, [['kind', 'Kind', 'select', EVENT_KINDS], ['at', 'When', 'datetime'], ['link', 'Link (mail / file, https://…)', 'text', { span: 2 }], ['text', 'What happened / what was said', 'textarea', { span: 4 }]], { cols: 4 }));
        drawEv();

        fill(body,
            h('div.toolbar',
                h('button', { type: 'button', on: { click: () => { current = null; load(); } } }, '← Claims'),
                h('h2.fl-title', c.ref ?? 'New claim'), c.status ? badge(c.status) : null, c.vessel ? h('span.dim', `MV ${c.vessel}`) : null, h('span.spacer'),
                id ? h('button', { type: 'button', title: 'P&I / broker maili için özet', on: { click: async () => { await copyText(summaryText(c, events)); toast('Özet kopyalandı.'); } } }, 'Copy summary') : null,
                id && canEdit ? h('button.danger.tiny', { type: 'button', on: { click: (e) => confirmPop(e.currentTarget, { text: `Delete ${c.ref} and its timeline? (History can bring it back)`, onYes: async () => { await del(`chartering/claims/${id}`); toast(`${c.ref} silindi.`); current = null; await load(); } }) } }, 'Delete') : null),
            h('section.ch-sec.cat-red', h('header.ch-sec__head.is-static', h('span.ch-sec__title', 'Case file'), h('span.spacer'), canEdit ? tb : null,
                canEdit ? h('button.primary', { type: 'button', on: { click: async () => {
                    const row = id ? await put(`chartering/claims/${id}`, data()) : await post('chartering/claims', data());
                    toast(`${row.ref} kaydedildi.`);
                    if (!id) { list = await get('chartering/claims', { status: view }); return openClaim(row.id); }
                    await openClaim(row.id, true);
                } } }, 'Save') : null),
            h('div.ch-sec__body', formBox,
                h('p.ch-disclaimer', 'Time bar önerileri hatırlatma içindir: CP’deki claim maddesi, B/L şartları ve geçerli hukuk esastır; emin olmadığınızda P&I / avukata danışın.'))),
            id ? h('section.ch-sec.cat-indigo', h('header.ch-sec__head.is-static', h('span.ch-sec__title', 'Timeline'), h('span.ch-sec__badge', String(events.length))),
                h('div.ch-sec__body',
                    canEdit ? h('div.cl-ev-add', evForm, h('button.primary.tiny', { type: 'button', on: { click: async () => {
                        if (!ev.text.trim()) return toast('Açıklama yazın.', 'error');
                        await post('chartering/claim-events', { claim_id: id, kind: ev.kind, at: ev.at, text: ev.text, link: ev.link || null });
                        toast('Eklendi.');
                        await openClaim(id, true);
                    } } }, 'Add to timeline')) : null,
                    events.length ? h('ul.cl-timeline', events.map((e) => h('li.is-' + e.kind,
                        h('span.cl-timeline__when', `${e.at.slice(8, 10)}-${e.at.slice(5, 7)}-${e.at.slice(0, 4)} ${e.at.slice(11, 16)}`), ' ',
                        h('span.ch-badge.' + (e.kind === 'mail_in' ? 'green' : e.kind === 'mail_out' ? 'blue' : e.kind === 'payment' ? 'purple' : 'gray'), EVENT_KINDS[e.kind] ?? e.kind), ' ',
                        h('span', e.text), e.link ? [' ', h('a', { href: e.link, target: '_blank', rel: 'noopener' }, 'open ↗')] : null, h('small.dim', ` · ${e.created_by ?? ''}`),
                        canEdit ? h('button.tiny.ghost', { type: 'button', title: 'Sil (History’den geri alınabilir)', on: { click: async () => { await del(`chartering/claim-events/${e.id}`); openClaim(id, true); } } }, '✕') : null)))
                        : h('p.dim', 'Henüz kayıt yok. Gelen / giden mailleri, aramaları ve belgeleri sırasıyla ekleyin.'))) : null);
        if (keep) window.scrollTo(0, scroll); else window.scrollTo(0, 0);
    }

    el.append(body);
    body.append(h('div.empty-state', 'Loading…'));
    await load();
    if (param?.openId) await openClaim(param.openId);
    const reload = debounce(load, 400);
    const offs = ['ch_claim', 'ch_claim_event'].map((e) => live.on(e, (c) => { if (!c.mine) reload(); }));
    return { dispose: () => offs.forEach((o) => o()) };
}
