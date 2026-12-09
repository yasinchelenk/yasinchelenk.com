// Fleet · noon reports: the different layouts masters send (anonymised copies of real report forms)
import { test, eq, near } from './harness.js';
import { parseNoon, fuelsOf, noonSummary, toPerfReports, bfFromKnots, fmtPos } from '../engine/noon.js';

// Lettered charterers' form, (A) … (R), values without labels
const LETTERED = `DAILY NOON REPORT
(A) 08.12.2026 – 1500 UTC / 08.12.2026 / 1200 LT
(B) 51 43.6 S – 067 29.7 W / 033 T
(C) VLSFO: 5.45 MT // MGO: 0.2
(D) DAILY AVERAGE SPEED: 12.89 Knot / CURRENT SPEED: 12.2 Knot
(E) 96 rpm / 96 rpm
(F) 57 % / %8.5
(G) VLSFO: 184.75 MT // MGO: 159.50 MT
(H) 94.1 NM / 94.1 NM / 1180.9 NM
(I) 4 bf / 10kt / 050
(J) 160 / 1.0 mtr
(K) NIL
(L) ETA TO Recalada PS on 12 DEC 2026 1400LT HRS IAGW WP
(M) MASTER REMARKS:
(N) NIL
(P) fwd: 3,80 m aft: 6,10 m / BALLAST CONDITION / NA
Capt. Sample
Master of SAMPLE TRADER`;

// Two-letter form (aa, bb, cc …)
const TWO_LETTER = `Dear Sir,
Good day,
NOON REPORTS
Vessel: M/V SAMPLE TRADER  Voyage No: 03/26
aa  Date of observation 08.12.2026 – 1200 LT
bb  Position at Noon (1200) Report: 20 30.0 S / 035 40.0 W
cc  Average speed and RPM observed since last noon position + SLIP.   12.1 / 100 /10.56
dd  Hours/Minutes steamed from last noon report (1200-1200).   25 H
ee  Fuel Consumption since last last noon report - Total VLSFO/LSMGO  21.5 MTS / 0.1 MTS  (ME=  19 t /  4086 kW;
AE 2.5 t /.... kW; BOILER=0 t INCINERATOR = 0.1 t)
ff  BROB, LO, FW. VLSFO 422.68 MTS / LSMGO 169.4 MTS / FW 300 MTS / 25272 LTR
gg Wind / Sea as per Beaufort / Douglas scale. N 4/4
hh Remaining distance 822 NM
jj 11.12.2026  1000 LT  AGW WP
kk         Remark/ventilation cargo holds if applicable.  NIL
ll          Agents at next port /Sample Agency LTDA.
Brgds,`;

// A) … Q) with labels
const LABELLED = `Dear Sir,
A) DATE / TIME (ST / GMT):  08.12.2026 – 1200 LT / 1500 GMT
B) NOON POSTION. LAT/ LONG:  20 30.0 S – 035 40.0 W
C) NOON COURSE AND SPEED: 193 / 12.2
D) STEAMING TIME : from previous report /TTL (from COSP) 25 H / 548.83 H
E) STEAMING DISTANCE : from previous report /TTL (from COSP) 303 NM/ 6378 NM
F) AVERAGE M/E RPM / SLIP / CPP load %/: 100 RPM / 10.56/ % 86
G) AVERAGE SPEED (LAST 24/ TOTAL): 12.1 / 11.6
H) DAILY CONSUMPTION (VLSFO / ULSFO / LSMGO / FW):  / / /  VLSFO 21.5 MTS / LSMGO 0.1 MTS / FW 5 MTS
I) TOTAL CONSUMPTION (VLSFO / ULSFO / LSMGO / FW):  / / /   VLSFO 483.18 MTS / LSMGO 2.1 MTS / FW 115 MTS
J) R. O. B.       (VLSFO / ULSFO / LSMGO / FW):  / / /   VLSFO 422.68 MTS / LSMGO 169.4 MTS / FW 300 MTS
K) NEXT PORT: SANTOS / BRAZIL
L) DISTANCE TO GO: 822 NM
M) ETA NEXT PORT (DATE / TIME):  / /  11.12.2026   1000 LT  AGW WP
ETA TO INTERMEDIATE PORTS/ROADS/BUNKER PLACES (DATE/TIME):  /  N/A
N) WEATHER WIND / SEA (DIRECTION / FORCE / HEIGH):  / / /  N / 13  KNT/ 1.8 M
O) ANY STOPPAGES TO BE MENTIONED IN DAILY NOON REPORT GIVING FROM / TO: NIL
P) LOAD PORT DEPARTURE DRAFT          : F= 9.74 ;A=9.98
Q) ESTIMATED ARRIVAL DRAFT AT NEXT PORT: F=9.62 ; A=10.04`;

