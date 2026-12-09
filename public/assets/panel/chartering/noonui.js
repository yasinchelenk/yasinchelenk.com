// CHARTERING · Fleet · Noon reports (vessel page section + paste dialog).
// The master's e-mail is pasted as it is; chartering/engine/noon.js reads it, the fields are shown for checking
// (inferred ones in yellow) and saved per vessel. The section compares the last days with the CP speed & consumption
// warranty, shows the last position / ROB / ETA, flags an ETA that differs from the port call, and hands the sea
// reports to the TC Desk's speed & consumption claim.
import { h, fill, toast, download, fmtDate, copyText } from '../core/dom.js';
import { api, get, post, put, del } from '../core/api.js';
import { modal, confirmPop } from '../core/ui.js';
import { fmt, specForm, section } from './ui.js';
import { parseNoon, noonSummary, toPerfReports, fmtPos, noonLine, sortReports, KINDS } from './engine/noon.js';
import { normPort } from './engine/matching.js';

const FIELDS = [
    ['kind', 'Type', 'select', KINDS], ['at_utc', 'Time (UTC)', 'datetime'], ['at_lt', 'Time (LT)', 'datetime'], ['utc_offset', 'LT − UTC (h)', 'small'],
    ['lat', 'Lat (S = −)', 'small'], ['lon', 'Lon (W = −)', 'small'], ['course', 'Course °', 'small'], ['speed', 'Avg speed kn', 'small'],
    ['distance', 'Distance nm', 'small'], ['hours', 'Steaming h', 'small'], ['dist_to_go', 'To go nm', 'small'], ['bf', 'Beaufort', 'small'],
    ['fo_cons', 'FO cons t', 'small'], ['go_cons', 'GO cons t', 'small'], ['fo_rob', 'FO ROB t', 'small'], ['go_rob', 'GO ROB t', 'small'],
    ['fw_rob', 'FW ROB t', 'small'], ['dss', 'Douglas', 'small'], ['next_port', 'Next port', 'text'], ['eta', 'ETA', 'datetime'],
    ['eta_zone', 'ETA zone (LT / UTC)', 'text'], ['draft_fwd', 'Draft fwd m', 'small'], ['draft_aft', 'Draft aft m', 'small'],
    ['condition', 'Condition', 'select', { '': '—', ballast: 'Ballast', laden: 'Laden', part: 'Part laden' }],
    ['voy_ref', 'Voyage', 'text'], ['remarks', 'Remarks', 'textarea', { span: 3 }],
];
const KEYS = FIELDS.map(([k]) => k);
const PERF = [['perf_kn', 'CP speed kn', 'small'], ['perf_fo', 'CP FO t/day', 'small'], ['perf_go', 'CP GO t/day', 'small'], ['perf_note', 'Warranty clause (about, good weather …)', 'text']];

const stamp = (s) => (s ? `${s.slice(8, 10)}-${s.slice(5, 7)} ${s.slice(11, 16)}` : '');
const ago = (hrs) => (hrs === null ? '' : hrs < 1 ? 'just now' : hrs < 48 ? `${Math.round(hrs)} h ago` : `${Math.round(hrs / 24)} d ago`);
const signed = (x, d = 1) => (x === null || !Number.isFinite(x) ? '' : `${x >= 0 ? '+' : '−'}${fmt(Math.abs(x), d)}`);
const clean = (w) => Object.fromEntries(KEYS.map((k) => [k, w[k] === undefined || w[k] === '' ? null : w[k]]));

/** The fleet record a pasted report belongs to (IMO, then name / ex name). */
export function matchVessel(vessels, r) {
    const fold = (s) => String(s ?? '').toUpperCase().replace(/^M\/?V\.?\s*/, '').replace(/[^A-Z0-9]/g, '');
    return vessels.find((v) => r.imo && v.imo && String(v.imo) === String(r.imo))
        ?? vessels.find((v) => r.vessel && [v.vessel, v.ex_name].some((n) => n && fold(n) === fold(r.vessel)))
        ?? vessels.find((v) => r.vessel && [v.vessel, v.ex_name].some((n) => n && fold(r.vessel).includes(fold(n))))
        ?? null;
}

/**
 * Paste dialog. opts: { fleet (fixed vessel) | vessels (pick / auto-match), onSaved }
 */
