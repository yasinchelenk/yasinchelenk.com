// Fleet → "Cargo & port history…": a vessel's previous cargoes and previous ports of call from its voyage log,
// ready to send to charterers / brokers (copy as e-mail text, PDF, Excel). Charterers' names are left out unless
// ticked — previous charterers are usually not shared with the next one.
import { h, fill, store, fmtDate, today } from '../core/dom.js';
import { get } from '../core/api.js';
import { modal } from '../core/ui.js';
import { fld, exportButtons } from './ui.js';
import { loadPorts } from './agents.js';
import { cargoHistory, portHistory } from './engine/voyhistory.js';

const COUNTS = { 3: 'Last 3', 5: 'Last 5', 7: 'Last 7', 10: 'Last 10', 15: 'Last 15', 20: 'Last 20', 0: 'All' };
/** Quantity for charterers abroad: 25,000.000 (the Excel cell keeps the number) */
const qtyCell = (v) => ({ v, t: Number(v).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }) });
const norm = (s) => String(s ?? '').trim().replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ');

/** Plain-text table for the e-mail: text columns left, number columns right, two spaces between. */
function textCols(head, rows, align) {
    const all = [head, ...rows].map((r) => r.map((c) => String(c ?? '')));
    const w = head.map((_, i) => Math.max(...all.map((r) => (r[i] ?? '').length)));
    return all.map((r) => r.map((c, i) => (align[i] === 'R' ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  ').trimEnd()).join('\n');
}

/** "2026-06-01 16:00" → "01-06-2026" (or with the time when asked) */
const when = (t, withTime) => {
    if (!t) return '';
    const [d, tm] = String(t).split(' ');
    const [y, m, dd] = d.split('-');
    return `${dd}-${m}-${y}${withTime && tm ? ' ' + tm : ''}`;
};

/**
 * vessels: Fleet rows [{ id, vessel, ex_name, imo }]; vesselId: the one to start with; voyages: its voyage log if
 * already loaded (else fetched).
 */
export function historyDialog({ vessels, vesselId = null, voyages = null }) {
    const o = {
        id: vesselId ?? vessels[0]?.id ?? null,
        cargoes: store.get('ch_vh_cargoes', true), ports: store.get('ch_vh_ports', true),
        nCargo: store.get('ch_vh_ncargo', 5), nPort: store.get('ch_vh_nport', 10), since: '',
        charterers: store.get('ch_vh_charterers', false), qty: store.get('ch_vh_qty', true), times: store.get('ch_vh_times', false), voyNo: store.get('ch_vh_voyno', false),
        country: store.get('ch_vh_country', true),
    };
    const cache = new Map(voyages && vesselId ? [[Number(vesselId), voyages]] : []);
    let countryOf = () => '';
    loadPorts().then((ports) => {
        // Name → countries; a name found in more than one country (Alexandria EG / US …) is left blank rather than guessed
        const m = new Map();
        const add = (k, c) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(c); };
        for (const p of ports) if (p.country) { add(norm(p.name), p.country); add(norm(String(p.name).replace(/\s*\(.*\)\s*/, '')), p.country); }
        const one = (k) => (m.get(k)?.size === 1 ? [...m.get(k)][0] : null);
        countryOf = (name) => one(norm(name)) ?? (m.has(norm(name)) ? '' : one(norm(String(name ?? '').split(/[,(]/)[0])) ?? '');
        draw();
    });

    const vesselOf = () => vessels.find((v) => Number(v.id) === Number(o.id)) ?? null;
    const out = h('div.vh-out');
    const remember = (key, storeKey) => (e) => { o[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; if (storeKey) store.set(storeKey, o[key]); draw(); };
    const check = (key, storeKey, label, title) => h('label.check', { title }, h('input', { type: 'checkbox', checked: o[key], on: { change: remember(key, storeKey) } }), label);
    const countSel = (key, storeKey) => h('select', { on: { change: (e) => { o[key] = Number(e.target.value); store.set(storeKey, o[key]); draw(); } } },
        Object.entries(COUNTS).sort((a, b) => (Number(a[0]) || 999) - (Number(b[0]) || 999)).map(([v, l]) => h('option', { value: v, selected: Number(o[key]) === Number(v) }, l)));

    function tables(voys) {
        const opts = (n) => ({ last: Number(n) || 0, since: o.since || null });
        const cargo = o.cargoes ? cargoHistory(voys, opts(o.nCargo)) : null;
        const ports = o.ports ? portHistory(voys, opts(o.nPort)) : null;
        const cHead = ['Cargo', o.qty ? 'Qty (mt)' : null, 'Load port', 'Loaded', 'Discharge port', 'Discharged', o.charterers ? 'Charterers' : null, o.voyNo ? 'Voy no' : null];
        const cRows = (cargo ?? []).map((r) => [r.cargo ?? '—', o.qty ? (r.qty ? qtyCell(r.qty) : '') : null, r.load_port ?? '', when(r.loaded, o.times), r.disch_port ?? '', when(r.discharged, o.times),
            o.charterers ? r.charterers ?? '' : null, o.voyNo ? r.voy_no ?? '' : null]);
        const pHead = ['Port', o.country ? 'Country' : null, 'Arrived', 'Sailed', 'Activity', 'Cargo'];
        const pRows = (ports ?? []).map((r) => [r.port, o.country ? countryOf(r.port) : null, when(r.arrived, o.times), when(r.sailed, o.times), r.activity, r.cargo ?? '']);
        const strip = (a) => a.filter((x) => x !== null);
        return {
            cargo: cargo && { head: strip(cHead), rows: cRows.map(strip), n: cargo.length, align: strip(['L', o.qty ? 'R' : null, 'L', 'L', 'L', 'L', o.charterers ? 'L' : null, o.voyNo ? 'L' : null]) },
            ports: ports && { head: strip(pHead), rows: pRows.map(strip), n: ports.length, align: strip(['L', o.country ? 'L' : null, 'L', 'L', 'L', 'L']) },
        };
    }

    const label = (n, total, what) => (Number(n) > 0 ? `Last ${Math.min(Number(n), total)} ${what}` : `${what[0].toUpperCase()}${what.slice(1)}`);

    function build(v, t) {
        const name = `M/V ${v.vessel}`;
        const sub = [v.imo ? `IMO ${v.imo}` : null, v.ex_name ? `ex ${v.ex_name}` : null, `Newest first${o.times ? ' · times UTC' : ''}`, `as of ${fmtDate(today())}`].filter(Boolean).join(' · ');
        const plain = (rows) => rows.map((r) => r.map((c) => (c && typeof c === 'object' ? c.t : c)));
        const numbered = (t) => textCols(['No', ...t.head], plain(t.rows).map((r, i) => [`${i + 1}.`, ...r]), ['L', ...t.align]);
        const blocks = [];
        const text = [`${name}${v.imo ? ` (IMO ${v.imo})` : ''}`];
        if (t.cargo) {
            const title = label(o.nCargo, t.cargo.n, 'previous cargoes');
            blocks.push({ title, head: t.cargo.head, rows: t.cargo.rows, align: t.cargo.align });
            text.push('', title.toUpperCase(), t.cargo.rows.length ? numbered(t.cargo) : 'No cargo recorded.');
        }
        if (t.ports) {
            const title = label(o.nPort, t.ports.n, 'previous ports of call');
            blocks.push({ title, head: t.ports.head, rows: t.ports.rows, align: t.ports.align });
            text.push('', title.toUpperCase(), t.ports.rows.length ? numbered(t.ports) : 'No port call recorded.');
        }
        const what = [t.cargo ? 'cargoes' : null, t.ports ? 'ports' : null].filter(Boolean).join(' & ');
        return { text: text.join('\n'), report: { title: `${name} — previous ${what}`, file: `${v.vessel} previous ${what} ${today()}`, subtitle: sub, blocks } };
    }

    function table(t) {
        return h('div.ch-scroll', h('table.ch-table.vh-table',
            h('thead', h('tr', h('th.r', '#'), t.head.map((x, i) => h(t.align[i] === 'R' ? 'th.r' : 'th', x)))),
            h('tbody', t.rows.map((r, n) => h('tr', h('td.r.dim', String(n + 1)), r.map((c, i) => h(t.align[i] === 'R' ? 'td.r' : 'td', c && typeof c === 'object' ? c.t : c)))))));
    }

    async function draw() {
        const v = vesselOf();
        if (!v) { fill(out, h('p.dim', 'Fleet’te gemi yok.')); return; }
        if (!cache.has(Number(v.id))) {
            fill(out, h('p.dim', 'Loading…'));
            const f = await get(`chartering/fleet/${v.id}`).catch(() => null);
            cache.set(Number(v.id), f?.voyages_list ?? []);
            if (Number(o.id) !== Number(v.id)) return; // another vessel was picked meanwhile
        }
        const voys = cache.get(Number(v.id));
        const t = tables(voys);
        const empty = !voys.some((x) => x.load_port || x.disch_port);
        fill(out,
            h('div.toolbar.vh-actions', h('span.dim', `${v.vessel}${v.imo ? ' · IMO ' + v.imo : ''}`), h('span.spacer'), empty ? null : exportButtons(() => build(v, t))),
            empty ? h('div.empty-state', 'Bu geminin sefer kaydında liman yok — Fleet › gemi › Voyage log’a seferleri girin (veya Excel’den içe aktarın).') : null,
            !empty && t.cargo ? h('section.vh-block', h('h4', label(o.nCargo, t.cargo.n, 'previous cargoes'), h('span.ch-sec__badge', String(t.cargo.n))),
                t.cargo.n ? table(t.cargo) : h('p.dim', 'Bu aralıkta yük yok.')) : null,
            !empty && t.ports ? h('section.vh-block', h('h4', label(o.nPort, t.ports.n, 'previous ports of call'), h('span.ch-sec__badge', String(t.ports.n))),
                t.ports.n ? table(t.ports) : h('p.dim', 'Bu aralıkta liman yok.'),
                h('p.dim.ch-note', 'Aynı limanda tahliye + yükleme arka arkaya ise tek uğrak sayılır. Yalnızca sefer kaydındaki yükleme / tahliye limanları — bunker veya bekleme uğrakları kayıtta yoksa listede de yoktur.')) : null);
    }

    const controls = h('div.vh-controls',
        vessels.length > 1 ? fld('Vessel', h('select', { on: { change: (e) => { o.id = Number(e.target.value); draw(); } } },
            [...vessels].sort((a, b) => String(a.vessel).localeCompare(String(b.vessel))).map((v) => h('option', { value: v.id, selected: Number(v.id) === Number(o.id) }, v.vessel)))) : null,
        h('div.vh-pick', check('cargoes', 'ch_vh_cargoes', 'Previous cargoes'), countSel('nCargo', 'ch_vh_ncargo')),
        h('div.vh-pick', check('ports', 'ch_vh_ports', 'Previous ports'), countSel('nPort', 'ch_vh_nport')),
        fld('Since (optional)', h('input', { type: 'date', value: o.since, on: { change: (e) => { o.since = e.target.value || ''; draw(); } } })),
        h('div.vh-cols',
            check('qty', 'ch_vh_qty', 'Quantity'),
            check('country', 'ch_vh_country', 'Country', 'Ports veritabanındaki ülke — aynı adda birden çok ülkede liman varsa boş kalır'),
            check('times', 'ch_vh_times', 'Times (UTC)', 'Kapalıyken yalnızca tarih'),
            check('voyNo', 'ch_vh_voyno', 'Voy no'),
            check('charterers', 'ch_vh_charterers', 'Charterers', 'Önceki kiracıların adı — genelde yeni kiracıyla paylaşılmaz')));

    draw();
    modal({ title: 'Cargo & port history', width: 1080, className: 'vh-modal', body: h('div.vh', controls, out), actions: [{ label: 'Close' }] });
}