// "[value] UNIT: LABEL" weather-routing form
const BRACKETS = `[NOON]: REPORT TYPE (DEP // NOON // ARR)
[SAMPLE TRADER]: VESSEL NAME
[MURMANSK; RUSSIA]: DEPARTURE PORT
[NAME; COUNTRY]: VIA PORT
[SANTOS; BRAZIL]: DESTINATION PORT
[08-12-2026 15:00] UTC: DATE AND UTC TIME AT REPORT
[20 30.0; S]: POSITION LATITUDE AT REPORT
[035 40.0; W]: POSITION LONGITUDE AT REPORT
[9.62] M: DRAFT FORE AT REPORT
[10.04] M: DRAFT AFT AT REPORT
[12.1] KN: AVERAGE SPEED (OG) FROM LAST REPORT
[12.1] KN: AVERAGE SPEED (LOG) FROM LAST REPORT
[100] RPM: AVERAGE RPM FROM LAST REPORT
[303] NM: DISTANCE (OG) FROM LAST REPORT
[303] NM: DISTANCE (LOG) FROM LAST REPORT
[X.X] MT: HSFO ROB
[422.68] MT: VLSFO ROB
[X.X] MT: MGO ROB
[169.4] MT: LSMGO ROB
[X.X] MT: HSFO ME CONSUMPTION FROM LAST REPORT
[19.0] MT: VLSFO ME CONSUMPTION FROM LAST REPORT
[X.X] MT: LSMGO ME CONSUMPTION FROM LAST REPORT
[2.5] MT: VLSFO AE CONSUMPTION FROM LAST REPORT
[0.1] MT: LSMGO AE CONSUMPTION FROM LAST REPORT
[4] DSS: AVERAGE EXPERIENCED DOUGLAS SEA STATE FROM LAST REPORT
[1.8] M: AVERAGE EXPERIENCED SWELL WAVES FROM LAST REPORT
[4] BF: AVERAGE EXPERIENCED BEAUFORT STATE FROM LAST REPORT
[13] KN: AVERAGE EXPERIENCED WIND FROM LAST REPORT
[11-12-2026 13:00] UTC: ETA PILOT STATION
[24 00.6; S]: POSITION LATITUDE FOR PILOT STATION
[046 20.3; W]: POSITION LONGITUDE FOR PILOT STATION
REMARKS: [INSERT]`;