export function pasteDialog({ fleet = null, vessels = [], onSaved } = {}) {
    const st = { text: '', subject: '', fleetId: fleet?.id ?? null, parsed: null, w: {} };
    const preview = h('div.nr-preview', h('p.dim', 'Paste the report (the whole e-mail is fine). Fields are read as you paste; check the yellow ones before saving.'));
    const vesselSel = fleet ? null : h('select', { on: { change: (e) => { st.fleetId = Number(e.target.value) || null; } } },
        h('option', { value: '' }, 'Vessel (auto from the report)…'), vessels.map((v) => h('option', { value: v.id }, v.vessel)));
    const read = () => {
        if (!st.text.trim()) return fill(preview, h('p.dim', 'Paste the report text.'));
        st.parsed = parseNoon(st.text, { subject: st.subject });
        st.w = clean(st.parsed);
        if (!fleet && !st.fleetId) {
            const m = matchVessel(vessels, st.parsed);
            if (m) { st.fleetId = m.id; vesselSel.value = String(m.id); }
        }
        fill(preview,
            st.parsed.warnings.length ? h('div.notice.warn', h('ul', st.parsed.warnings.map((x) => h('li', x)))) : null,
            st.parsed.vessel && !fleet ? h('p.dim', `Report says: ${st.parsed.vessel}${st.parsed.imo ? ` · IMO ${st.parsed.imo}` : ''}`) : null,
            specForm(st.w, FIELDS, { cols: 4, guessed: st.parsed.guessed }));
    };
    const ta = h('textarea.nr-paste', { rows: 10, placeholder: 'Paste the noon / COSP / EOSP / daily report here…', on: { input: (e) => { st.text = e.target.value; read(); } } });
    const subj = h('input', { type: 'text', placeholder: 'Mail subject (optional — helps with the report type)', on: { input: (e) => { st.subject = e.target.value; read(); } } });
    modal({ title: fleet ? `${fleet.vessel} — add report` : 'Add noon report', width: 1080,
        body: h('div.nr-dialog', h('div.toolbar', vesselSel, subj), ta, preview),
        actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async () => {
            if (!st.fleetId) { toast('Gemi seçin (rapordaki ad Fleet’te bulunamadı).', 'error'); return false; }
            if (!st.parsed) { toast('Önce raporu yapıştırın.', 'error'); return false; }
            try {
                const row = await post('chartering/noon-reports', { ...clean(st.w), fleet_id: st.fleetId, source: st.subject || null, raw: st.text.slice(0, 20000) }, { quiet: true });
                toast('Rapor kaydedildi.');
                onSaved?.(row);
            } catch (e) {
                if (e.status === 409) { toast('Bu rapor zaten kayıtlı (aynı gemi, tür ve saat).', 'error'); return false; }
                toast(e.message, 'error');
                return false;
            }
        } }] });
    setTimeout(() => ta.focus(), 50);
}

function editDialog(f, r, onSaved) {
    const w = { ...r };
    modal({ title: r.id ? `${f.vessel} — ${KINDS[r.kind] ?? r.kind} ${stamp(r.at_utc ?? r.at_lt)}` : `${f.vessel} — new report (typed)`, width: 1080,
        body: h('div', specForm(w, FIELDS, { cols: 4 }), r.source ? h('p.dim', `Mail: ${r.source}`) : null,
            !r.id ? null : h('details.nr-raw', { on: { toggle: async (e) => {
                if (!e.target.open || e.target.dataset.loaded) return;
                e.target.dataset.loaded = '1';
                const full = await get(`chartering/noon-reports/${r.id}`);
                e.target.append(h('pre.ch-src', full.raw ?? '(no text kept)'));
            } } }, h('summary', 'Original text'))),
        actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async () => {
            if (r.id) await put(`chartering/noon-reports/${r.id}`, clean(w));
            else await post('chartering/noon-reports', { ...clean(w), fleet_id: f.id });
            toast('Kaydedildi.');
            onSaved?.();
        } }] });
}

/**
 * Vessel page section. opts: { canEdit, ctx, calls (this vessel's active port calls), onChange, editCall }
 */
