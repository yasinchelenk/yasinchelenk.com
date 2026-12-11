// Fleet · previous cargoes / ports (engine/voyhistory.js) and the per-user section layout (prefs.js applyLayout).
// Example voyages only.
import { test, eq } from './harness.js';
import { cargoHistory, portHistory, orderedLegs } from '../engine/voyhistory.js';
import { applyLayout } from '../engine/layout.js';

const log = [
    { voy_year: 2026, voy_no: null, charterers: 'Example Charterers', load_port: null, disch_port: null }, // charter line
    { voy_year: 2026, voy_no: '01-26', charterers: 'A', load_port: 'ALIAGA', load_arr: '2026-01-02 06:00', load_dep: '2026-01-04 18:00', cargo: 'Steel coils', qty: 12000.5,
        disch_port: 'CONSTANTA', disch_arr: '2026-01-08 10:00', disch_dep: '2026-01-10 12:00' },
    { voy_year: 2026, voy_no: '02-26', charterers: 'B', load_port: 'CONSTANTA', load_arr: '2026-01-10 14:00', load_dep: '2026-01-12 08:00', cargo: 'Wheat',  qty: 25000,
        disch_port: 'ALEXANDRIA', disch_arr: '2026-01-18 06:00', disch_dep: '2026-01-21 20:00' },
    { voy_year: 2026, voy_no: '03-26', charterers: 'C', load_port: 'Novorossiysk', load_arr: '2026-02-01', cargo: 'Barley', disch_port: 'İskenderun' },
];

test('Previous cargoes — newest first, charter lines left out', () => {
    const c = cargoHistory(log);
    eq(c.map((x) => x.cargo), ['Barley', 'Wheat', 'Steel coils'], 'order');
    eq([c[1].load_port, c[1].loaded, c[1].discharged, c[1].qty], ['CONSTANTA', '2026-01-12 08:00', '2026-01-21 20:00', 25000], 'times are the departures');
    eq(cargoHistory(log, { last: 2 }).map((x) => x.no), [1, 2], 'last 2, numbered');
    eq(cargoHistory(log, { since: '2026-01-11' }).map((x) => x.cargo), ['Barley', 'Wheat'], 'since a date');
});

test('Previous ports — back-to-back discharge / load at the same port is one call', () => {
    const p = portHistory(log);
    eq(p.map((x) => x.port), ['İskenderun', 'Novorossiysk', 'ALEXANDRIA', 'CONSTANTA', 'ALIAGA'], 'ports newest first');
    eq([p[3].activity, p[3].arrived, p[3].sailed, p[3].cargo], ['Discharging / Loading', '2026-01-08 10:00', '2026-01-12 08:00', 'Steel coils / Wheat'], 'Constanta merged');
    eq(portHistory(log, { last: 3 }).length, 3, 'last 3');
});

test('Undated rows keep their place in the log', () => {
    const rows = [{ load_port: 'X', load_arr: '2026-03-01' }, { load_port: 'Y' }, { load_port: 'Z', load_arr: '2026-02-01' }];
    eq(orderedLegs(rows).map((r) => r.load_port), ['Z', 'X', 'Y'], 'Y stays after X');
});

test('Section layout per user', () => {
    const d = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C' }];
    eq(applyLayout(d, null).map((x) => x.id), ['a', 'b', 'c'], 'no saved layout → default');
    const l = applyLayout(d, [{ id: 'c' }, { id: 'a', hidden: true }, { id: 'gone' }]);
    eq(l.map((x) => `${x.id}${x.hidden ? '-' : ''}`), ['c', 'a-', 'b'], 'saved order + hidden; new section after its default neighbour; unknown dropped');
    const d2 = [{ id: 'n', label: 'New' }, ...d];
    eq(applyLayout(d2, [{ id: 'b' }, { id: 'a' }, { id: 'c' }]).map((x) => x.id), ['n', 'b', 'a', 'c'], 'new first section goes on top');
});