// Label line followed by a value line ("Noon Reports at Sea" form)
const PAIRS = `Noon Reports at Sea
Vessel Name / Call Sign / IMO Number
MV SAMPLE TRADER / V7XX000 / 9000001 / 01-2026
Report Date / Local time / UTC
08.12.2026 / 1200 LT / 1500 UTC
Position Latitude and Longitude / Course
51 43.6 S – 067 29.7 W / 033
Voyage Number
01/2026 / From: CALLAO  To: SAN LORENZO
Distance Sailed Since Last Report / Total Distance Sailed / Distance To Go / Steaming Time Since Last Report
94.10 NM / 94.10 NM / 1180.90 NM / 7.3 HRS
Daily Avrg. Speed / Total Avrg. Speed / ME Rpm / Slip / Engine Load
12.89 KTS / 12.89 KTS / 96 / 8.5 / 57
Wind Direction / Wind Force
NE / 4
Sea Direction / State / Swell (if any) / Current (if any)
NW / 3 / SE / 1.0m / -0.1
Rob VLSFO (% 0,5) / ULSFO (% 0,1) /LSMGO(MDO) / SYS. Oil / LS CYL Oil /CYL. Oil / DG Oil
Rob VLSFO (% 0,5) 184.75 MT/ LSMGO(MDO) 159.50 MT / 6050 / LS CYL Oil / 3895 / 3800
Daily Consumption VLSFO (% 0,5) / ULSFO (% 0,1) / LSMGO(MDO) / SYS. Oil / LS CYL Oil /CYL. Oil / DG Oil
M/E VLSFO – 4.75 MT
A/E  VLSFO – 0.7 MT /  LSMGO - 0.2 MT
CYL. Oil – 220 LTR
FW Rob / Daily Consumption / Daily Generate
77 MT / 6 MT / 3 MT
Cargo Name and Quantity / Ballast Condition:
BALLAST CONDITION
Eta to Next Port of Call / Straits or Canal
ETA TO Recalada PS on 12 DEC 2026 1400LT HRS IAGW WP
Remarks
NIL`;

const COSP = `MV SAMPLE TRADER - DEPARTURE REPORT (COSP)
(A) N/A
(B) N/A
(C) N/A
(D) 08.12.2026 AT 0442 LT (GMT-3)
(E) VLSFO: 190.20 MT – LSMGO: 159.70 MT – COSP
(F) N/A
(H) BALLAST CONDITION
(I) DF: 3.80 M – DA: 6.10 M
(K) ETA TO RECALADA / 12.12.2026 AT 1400 LT (GMT-3) / 1275 NM`;

const PORT_TABLE = `<table><tr><td><p>AA</p></td><td><p>Vessel’s name</p></td><td><p>MV. SAMPLE TRADER</p></td></tr>
<tr><td><p>BB</p></td><td><p>Port</p></td><td><p>BREMERHAVEN, GERMANY</p></td></tr>
<tr><td><p>KK</p></td><td><p>Drafts FWD / AFT</p></td><td><p>dF: 6.15 m / dA: 6.30 m</p></td></tr>
<tr><td><p><b>ROBs</b></p></td></tr>
<tr><td><p>MM</p></td><td><p>IFO / MGO / FW</p></td><td><ul><li>VLSFO: 128.446 mt</li><li>LSMGO: 24.984 mt</li><li>FW: 261 mt</li></ul></td></tr></table>`;

test('Noon · lettered form without labels', () => {
    const r = parseNoon(LETTERED, { subject: 'SAMPLE TRADER - DAILY NOON REPORT' });
    eq(r.kind, 'noon', 'kind');
    eq(r.at_utc, '2026-12-08 15:00', 'report time UTC');
    eq(r.at_lt, '2026-12-08 12:00', 'report time LT');
    eq(r.utc_offset, -3, 'offset −3');
    near(r.lat, -(51 + 43.6 / 60), 'lat', 1e-6);
    near(r.lon, -(67 + 29.7 / 60), 'lon', 1e-6);
    eq(r.course, 33, 'course');
    eq(r.speed, 12.89, 'speed');
    eq(r.fo_cons, 5.45, 'FO consumption (smaller fuel line)');
    eq(r.go_cons, 0.2, 'GO consumption');
    eq(r.fo_rob, 184.75, 'FO ROB (larger fuel line)');
    eq(r.go_rob, 159.5, 'GO ROB');
    eq(r.distance, 94.1, 'distance since last');
    eq(r.dist_to_go, 1180.9, 'distance to go');
    eq(r.bf, 4, 'Beaufort');
    eq(r.next_port, 'RECALADA', 'next port');
    eq(r.eta, '2026-12-12 14:00', 'ETA');
    eq(r.eta_zone, 'LT', 'ETA zone');
    eq(r.draft_fwd, 3.8, 'draft fwd');
    eq(r.draft_aft, 6.1, 'draft aft');
    eq(r.condition, 'ballast', 'condition');
    eq(r.guessed.includes('fo_rob'), true, 'unlabelled ROB flagged as guessed');
});

