// Chartering Desk · Data transfer (admins): move all Chartering data from one install to another.
// Source: create a one-time transfer code (or download the export file).
// Target: pull with the source address + code (server to server) or upload the file → preview → import (replaces).
import { h, fill, toast } from '../core/dom.js';
import { api, get, post, del } from '../core/api.js';
import { modal, notice, confirmBox } from '../core/ui.js';

const LABELS = {
    ch_fleet: 'Fleet · vessels', ch_fleet_addenda: 'Fleet · CP addenda', ch_fleet_voyages: 'Fleet · voyage log', ch_fleet_hire_statements: 'Fleet · hire statements',
    ch_port_calls: 'Fleet · port calls', ch_noon_reports: 'Fleet · noon / position reports', ch_debit_notes: 'Fleet · debit notes', ch_followups: 'Fleet · follow-ups',
    ch_claims: 'Claims', ch_claim_events: 'Claims · timeline', ch_port_call_log: 'Fleet · port call contact log', ch_fixtures: 'Fixtures', ch_fixture_tasks: 'Fixtures · checklist',
    ch_templates: 'Fixtures · document templates', ch_estimates: 'Voyage estimates / relets', ch_vessel_profiles: 'Voyage · vessel profiles',
    ch_voyages: 'Operations · voyages', ch_voyage_milestones: 'Operations · milestones', ch_ledger: 'Accounts · ledger', ch_sofs: 'SOF', ch_sof_files: 'SOF · attachments',
    ch_sof_templates: 'SOF · templates', ch_sof_events: 'SOF · event dictionary', ch_laytime_calcs: 'Laytime & demurrage', ch_tc_calcs: 'TC Desk',
    ch_watchlist: 'Position Monitor · watchlist', ch_watch_events: 'Position Monitor · vessel events', ch_ais_positions: 'Position Monitor · AIS history', ch_ais_runs: 'AIS runs log',
    ch_tonnage: 'Tonnage', ch_cargo_orders: 'Cargo orders', ch_distances: 'Distances', ch_ports: 'Ports', ch_holidays: 'Holidays', ch_holiday_sync: 'Holiday sync log',
    ch_contacts: 'Contacts', ch_kb: 'Knowledge base', ch_kb_term_links: 'Knowledge · lesson links', ch_kb_sf_suggestions: 'Knowledge · SF suggestions',
    ch_market_indices: 'Market · indices', ch_charter_rates: 'Market · charter rates', ch_tc_rates: 'Market · TC rates', ch_bunker_prices: 'Market · bunkers',
    ch_market_notes: 'Market · notes & news', ch_market_fixtures: 'Market · reported fixtures', ch_route_rates: 'Market · Baltic routes', ch_region_aliases: 'Market · region mappings',
    ch_hb_runs: 'HandyBulk · import log', ch_hb_review: 'HandyBulk · review', ch_hb_news: 'HandyBulk · news', ch_hb_lessons: 'HandyBulk · lessons',
};
const label = (t) => LABELS[t] ?? t;
const num = (n) => (n ?? 0).toLocaleString('en-US');
const mb = (b) => (b / 1048576).toFixed(b < 1048576 ? 2 : 1) + ' MB';

