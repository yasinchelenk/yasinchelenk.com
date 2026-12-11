// Fleet · previous cargoes and previous ports of a vessel, from its voyage log (ch_fleet_voyages) — the lists
// charterers ask for ("last 3 cargoes", "last 10 ports of call"). Pure functions; the dialog is chartering/voyhistory.js.
// Voyage times are UTC text: "YYYY-MM-DD HH:MM" or "YYYY-MM-DD".

const norm = (s) => String(s ?? '').trim().replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ');
const first = (...xs) => xs.find((x) => x) ?? null;
const ms = (t) => (t ? Date.parse(String(t).replace(' ', 'T') + (String(t).length > 10 ? ':00Z' : 'T00:00:00Z')) : NaN);

/** Voyage legs (rows with a port) in sailing order, oldest first. Undated rows keep their place in the log. */
export function orderedLegs(voyages) {
    let carry = '';
    return (voyages ?? [])
        .map((v, i) => ({ v, i }))
        .filter(({ v }) => v.load_port || v.disch_port)
        .map((x) => {
            const t = first(x.v.load_arr, x.v.load_dep, x.v.disch_arr, x.v.disch_dep);
            carry = t ?? (carry || (x.v.voy_year ? `${x.v.voy_year}-01-01` : ''));
            return { ...x, key: carry };
        })
        .sort((a, b) => a.key.localeCompare(b.key) || a.i - b.i)
        .map(({ v }) => v);
}

/** Keeps the newest n rows (n = 0 / null → all) and, when given, those on / after `since` (YYYY-MM-DD). */
function limit(rowsNewestFirst, { last = 0, since = null } = {}) {
    let out = rowsNewestFirst;
    if (since) out = out.filter((r) => r.date && r.date.slice(0, 10) >= since);
    return last > 0 ? out.slice(0, last) : out;
}

/**
 * Previous cargoes, newest first: [{ no, cargo, qty, load_port, loaded, disch_port, discharged, charterers, voy_no, date }]
 * loaded / discharged: the departure time from that port (else its arrival).
 */
export function cargoHistory(voyages, opts = {}) {
    const rows = orderedLegs(voyages).filter((v) => v.cargo || v.load_port).map((v) => ({
        cargo: v.cargo ?? null, qty: v.qty === null || v.qty === undefined || v.qty === '' ? null : Number(v.qty),
        load_port: v.load_port ?? null, loaded: first(v.load_dep, v.load_arr),
        disch_port: v.disch_port ?? null, discharged: first(v.disch_dep, v.disch_arr),
        charterers: v.charterers ?? null, voy_no: v.voy_no ?? null,
        date: first(v.load_dep, v.load_arr, v.disch_arr, v.disch_dep),
    })).reverse();
    return limit(rows, opts).map((r, i) => ({ no: i + 1, ...r }));
}

/**
 * Previous ports of call, newest first: [{ no, port, arrived, sailed, activity, cargo, date }]
 * A vessel that discharges and then loads at the same port (back-to-back) is one call: "Discharging / Loading".
 */
export function portHistory(voyages, opts = {}) {
    const calls = [];
    for (const v of orderedLegs(voyages)) {
        if (v.load_port) calls.push({ port: v.load_port, arrived: v.load_arr ?? null, sailed: v.load_dep ?? null, activity: 'Loading', cargo: v.cargo ?? null });
        if (v.disch_port) calls.push({ port: v.disch_port, arrived: v.disch_arr ?? null, sailed: v.disch_dep ?? null, activity: 'Discharging', cargo: v.cargo ?? null });
    }
    const merged = [];
    for (const c of calls) {
        const prev = merged.at(-1);
        // Same port straight after: one stay when the times touch (within a day) or are not known
        const touching = prev && norm(prev.port) === norm(c.port)
            && (!prev.sailed || !c.arrived || ms(c.arrived) - ms(prev.sailed) <= 86400000);
        if (touching) {
            prev.sailed = c.sailed ?? prev.sailed;
            if (!prev.activity.split(' / ').includes(c.activity)) prev.activity += ' / ' + c.activity;
            if (c.cargo && !String(prev.cargo ?? '').split(' / ').includes(c.cargo)) prev.cargo = prev.cargo ? `${prev.cargo} / ${c.cargo}` : c.cargo;
            continue;
        }
        merged.push({ ...c });
    }
    const rows = merged.map((c) => ({ ...c, date: first(c.arrived, c.sailed) })).reverse();
    return limit(rows, opts).map((r, i) => ({ no: i + 1, ...r }));
}