test('Noon · two-letter form', () => {
    const r = parseNoon(TWO_LETTER, { subject: 'MV SAMPLE TRADER / NOON REPORT' });
    eq(r.kind, 'noon', 'kind');
    eq(r.vessel, 'SAMPLE TRADER', 'vessel');
    eq(r.voy_ref, '03/26', 'voyage');
    eq(r.at_lt, '2026-12-08 12:00', 'LT');
    eq(r.at_utc, null, 'no UTC in this form');
    near(r.lat, -20.5, 'lat');
    near(r.lon, -(35 + 40 / 60), 'lon', 1e-6);
    eq(r.speed, 12.1, 'speed');
    eq(r.hours, 25, 'hours');
    eq(r.fo_cons, 21.5, 'FO cons');
    eq(r.go_cons, 0.1, 'GO cons');
    eq(r.fo_rob, 422.68, 'FO ROB');
    eq(r.go_rob, 169.4, 'GO ROB');
    eq(r.fw_rob, 300, 'FW ROB');
    eq(r.bf, 4, 'BF');
    eq(r.dss, 4, 'DSS');
    eq(r.dist_to_go, 822, 'to go');
});

test('Noon · labelled A)…Q) form', () => {
    const r = parseNoon(LABELLED, { subject: 'MV SAMPLE TRADER / NOON REPORT/ 08.12.2026' });
    eq(r.at_utc, '2026-12-08 15:00', 'UTC from LT + GMT');
    eq(r.course, 193, 'course');
    eq(r.speed, 12.1, 'average speed preferred to noon speed');
    eq(r.hours, 25, 'steaming time since last');
    eq(r.distance, 303, 'distance since last');
    eq(r.fo_cons, 21.5, 'daily FO (total since COSP ignored)');
    eq(r.go_cons, 0.1, 'daily GO');
    eq(r.fo_rob, 422.68, 'FO ROB');
    eq(r.go_rob, 169.4, 'GO ROB');
    eq(r.next_port, 'SANTOS', 'next port');
    eq(r.eta, '2026-12-11 10:00', 'ETA');
    eq(r.dist_to_go, 822, 'to go');
    eq(r.bf, 4, 'BF from 13 kn wind');
    eq(r.draft_fwd, 9.74, 'departure draft fwd');
});

test('Noon · [value] UNIT: LABEL form', () => {
    const r = parseNoon(BRACKETS, { subject: 'MV SAMPLE TRADER / NOON REPORT' });
    eq(r.kind, 'noon', 'kind from REPORT TYPE value');
    eq(r.vessel, 'SAMPLE TRADER', 'vessel');
    eq(r.at_utc, '2026-12-08 15:00', 'UTC');
    near(r.lat, -20.5, 'lat (pilot station position ignored)');
    near(r.lon, -(35 + 40 / 60), 'lon', 1e-6);
    eq(r.speed, 12.1, 'speed OG');
    eq(r.distance, 303, 'distance OG');
    eq(r.fo_rob, 422.68, 'FO ROB');
    eq(r.go_rob, 169.4, 'GO ROB');
    near(r.fo_cons, 21.5, 'FO = ME 19 + AE 2.5');
    near(r.go_cons, 0.1, 'GO = AE 0.1');
    eq(r.bf, 4, 'BF');
    eq(r.dss, 4, 'DSS');
    eq(r.next_port, 'SANTOS', 'destination');
    eq(r.eta, '2026-12-11 13:00', 'ETA pilot station');
    eq(r.eta_zone, 'UTC', 'ETA in UTC');
    eq(r.draft_fwd, 9.62, 'draft fore');
    eq(r.draft_aft, 10.04, 'draft aft');
    eq(r.remarks, null, '[INSERT] is not a remark');
});