export async function transferDialog() {
    let st = await get('chartering/transfer');
    const body = h('div', { style: { display: 'grid', gap: '16px' } });
    const dlg = modal({ title: 'Data transfer', wide: true, body });
    let preview = null;
    let result = null;

    const draw = () => fill(body,
        h('p.dim', { style: { margin: 0 } }, `This desk: ${st.site} · ${num(Object.values(st.counts).reduce((a, b) => a + b, 0))} chartering records · database v${st.schema}`),
        sendSection(), receiveSection());

    // ---- Source side
    let code = null;
    const sendSection = () => h('section', { style: { display: 'grid', gap: '8px' } },
        h('h4', { style: { margin: 0 } }, 'Send this desk’s data to another desk'),
        h('small.dim', 'Creates a one-time code (valid 30 minutes). On the other desk, enter this desk’s address and the code. Nothing here changes.'),
        code ? notice('ok', h('div', 'Transfer code: ', h('strong', { style: { fontFamily: 'monospace', fontSize: '15px', userSelect: 'all' } }, code.code),
            ' ', h('button.tiny', { type: 'button', on: { click: () => navigator.clipboard?.writeText(code.code).then(() => toast('Copied')) } }, 'Copy')),
        h('div', `Source address: ${code.site} · valid until ${code.until.slice(11, 16)}`))
            : st.code_until ? notice('info', `A code is active until ${st.code_until.slice(11, 16)}. Creating a new one cancels it.`) : null,
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h('button', { type: 'button', on: { click: async () => { code = await post('chartering/transfer/code'); st = await get('chartering/transfer'); draw(); } } }, code ? 'New code' : 'Create transfer code'),
            code || st.code_until ? h('button', { type: 'button', on: { click: async () => { await del('chartering/transfer/code'); code = null; st = await get('chartering/transfer'); draw(); } } }, 'Cancel code') : null,
            h('a.btn', { href: '/api/chartering/transfer/download', download: '', title: 'Same data as a file (.ndjson.gz), to upload on the other desk' }, 'Download export file')),
        st.last_export ? h('small.dim', `Last export: ${st.last_export.at} (${st.last_export.via}) · ${num(st.last_export.rows)} records, ${st.last_export.files} files`) : null);

    // ---- Target side
    const url = h('input', { type: 'url', placeholder: 'https://yasinchelenk.com', style: { flex: '1 1 220px' } });
    const codeIn = h('input', { type: 'text', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', autocomplete: 'off', spellcheck: false, style: { flex: '1 1 260px', fontFamily: 'monospace' } });
    const fileIn = h('input', { type: 'file', accept: '.gz,application/gzip' });
    const busy = h('span.dim');
    const run = async (btn, fn) => {
        btn.disabled = true;
        busy.textContent = 'Working… do not close this window.';
        try { await fn(); } catch { /* shown as a toast by api() */ } finally { btn.disabled = false; busy.textContent = ''; }
    };
    const receiveSection = () => h('section', { style: { display: 'grid', gap: '8px', borderTop: '1px solid var(--line)', paddingTop: '14px' } },
        h('h4', { style: { margin: 0 } }, 'Receive data from another desk'),
        h('small.dim', 'Replaces ALL chartering data on this desk (users and accounts stay). You see a preview first; this desk is backed up before anything is written.'),
        result ? resultView() : preview ? previewView() : h('div', { style: { display: 'grid', gap: '8px' } },
            h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, url, codeIn,
                (() => {
                    const b = h('button.primary', { type: 'button' }, 'Fetch & preview');
                    b.onclick = () => run(b, async () => {
                        preview = await post('chartering/transfer/pull', { url: url.value.trim(), code: codeIn.value.trim() });
                        draw();
                    });
                    return b;
                })()),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, h('small.dim', `…or upload an export file (max ${st.upload_max}):`), fileIn,
                (() => {
                    const b = h('button', { type: 'button' }, 'Upload & preview');
                    b.onclick = () => run(b, async () => {
                        if (!fileIn.files[0]) return toast('Choose the export file first', 'error');
                        const form = new FormData();
                        form.append('file', fileIn.files[0]);
                        preview = await api('POST', 'chartering/transfer/upload', undefined, { form });
                        draw();
                    });
                    return b;
                })()),
            busy),
        st.last_import && !result ? h('small.dim', `Last import: ${st.last_import.at} from ${st.last_import.source} · ${num(st.last_import.rows)} records, all tables verified · backup ${st.last_import.backup ?? '—'}`) : null);

    const previewView = () => {
        const p = preview;
        const changed = p.tables.filter((t) => t.source || t.target);
        const applyBtn = h('button.danger', { type: 'button', disabled: p.blockers.length > 0 }, 'Import — replace this desk’s data');
        applyBtn.onclick = async () => {
            const ok = await confirmBox(h('div', h('p', `All chartering data on ${p.here} will be replaced by the data of ${p.source} (exported ${p.created_at}).`),
                h('p', 'A backup of this desk is taken first. Continue?')), { title: 'Replace chartering data', yes: 'Yes, import' });
            if (!ok) return;
            await run(applyBtn, async () => {
                result = await post('chartering/transfer/apply', { id: p.id });
                preview = null;
                st = await get('chartering/transfer');
                draw();
            });
        };
        return h('div', { style: { display: 'grid', gap: '8px' } },
            notice('info', `File checked: ${p.source} · exported ${p.created_at} · ${mb(p.size)} · every table’s checksum matches.`),
            ...p.blockers.map((b) => notice('err', b)), ...p.warnings.map((w) => notice('warn', w)),
            h('div', { style: { maxHeight: '340px', overflow: 'auto' } }, h('table.ch-mini.ch-transfer', { style: { width: '100%' } },
                h('thead', h('tr', h('th', 'Data'), h('th.r', 'Coming'), h('th.r', 'Here now'))),
                h('tbody', changed.map((t) => h('tr', h('td', { title: t.name }, label(t.name)), h('td.r', num(t.source)), h('td.r', t.target == null ? '—' : num(t.target)))),
                    h('tr', h('td', 'Settings (letterhead, logo, defaults)'), h('td.r', num(p.settings)), h('td.r', num(p.herenow.settings))),
                    h('tr', h('td', 'History entries'), h('td.r', num(p.gecmis)), h('td.r', num(p.herenow.gecmis))),
                    h('tr', h('td', 'Cell notes'), h('td.r', num(p.notes)), h('td.r', num(p.herenow.notes))),
                    h('tr', h('td', 'Files (SOF attachments, logo)'), h('td.r', `${num(p.files)} · ${mb(p.bytes)}`), h('td.r', ''))),
                h('tfoot', h('tr', h('th', 'Total records'), h('th.r', num(p.tables.reduce((a, t) => a + t.source, 0))), h('th.r', num(p.tables.reduce((a, t) => a + (t.target ?? 0), 0))))))),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, applyBtn,
                h('button', { type: 'button', on: { click: async () => { await del('chartering/transfer/incoming', { id: p.id }).catch(() => {}); preview = null; draw(); } } }, 'Cancel'), busy));
    };

    const resultView = () => {
        const r = result;
        return h('div', { style: { display: 'grid', gap: '8px' } },
            notice('ok', h('div', h('strong', 'Import complete — every table verified against the source.'),
                h('div', `${num(r.rows)} records from ${r.source} (exported ${r.exported_at}) · ${r.settings} settings · ${num(r.gecmis)} history entries · ${r.notes} notes · ${r.files} files`),
                h('div', `Backup of this desk before the import: ${r.backup ?? '—'}`))),
            h('div', { style: { maxHeight: '300px', overflow: 'auto' } }, h('table.ch-mini.ch-transfer', { style: { width: '100%' } },
                h('thead', h('tr', h('th', 'Data'), h('th.r', 'Source'), h('th.r', 'Imported'), h('th.c', ''))),
                h('tbody', r.tables.filter((t) => t.source).map((t) => h('tr', h('td', { title: t.name }, label(t.name)), h('td.r', num(t.source)), h('td.r', num(t.imported)), h('td.c', t.ok ? '✓' : '✗')))))),
            h('div', h('button.primary', { type: 'button', on: { click: () => location.reload() } }, 'Reload the desk')));
    };

    draw();
    return dlg;
}