export function noonSection(f, { canEdit, ctx, calls = [], onChange } = {}) {
    const body = h('div', h('p.dim', 'Loading…'));
    let list = [];
    const reload = async () => { list = await get('chartering/noon-reports', { fleet_id: f.id, limit: 1000 }); draw(); };
    const perf = { perf_kn: f.perf_kn ?? null, perf_fo: f.perf_fo ?? null, perf_go: f.perf_go ?? null, perf_note: f.perf_note ?? null };

    const etaCheck = (s) => {
        const r = s.last;
        if (!r?.eta || !r.next_port || /UTC/i.test(r.eta_zone ?? '')) return null;
        const c = calls.find((x) => normPort(x.port) === normPort(r.next_port) || normPort(x.port).includes(normPort(r.next_port)) || normPort(r.next_port).includes(normPort(x.port)));
        if (!c) return h('div.notice.info', `Report gives ETA ${r.next_port} ${stamp(r.eta)} LT — no port call for ${r.next_port} yet.`);
        if (!c.eta) return canEdit ? h('div.notice.info', `Port call ${c.port} has no ETA. `, h('button.tiny', { type: 'button', on: { click: () => setEta(c, r.eta) } }, `Set ETA ${stamp(r.eta)} LT`)) : null;
        const diffH = (Date.parse(r.eta.replace(' ', 'T') + 'Z') - Date.parse(String(c.eta).replace(' ', 'T') + 'Z')) / 3600000;
        if (Math.abs(diffH) < 3) return null;
        return h('div.notice.warn', `Master’s ETA ${c.port} ${stamp(r.eta)} LT is ${signed(diffH, 0)} h from the port call’s ETA (${stamp(c.eta)} LT). `,
            canEdit ? h('button.tiny', { type: 'button', on: { click: () => setEta(c, r.eta) } }, 'Update port call ETA') : null);
    };
    const setEta = async (c, eta) => {
        await put(`chartering/port-calls/${c.id}`, { eta });
        toast(`${c.port} ETA güncellendi.`);
        onChange?.();
    };

    const draw = () => {
        const s = noonSummary(list, perf);
        const stat = (label, value, sub, cls = '') => h('div.ch-stat' + cls, h('span.ch-stat__label', label), h('span.ch-stat__value', value ?? '—'), h('span.ch-stat__sub', sub ?? ''));
        const last = s.last;
        const vs = (x, unit, worseUp) => (x === null ? '' : h('span.' + ((worseUp ? x > 0.05 : x < -0.05) ? 'red' : 'green'), ` ${signed(x, unit === 'kn' ? 2 : 1)} ${unit} vs CP`));
        const rows = sortReports(list).reverse();
        const table = (rs) => h('div.ch-scroll', h('table.ch-table.nr-table',
            h('thead', h('tr', ['Type', 'UTC', 'Position', 'kn', 'nm', 'h', 'FO', 'GO', 'ROB FO', 'ROB GO', 'BF/DSS', 'Next / ETA', ''].map((x, i) => h(i >= 3 && i <= 9 ? 'th.r' : 'th', x)))),
            h('tbody', rs.map((r) => h('tr.nr-row.is-' + r.kind, { on: { click: (e) => { if (canEdit && !e.target.closest('button')) editDialog(f, r, reload); } } },
                h('td', h('span.ch-badge.' + ({ noon: 'blue', cosp: 'green', eosp: 'purple', port: 'gray' }[r.kind] ?? 'gray'), KINDS[r.kind]?.split(' ')[0] ?? r.kind)),
                h('td.nowrap', r.at_utc ? stamp(r.at_utc) : h('span.amber', { title: 'Only LT — enter the offset' }, `${stamp(r.at_lt)} LT`)),
                h('td.nowrap', fmtPos(r.lat, r.lon)),
                h('td.r', r.speed !== null ? fmt(r.speed, 1) : ''), h('td.r', r.distance !== null ? fmt(r.distance, 0) : ''), h('td.r', r.hours !== null ? fmt(r.hours, 1) : ''),
                h('td.r', r.fo_cons !== null ? fmt(r.fo_cons, 1) : ''), h('td.r', r.go_cons !== null ? fmt(r.go_cons, 1) : ''),
                h('td.r', r.fo_rob !== null ? fmt(r.fo_rob, 1) : ''), h('td.r', r.go_rob !== null ? fmt(r.go_rob, 1) : ''),
                h('td', [r.bf, r.dss].some((x) => x !== null) ? `${r.bf ?? '–'}/${r.dss ?? '–'}` : ''),
                h('td', r.next_port ? h('span', r.next_port, r.eta ? h('small.dim', ` ${stamp(r.eta)} ${r.eta_zone ?? ''}`) : null) : ''),
                h('td.nowrap', h('button.tiny.ghost', { type: 'button', title: 'E-posta satırı olarak kopyala', on: { click: () => { copyText(noonLine(f.vessel, r)); toast('Kopyalandı.'); } } }, '⧉'),
                    canEdit ? h('button.tiny.ghost', { type: 'button', title: 'Sil (History’den geri alınabilir)', on: { click: (e) => confirmPop(e.currentTarget, { text: 'Delete this report?', onYes: async () => { await del(`chartering/noon-reports/${r.id}`); reload(); } }) } }, '✕') : null))))));
        fill(body,
            list.length ? h('div.ch-stats',
                stat('Last report', last ? `${KINDS[last.kind]?.split(' ')[0] ?? last.kind} ${stamp(last.at_utc ?? last.at_lt)}` : '—', last ? `${last.at_utc ? 'UTC' : 'LT'} · ${ago(s.lastAge)}` : '', s.lastAge !== null && s.lastAge > 30 ? '.is-alert' : ''),
                stat('Position', s.lastPos ? fmtPos(s.lastPos.lat, s.lastPos.lon) : '—', s.lastPos?.next_port ? `→ ${s.lastPos.next_port}${s.lastPos.eta ? ' ' + stamp(s.lastPos.eta) + ' ' + (s.lastPos.eta_zone ?? '') : ''}` : ''),
                stat(`Speed · last ${s.days} d`, s.speed !== null ? `${fmt(s.speed, 2)} kn` : '—', h('span', `${s.seaReports} sea reports`, vs(s.vsKn, 'kn', false))),
                stat('FO per day', s.foDay !== null ? `${fmt(s.foDay, 1)} t` : '—', h('span', s.goDay !== null ? `GO ${fmt(s.goDay, 2)} t/day` : '', vs(s.vsFo, 't', true))),
                stat('ROB', s.lastRob ? `${s.lastRob.fo_rob !== null ? fmt(s.lastRob.fo_rob, 1) : '–'} / ${s.lastRob.go_rob !== null ? fmt(s.lastRob.go_rob, 1) : '–'} t` : '—',
                    s.lastRob ? `FO / GO · ${stamp(s.lastRob.at_utc ?? s.lastRob.at_lt)}${s.endurance ? ` · FO ≈ ${fmt(s.endurance, 0)} d at this burn` : ''}` : '')) : null,
            list.length ? etaCheck(s) : null,
            h('div.nr-perf', h('span.ch-field__label', 'CP speed & consumption warranty'), specForm(perf, PERF, { cols: 4 }),
                canEdit ? h('button.tiny', { type: 'button', on: { click: async () => { await put(`chartering/fleet/${f.id}`, perf); toast('Garanti kaydedildi.'); draw(); } } }, 'Save warranty') : null),
            list.length ? table(rows.slice(0, 20)) : h('p.dim', 'Henüz rapor yok. Kaptanın noon / COSP / EOSP / günlük raporunu “+ Paste report” ile yapıştırın — her formatta okunur; sabah mail taraması da buraya işler.'),
            rows.length > 20 ? h('details', h('summary', `Older reports (${rows.length - 20})`), table(rows.slice(20))) : null);
    };

    const toClaim = () => {
        const reports = toPerfReports(list);
        if (!reports.length) return toast('Seyir (noon) raporu yok.', 'error');
        ctx.open('ch-tc', { perf: { name: `${f.vessel} performance ${fmtDate(reports[0].date)}–${fmtDate(reports.at(-1).date)}`, vessel: f.vessel,
            warrantedKn: perf.perf_kn, warrantedIfo: perf.perf_fo, warrantedMgo: perf.perf_go ?? 0, hireRate: f.hire_rate ?? null, reports } });
    };
    const exportXlsx = async () => {
        const res = await api('GET', 'chartering/noon-reports/export', { fleet_id: f.id }, { raw: true });
        download(await res.blob(), `${f.vessel} noon reports.xlsx`);
    };

    const el = section(`noon-${f.id}`, 'Noon reports', 'blue', body, {
        actions: h('span.toolbar',
            h('button.tiny', { type: 'button', title: 'Seyir raporlarını TC Desk’te hız & tüketim hesabına aktar', on: { click: toClaim } }, '→ Performance check'),
            h('button.tiny', { type: 'button', on: { click: () => exportXlsx().catch(() => {}) } }, 'Excel'),
            canEdit ? h('button.tiny', { type: 'button', on: { click: () => editDialog(f, { fleet_id: f.id, kind: 'noon' }, reload) } }, '+ Manual') : null,
            canEdit ? h('button.primary.tiny', { type: 'button', on: { click: () => pasteDialog({ fleet: f, onSaved: reload }) } }, '+ Paste report') : null),
    });
    el.classList.add('nr-sec');
    reload().catch(() => fill(body, h('p.dim', 'Raporlar yüklenemedi.')));
    el.reload = reload;
    return el;
}
