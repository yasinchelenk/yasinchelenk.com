// CHARTERING · Fleet · Debit notes (vessel page section + editor).
// The owners' debit notes to charterers outside the hire statement (EUAs, crew lashing / reefer bonus, C/V/E, war risk,
// bunkers, claims) in the company layout; PDF and Excel are drawn on the server from the saved note
// (modules/chartering_debit.php). Letterhead, bill-to, vessel block and bank details come from the vessel and can be
// changed per note.
import { h, fill, toast, download, fmtDate, today } from '../core/dom.js';
import { api, get, post, put, del } from '../core/api.js';
import { modal, confirmPop } from '../core/ui.js';
import { fmt, specForm, section, numInput, parseNum } from './ui.js';
import { etsCost, phaseInPct, SCOPES } from './engine/ets.js';

export const KINDS = { eua: 'EU ETS allowances', lashing: 'Crew lashing bonus', reefer: 'Reefer bonus', cve: 'C/V/E', bunkers: 'Bunkers',
    war_risk: 'War risk premium', hire: 'Hire', claim: 'Claim', other: 'Other' };
const STATUS = { draft: ['Draft', 'gray'], sent: ['Sent', 'blue'], paid: ['Paid', 'green'], cancelled: ['Cancelled', 'gray'] };
const CUR = { USD: 'USD', EUR: 'EUR', GBP: 'GBP', TRY: 'TRY' };

const HEAD = [
    ['dn_no', 'Debit note no', 'text'], ['dn_date', 'Date', 'date'], ['due_date', 'Due date', 'date'], ['currency', 'Currency', 'select', CUR],
    ['kind', 'Kind', 'select', KINDS], ['subject', 'Subject (file name / mail)', 'text', { span: 3 }],
    ['bill_to', 'Bill To', 'text', { span: 2 }], ['owners', 'Owners (letterhead)', 'text', { span: 2 }],
    ['bill_to_address', 'Bill To address', 'textarea', { span: 2 }], ['owners_address', 'Owners’ address lines', 'textarea', { span: 2 }],
    ['cp_date', 'CP date', 'date'], ['flag', 'Flag', 'text'], ['delivery', 'Delivery (time / place)', 'text'], ['redelivery', 'Redelivery (time / place)', 'text'],
    ['bank', 'Bank account details (one “LABEL: value” per line)', 'textarea', { span: 2 }], ['remarks', 'Remarks on the note', 'textarea', { span: 2 }],
    ['notes', 'Internal notes (not printed)', 'text', { span: 4 }],
];
const HEAD_KEYS = HEAD.map(([k]) => k);

/** Starting lines for a new note of a kind (the clause numbers stay for the desk to fill). */
const STARTERS = {
    lashing: [{ type: 'heading', desc: 'CREW LASHING & REEFER BONUS' }, { type: 'line', desc: 'VOY …', days: null, unit: 'units', daily: 2 }, { type: 'note', desc: 'AS PER CP CLAUSE … - USD 2 PER UNIT' }],
    reefer: [{ type: 'heading', desc: 'REEFER BONUS' }, { type: 'line', desc: 'VOY …', unit: 'units' }, { type: 'note', desc: 'AS PER CP CLAUSE …' }],
    eua: [{ type: 'heading', desc: 'EU ETS - EMISSION ALLOWANCES (EUAs)' }, { type: 'note', desc: 'AS PER CP CLAUSE … (BIMCO ETS CLAUSE) - EUAs ATTRIBUTABLE TO CHARTERERS’ PERIOD' }],
    cve: [{ type: 'heading', desc: 'C/V/E (COMMUNICATION / VICTUALLING / ENTERTAINMENT)' }, { type: 'line', desc: 'PERIOD …', unit: 'days' }],
    war_risk: [{ type: 'heading', desc: 'ADDITIONAL WAR RISK PREMIUM' }, { type: 'line', desc: 'CALL …' }, { type: 'note', desc: 'AS PER UNDERWRITERS’ DEBIT NOTE (ATTACHED) - CP CLAUSE …' }],
    bunkers: [{ type: 'heading', desc: 'BUNKERS' }, { type: 'line', desc: 'VLSFO', unit: 'mt' }, { type: 'line', desc: 'LSMGO', unit: 'mt' }],
};