test('Noon · label line + value line form', () => {
    const r = parseNoon(PAIRS, { subject: 'MV SAMPLE TRADER - NOON REPORT AT SEA 08122026' });
    eq(r.vessel, 'SAMPLE TRADER', 'vessel');
    eq(r.imo, '9000001', 'IMO');
    eq(r.at_utc, '2026-12-08 15:00', 'UTC');
    eq(r.distance, 94.1, 'distance');
    eq(r.dist_to_go, 1180.9, 'to go');
    eq(r.hours, 7.3, 'hours');
    eq(r.speed, 12.89, 'speed');
    eq(r.bf, 4, 'wind force');
    eq(r.fo_rob, 184.75, 'FO ROB (percent in brackets ignored)');
    eq(r.go_rob, 159.5, 'GO ROB');
    near(r.fo_cons, 5.45, 'FO = M/E 4.75 + A/E 0.7');
    near(r.go_cons, 0.2, 'GO = A/E 0.2');
    eq(r.next_port, 'RECALADA', 'next port');
    eq(r.condition, 'ballast', 'condition');
});

test('COSP · ROB and GMT offset', () => {
    const r = parseNoon(COSP, { subject: 'MV SAMPLE TRADER - DEPARTURE REPORT (COSP) - MAGELLAN ST.' });
    eq(r.kind, 'cosp', 'kind');
    eq(r.at_lt, '2026-12-08 04:42', 'LT');
    eq(r.at_utc, '2026-12-08 07:42', 'UTC = LT + 3');
    eq(r.fo_rob, 190.2, 'FO ROB');
    eq(r.go_rob, 159.7, 'GO ROB');
    eq(r.fo_cons, null, 'no consumption');
    eq(r.eta, '2026-12-12 14:00', 'ETA');
    eq(r.dist_to_go, 1275, 'distance to go from the ETA line');
    eq(r.draft_aft, 6.1, 'draft aft');
});

test('Port daily report · table pasted as HTML', () => {
    const r = parseNoon(PORT_TABLE, { subject: 'MV. SAMPLE TRADER - DAILY REPORT' });
    eq(r.kind, 'port', 'kind');
    eq(r.vessel, 'SAMPLE TRADER', 'vessel');
    eq(r.fo_rob, 128.446, 'FO ROB under the ROBs heading');
    eq(r.go_rob, 24.984, 'GO ROB');
    eq(r.fw_rob, 261, 'FW ROB');
    eq(r.draft_fwd, 6.15, 'draft fwd');
});

test('Fuel line helpers', () => {
    eq(fuelsOf('VLSFO/LSMGO 21.5 MTS / 0.1 MTS'), { fo: 21.5, go: 0.1 }, 'grade list zipped');
    eq(fuelsOf('IFO 380: 1.234,5 mt, MGO 45'), { fo: 1234.5, go: 45 }, 'European thousands');
    eq(bfFromKnots(13), 4, '13 kn = BF 4');
    eq(bfFromKnots(30), 7, '30 kn = BF 7');
    eq(fmtPos(-20.5, -35.6667), "20°30.0'S 035°40.0'W", 'position text');
});

test('Summary and TC Desk reports', () => {
    const rep = [
        { kind: 'noon', at_utc: '2026-12-07 15:00', hours: 24, distance: 288, fo_cons: 22, go_cons: 0.1, fo_rob: 444 },
        { kind: 'noon', at_utc: '2026-12-08 15:00', hours: 25, distance: 303, fo_cons: 21.5, go_cons: 0.1, fo_rob: 422.5, lat: -20.5, lon: -35.6 },
        { kind: 'cosp', at_utc: '2026-12-05 07:00', fo_rob: 480 },
    ];
    const s = noonSummary(rep, { perf_kn: 12.5, perf_fo: 21 }, { now: Date.parse('2026-12-09T09:00:00Z') });
    eq(s.seaReports, 2, 'two sea reports in 3 days');
    near(s.speed, 591 / 49, 'speed = distance / hours');
    near(s.foDay, 43.5 * 24 / 49, 'FO per day');
    near(s.vsKn, 591 / 49 - 12.5, 'vs CP speed');
    eq(s.lastRob.fo_rob, 422.5, 'last ROB');
    near(s.endurance, 422.5 / (43.5 * 24 / 49), 'endurance days');
    const p = toPerfReports(rep);
    eq(p.length, 2, 'only sea reports go to the claim');
    eq(p[0].ifo, 22, 'IFO');
});