const amountOf = (it) => (it.type !== 'line' ? 0 : it.amount !== null && it.amount !== undefined && it.amount !== '' ? Number(it.amount) || 0 : (Number(it.days) || 0) * (Number(it.daily) || 0));
export const dnTotal = (items) => Math.round((items ?? []).reduce((s, it) => s + amountOf(it), 0) * 100) / 100;
const money = (x, cur = 'USD') => `${cur === 'USD' ? '$' : cur + ' '}${fmt(x, 2)}`;
const badge = (s) => { const [l, c] = STATUS[s] ?? [s, 'gray']; return h('span.ch-badge.' + c, l); };

async function exportDn(dn, format) {
    const res = await api('GET', `chartering/debit-notes/${dn.id}/${format}`, undefined, { raw: true });
    const name = `${dn.vessel ?? ''} - DEBIT NOTE ${dn.dn_no}${dn.subject ? ' - ' + dn.subject : ''}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
    download(await res.blob(), `${name}.${format}`);
}

/** EU ETS helper: fuels × factor × scope × phase-in → allowances; settled in kind (EUAs transferred) or in cash. */
function euaDialog(dn, onLine) {
    const st = { year: Number(String(dn.dn_date ?? today()).slice(0, 4)), scope: 50, fuels: [{ grade: 'VLSFO', tons: null }, { grade: 'LSMGO', tons: null }], price: null, kind: 'cash', from: '', to: '', voyage: '' };
    const out = h('div.dn-eua__out');
    const draw = () => {
        const r = etsCost({ fuels: st.fuels.filter((x) => x.tons), scopePct: st.scope, year: st.year, euaPrice: st.price ?? 0 });
        st.r = r;
        fill(out, h('p', `CO₂ ${fmt(r.co2, 1)} t · in scope ${st.scope}% × phase-in ${phaseInPct(st.year)}% → `, h('b', `${fmt(Math.ceil(r.allowances), 0)} EUAs`),
            st.kind === 'cash' && st.price ? h('span', ` × ${dn.currency ?? 'USD'} ${fmt(st.price, 2)} = `, h('b', money(Math.ceil(r.allowances) * st.price, dn.currency))) : h('span.dim', st.kind === 'kind' ? ' — transferred in kind (amount 0 on the note)' : ' — enter the price')),
            h('p.dim', 'Emisyon faktörleri: HFO 3.114, VLSFO (LFO) 3.151, MGO/MDO 3.206 t CO₂ / t yakıt (MRV varsayılanları). Kapsam: AB içi sefer ve AB limanında kalış %100, AB’ye giriş / çıkış seferi %50. Yıl kesinti oranı: 2024 %40, 2025 %70, 2026’dan itibaren %100. CP’deki ETS maddesi esastır.'));
    };
    const fuelRows = h('div', st.fuels.map((f) => h('div.toolbar', h('select', { on: { change: (e) => { f.grade = e.target.value; draw(); } } }, ['VLSFO', 'HSFO', 'ULSFO', 'LSMGO', 'MDO', 'LNG'].map((g) => h('option', { value: g, selected: g === f.grade }, g))),
        numInput(f, 'tons', draw, { small: true, placeholder: 't burnt (in the period)', width: '170px' }))));
    draw();
    modal({ title: 'EU ETS allowances — line for the debit note', width: 760,
        body: h('div.dn-eua',
            h('div.ch-grid', { style: { '--cols': 4 } },
                h('label.ch-field', h('span.ch-field__label', 'Emission year'), h('input', { type: 'text', inputmode: 'numeric', value: String(st.year), on: { input: (e) => { st.year = Number(e.target.value) || st.year; draw(); } } })),
                h('label.ch-field', h('span.ch-field__label', 'Scope'), h('select', { on: { change: (e) => { st.scope = Number(e.target.value); draw(); } } },
                    [[100, '100% — intra-EU voyage / at EU berth'], [50, '50% — voyage into / out of the EU'], [0, '0% — outside the EU']].map(([v, l]) => h('option', { value: v, selected: v === st.scope }, l)))),
                h('label.ch-field', h('span.ch-field__label', 'Settled'), h('select', { on: { change: (e) => { st.kind = e.target.value; draw(); } } }, h('option', { value: 'cash' }, 'In cash (price per EUA)'), h('option', { value: 'kind' }, 'In kind (EUAs transferred)'))),
                h('label.ch-field', h('span.ch-field__label', `EUA price (${dn.currency ?? 'USD'})`), numInput(st, 'price', draw, { dec: 2 }))),
            h('label.ch-field', h('span.ch-field__label', 'Period / voyage (printed)'), h('input', { type: 'text', placeholder: 'e.g. 01.01.2026 – 30.06.2026 · VOY 03/26', on: { input: (e) => { st.voyage = e.target.value; } } })),
            h('span.ch-field__label', 'Fuel burnt by grade'), fuelRows, out),
        actions: [{ label: 'Cancel' }, { label: 'Add line', primary: true, onClick: () => {
            const eua = Math.ceil(st.r?.allowances ?? 0);
            if (!eua) { toast('Yakıt miktarı girin.', 'error'); return false; }
            onLine([
                { type: 'line', desc: `EU ETS ALLOWANCES${st.voyage ? ' - ' + st.voyage : ''} (${fmt(st.r.co2Covered, 1)} T CO2 IN SCOPE)`, days: eua, unit: 'EUA',
                    daily: st.kind === 'cash' ? st.price : null, amount: st.kind === 'cash' ? null : 0 },
                { type: 'note', desc: `${st.fuels.filter((x) => x.tons).map((x) => `${x.grade} ${fmt(x.tons, 2)} MT`).join(' / ')} · SCOPE ${st.scope}% · PHASE-IN ${phaseInPct(st.year)}%${st.kind === 'kind' ? ' · TO BE TRANSFERRED IN KIND' : ''}` },
            ]);
        } }] });
}

/** Editor of one note (new: dn = { fleet_id, … }). */
export async function dnEditor(f, dn0, { canEdit, onSaved, ctx } = {}) {
    const isNew = !dn0.id;
    const numbering = isNew ? await get('chartering/debit-notes/numbering').catch(() => ({})) : {};
    const w = isNew ? {
        fleet_id: f.id, dn_date: today(), currency: 'USD', kind: 'other', bill_to: f.charterers, bill_to_address: f.charterers_address, owners: f.owners,
        owners_address: f.owners_address, cp_date: f.cp_date, flag: f.flag, bank: f.bank_details,
        delivery: [f.delivery_date ? fmtDate(f.delivery_date).replace(/-/g, '.') : null, f.delivery_time ? `${f.delivery_time} GMT` : null, f.delivery_place].filter(Boolean).join(' ') || null,
        redelivery: f.redel_place ?? null, items: [], ...dn0,
    } : { ...dn0, items: (dn0.items ?? []).map((x) => ({ ...x })) };
    const itemsBox = h('div.dn-items');
    const totalEl = h('b');
    const head = h('div');
    const drawHead = () => fill(head, specForm(w, HEAD, { cols: 4, onChange: () => { if (w.kind && !w.items.length && STARTERS[w.kind]) { w.items = STARTERS[w.kind].map((x) => ({ ...x })); drawItems(); } } }),
        isNew ? h('p.dim', `Boş bırakılırsa numara: ${numbering.next ?? 'yılın sıradaki numarası'}${numbering.last ? ` (sistem dışındaki son numara ${numbering.last})` : ''}.`) : null);
    const drawItems = () => {
        const row = (it, i) => {
            const amt = h('span.dn-amt');
            const upd = () => { amt.textContent = it.type === 'line' ? money(amountOf(it), w.currency) : ''; totalEl.textContent = money(dnTotal(w.items), w.currency); };
            upd();
            const move = (d) => { const j = i + d; if (j < 0 || j >= w.items.length) return; [w.items[i], w.items[j]] = [w.items[j], w.items[i]]; drawItems(); };
            return h('tr.dn-item.is-' + it.type,
                h('td', h('select', { on: { change: (e) => { it.type = e.target.value; drawItems(); } } }, [['heading', 'Heading'], ['line', 'Line'], ['note', 'Note']].map(([v, l]) => h('option', { value: v, selected: v === it.type }, l)))),
                h('td', h('input', { type: 'text', value: it.desc ?? '', style: { width: '100%' }, on: { input: (e) => { it.desc = e.target.value; } } })),
                it.type === 'line' ? [
                    h('td', numInput(it, 'days', upd, { small: true, width: '80px', placeholder: 'qty / days' })),
                    h('td', h('input', { type: 'text', value: it.unit ?? '', style: { width: '60px' }, placeholder: 'unit', on: { input: (e) => { it.unit = e.target.value; } } })),
                    h('td', numInput(it, 'daily', upd, { width: '90px', placeholder: 'rate', dec: 2 })),
                    h('td', h('input.ch-num', { type: 'text', value: it.amount ?? '', style: { width: '110px' }, placeholder: 'qty × rate', on: { input: (e) => { it.amount = parseNum(e.target.value); upd(); } } })),
                    h('td.r', amt)] : h('td', { colSpan: 5 }),
                h('td.nowrap', h('button.tiny.ghost', { type: 'button', on: { click: () => move(-1) } }, '↑'), h('button.tiny.ghost', { type: 'button', on: { click: () => move(1) } }, '↓'),
                    h('button.tiny.ghost', { type: 'button', on: { click: () => { w.items.splice(i, 1); drawItems(); } } }, '✕')));
        };
        const add = (type) => { w.items.push({ type, desc: '' }); drawItems(); };
        fill(itemsBox,
            h('table.ch-table.dn-table', h('thead', h('tr', ['', 'Description', 'Day/s · qty', 'Unit', 'Daily · rate', 'Amount (if fixed)', 'Amount', ''].map((x) => h('th', x)))),
                h('tbody', w.items.map(row)),
                h('tfoot', h('tr', h('td', { colSpan: 6 }, 'SUB TOTAL'), h('td.r', totalEl), h('td')))),
            h('div.toolbar', h('button.tiny', { type: 'button', on: { click: () => add('heading') } }, '+ Heading'), h('button.tiny', { type: 'button', on: { click: () => add('line') } }, '+ Line'),
                h('button.tiny', { type: 'button', on: { click: () => add('note') } }, '+ Note'),
                h('button.tiny', { type: 'button', title: 'Yakıt tüketiminden EUA hesapla', on: { click: () => euaDialog(w, (lines) => { w.items.push(...lines); drawItems(); }) } }, '+ EU ETS line…')));
        totalEl.textContent = money(dnTotal(w.items), w.currency);
    };
    drawHead();
    drawItems();
    const data = () => ({ ...Object.fromEntries(HEAD_KEYS.map((k) => [k, w[k] === undefined || w[k] === '' ? null : w[k]])), fleet_id: f.id,
        items: w.items.map((it) => ({ type: it.type, desc: it.desc ?? '', days: it.days ?? null, unit: it.unit ?? null, daily: it.daily ?? null, amount: it.amount === '' ? null : it.amount ?? null })) });
    const save = async () => {
        const row = w.id ? await put(`chartering/debit-notes/${w.id}`, data()) : await post('chartering/debit-notes', data());
        Object.assign(w, row);
        return row;
    };
    const after = (msg) => { toast(msg); onSaved?.(); };
    modal({ title: isNew ? `${f.vessel} — new debit note` : `${f.vessel} — debit note ${w.dn_no}`, width: 1150,
        body: h('div.dn-editor', head, h('h4', 'Lines'), itemsBox,
            !isNew ? h('p.dim', `Status: ${STATUS[w.status]?.[0] ?? w.status}${w.sent_date ? ` · sent ${fmtDate(w.sent_date)}` : ''}${w.paid_date ? ` · paid ${fmtDate(w.paid_date)}` : ''}${w.ledger_id ? ' · in Accounts' : ''}`) : null),
        actions: [
            !isNew && canEdit ? { label: 'Delete', danger: true, onClick: async () => { await del(`chartering/debit-notes/${w.id}`); after('Debit note silindi (History’den geri alınabilir).'); } } : null,
            { label: 'Close' },
            canEdit ? { label: 'PDF', onClick: async () => { await save(); await exportDn({ ...w, vessel: f.vessel }, 'pdf'); return false; } } : null,
            canEdit ? { label: 'Excel', onClick: async () => { await save(); await exportDn({ ...w, vessel: f.vessel }, 'xlsx'); return false; } } : null,
            canEdit ? { label: 'Save', primary: true, onClick: async () => { await save(); after(`Debit note ${w.dn_no} kaydedildi.`); } } : null,
        ].filter(Boolean) });
}

function paidDialog(dn, onSaved) {
    const w = { paid_date: today(), paid_amount: dn.total };
    modal({ title: `Debit note ${dn.dn_no} — payment received`, width: 560,
        body: specForm(w, [['paid_date', 'Received on', 'date'], ['paid_amount', `Amount (${dn.currency})`, 'num']], { cols: 2 }),
        actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async () => {
            await put(`chartering/debit-notes/${dn.id}`, { status: 'paid', ...w });
            toast('Ödeme işlendi.');
            onSaved?.();
        } }] });
}

/** Vessel page section: this vessel's debit notes. opts: { canEdit, ctx } */
export function debitSection(f, { canEdit, ctx } = {}) {
    const body = h('div', h('p.dim', 'Loading…'));
    let list = [];
    const reload = async () => { list = await get('chartering/debit-notes', { fleet_id: f.id }); draw(); };
    const quick = (d) => {
        if (!canEdit) return null;
        if (d.status === 'draft') return h('button.tiny', { type: 'button', on: { click: async () => { await put(`chartering/debit-notes/${d.id}`, { status: 'sent' }); toast('Sent olarak işaretlendi.'); reload(); } } }, 'Mark sent');
        if (d.status === 'sent') return [h('button.tiny', { type: 'button', on: { click: () => paidDialog(d, reload) } }, 'Paid…'), ' ',
            !d.ledger_id && ctx?.allowed('ch-accounts') && Number(d.total) ? h('button.tiny.ghost', { type: 'button', title: 'Accounts’a alacak olarak işle', on: { click: async () => { await post(`chartering/debit-notes/${d.id}/post`); toast('Accounts’a işlendi.'); reload(); } } }, '→ Accounts') : null];
        return null;
    };
    const draw = () => {
        const open = list.filter((d) => d.status === 'sent');
        fill(body,
            list.length ? h('div.ch-scroll', h('table.ch-table.dn-list',
                h('thead', h('tr', ['No', 'Date', 'Kind / subject', 'Bill to', 'Amount', 'Due', 'Status', 'Sent', 'Paid', ''].map((x, i) => h(i === 4 ? 'th.r' : 'th', x)))),
                h('tbody', list.map((d) => h('tr' + (d.status === 'sent' && d.due_date && d.due_date < today() ? '.is-late' : ''),
                    h('td', h('button.ch-link', { type: 'button', on: { click: () => dnEditor(f, d, { canEdit, onSaved: reload, ctx }) } }, h('b', d.dn_no))),
                    h('td', fmtDate(d.dn_date)), h('td', KINDS[d.kind] ?? d.kind, d.subject ? h('small.dim', ` · ${d.subject}`) : null), h('td', d.bill_to ?? ''),
                    h('td.r', money(Number(d.total) || 0, d.currency)), h('td', d.due_date ? fmtDate(d.due_date) : ''), h('td', badge(d.status), d.ledger_id ? h('small.dim', ' · Accounts') : null),
                    h('td', d.sent_date ? fmtDate(d.sent_date) : ''), h('td', d.paid_date ? h('span', fmtDate(d.paid_date), d.paid_amount ? h('small.dim', ` ${money(Number(d.paid_amount), d.currency)}`) : null) : ''),
                    h('td.nowrap', quick(d), ' ', h('button.tiny.ghost', { type: 'button', on: { click: () => exportDn({ ...d, vessel: f.vessel }, 'pdf').catch(() => {}) } }, 'PDF'))))),
                open.length ? h('tfoot', h('tr', h('td', { colSpan: 4 }, `Awaiting payment: ${open.length}`), h('td.r', h('b', money(open.reduce((s, d) => s + (Number(d.total) || 0), 0)))), h('td', { colSpan: 5 }))) : null))
                : h('p.dim', 'Henüz debit note yok. EUA, crew lashing / reefer bonus, C/V/E, war risk ya da bunker faturası için “+ Debit note” — şirketin debit note düzeninde PDF / Excel çıkar.'));
    };
    const numberingDialog = async () => {
        const cur = await get('chartering/debit-notes/numbering');
        const w = { last: cur.last ?? '' };
        modal({ title: 'Debit note numbering', width: 520,
            body: h('div', h('p', `Sıradaki numara: `, h('b', cur.next)), specForm(w, [['last', 'Last number used outside the system (e.g. 2026-022)', 'text', { span: 2 }]], { cols: 2 }),
                h('p.dim', 'Numaralar yıl içinde tüm gemiler için sıralıdır (YYYY-NNN). Sistem dışında kesilmiş son numarayı girerseniz sıradaki ondan devam eder.')),
            actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async () => { const r = await put('chartering/debit-notes/numbering', w); toast(`Sıradaki numara ${r.next}.`); } }] });
    };
    const el = section(`dn-${f.id}`, 'Debit notes', 'purple', body, {
        actions: h('span.toolbar',
            canEdit ? h('button.tiny', { type: 'button', on: { click: () => numberingDialog().catch(() => {}) } }, 'Numbering…') : null,
            canEdit ? h('button.primary.tiny', { type: 'button', on: { click: () => dnEditor(f, {}, { canEdit, onSaved: reload, ctx }).catch(() => {}) } }, '+ Debit note') : null),
    });
    el.classList.add('dn-sec');
    reload().catch(() => fill(body, h('p.dim', 'Debit note’lar yüklenemedi.')));
    el.reload = reload;
    return el;
}

export { SCOPES };
