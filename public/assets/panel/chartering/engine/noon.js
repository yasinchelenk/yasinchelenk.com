// Noon / departure (COSP) / arrival (EOSP) / port daily reports as masters send them by e-mail.
// Every vessel uses its own layout (lettered templates, "[value] UNIT: LABEL" forms, label line + value line,
// tables pasted from Outlook), so the reader works from labels and units rather than from one fixed template:
// position, report time (UTC / LT / GMT offset), speed, distance, steaming hours, distance to go, daily consumption
// and ROB per fuel group, Beaufort / Douglas, next port + ETA, drafts, condition and remarks.
// Fields that had to be inferred are listed in `guessed` so the screen can colour them for checking.
// Pure functions: no DOM, no I/O.
import { n, has } from './units.js';

export const KINDS = { noon: 'Noon', cosp: 'COSP / departure', eosp: 'EOSP / arrival', dep: 'Departure', arr: 'Arrival', port: 'In port (daily)', other: 'Other' };
/** Reports made at sea (the ones speed & consumption are judged on). */
export const SEA_KINDS = ['noon'];

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const FO = /^(?:VLSFO|HSFO|ULSFO|LSFO|IFO\d*|HFO|FO|RMG\d*|RME\d*|VLS|LS[\s-]?FO)$/;
const GO = /^(?:LSMGO|MGO|MDO|LSMDO|DMA|LSGO|GO|DO|ULSMGO)$/;
const FW = /^(?:FW|F\.W\.?|FRESH)$/;

const pad = (x) => String(x).padStart(2, '0');
const num = (s) => {
    if (s === null || s === undefined) return null;
    const t = String(s).trim().replace(/\s/g, '');
    if (!/^-?[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
    // "1.234,5" / "1,234.5" / "3,80" / "12.5"
    let v = t;
    if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(v)) v = v.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, '');
    else v = v.replace(',', '.');
    const x = Number(v);
    return Number.isFinite(x) ? x : null;
};

/** Beaufort force from a wind speed in knots. */
export function bfFromKnots(kt) {
    const lim = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
    const k = n(kt);
    let bf = 0;
    while (bf < 12 && k >= lim[bf]) bf++;
    return bf;
}

/** Text as pasted (plain or the text of an HTML mail) → clean lines. */
export function noonLines(text) {
    let s = String(text ?? '');
    if (/<\s*(p|div|td|li|br|tr|table)\b/i.test(s)) {
        s = s.replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h\d|\/td|\/th)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;/g, '"');
    }
    return s.replace(/\r/g, '').replace(/[   ]/g, ' ').replace(/[–—−]/g, '-').replace(/[·•▪●◦]/g, ' ')
        .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

/**
 * Normalises the different layouts into "LABEL: value" lines where possible:
 *  - "[422.68] MT: VLSFO ROB"          → "VLSFO ROB: 422.68 MT"   (X.X / NAME / INSERT placeholders are dropped)
 *  - "Label A / Label B / Label C" followed by "1 / 2 / 3" → "Label A: 1", "Label B: 2", "Label C: 3"
 */
function restructure(lines) {
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        const br = l.match(/^\[([^\]]*)\]\s*([A-Za-z%°]*)\s*:\s*(.+)$/);
        if (br) {
            const v = br[1].trim();
            if (!v || /^(x[.,]?x|name|insert|n\/?a)\b/i.test(v) || /^name;\s*country$/i.test(v)) continue;
            out.push(`${br[3].trim()}: ${v}${br[2] ? ' ' + br[2] : ''}`);
            continue;
        }
        const next = lines[i + 1];
        if (next && !/\d/.test(l.replace(/\([^)]*\)/g, '')) && l.includes('/') && /\d/.test(next) && !/:/.test(l)) {
            const labels = l.split('/').map((x) => x.trim()).filter(Boolean);
            const values = next.split('/').map((x) => x.trim());
            // one extra value at the end (e.g. a voyage no. after the IMO number) is dropped
            if (labels.length >= 2 && (values.length === labels.length || values.length === labels.length + 1)) {
                labels.forEach((lab, k) => out.push(`${lab}: ${values[k]}`));
                out.push(next);
                i++;
                continue;
            }
        }
        out.push(l);
    }
    return out;
}

const stripParens = (s) => s.replace(/\([^)]*(\)|$)/g, ' ');
/** Value part of a "label: value" line (after the first colon that is followed by a value). */
const valueOf = (l) => { const i = l.indexOf(':'); return i >= 0 ? l.slice(i + 1).trim() : l; };
const labelOf = (l) => { const i = l.indexOf(':'); return i >= 0 ? l.slice(0, i) : ''; };

/** Fuel quantities on a line → { fo, go, fw, parts: { 'ME': {...} } } ; grade lists like "VLSFO/LSMGO 21.5 / 0.1" are zipped. */
export function fuelsOf(line) {
    const s = stripParens(line).replace(/(\d)\s*(MTS?|T|TONS?|MT\.)\b/gi, '$1 ').replace(/[=]/g, ' ');
    const tokens = [];
    const re = /([A-Z][A-Z0-9.]*)|(-?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?)(\s*(?:LTRS?|LITRES?|L\b|KW|RPM|%|NM|KN|KTS?|M\b|CBM|M3))?/gi;
    let m;
    while ((m = re.exec(s))) {
        if (m[1]) {
            const w = m[1].toUpperCase().replace(/\.$/, '');
            if (FO.test(w)) tokens.push({ t: 'fo', spec: true });
            else if (GO.test(w)) tokens.push({ t: 'go' });
            else if (FW.test(w)) tokens.push({ t: 'fw' });
            else if (/^(LO|LUB|CYL|SYS|OIL|DG|ME|AE)$/.test(w)) tokens.push({ t: 'other' });
        } else if (!m[3]) {
            const v = num(m[2]);
            const prev = tokens.at(-1);
            // "IFO 380 …", "RMG 380": the grade's viscosity, not a quantity
            if (prev?.spec && [180, 380, 500, 700].includes(v) && /^\s*[:\-–]?\s*\d/.test(s.slice(re.lastIndex))) { prev.spec = false; continue; }
            if (prev) prev.spec = false;
            tokens.push({ t: 'num', v });
        }
    }
    const grades = tokens.filter((t) => t.t !== 'num');
    const out = {};
    const firstNum = tokens.findIndex((t) => t.t === 'num');
    const firstGrade = tokens.findIndex((t) => t.t !== 'num');
    if (firstGrade < 0 || firstNum < 0) return out;
    if (firstGrade < firstNum && tokens.slice(firstNum).every((t) => t.t === 'num') && grades.length > 1) {
        // "VLSFO/LSMGO 21.5 / 0.1"
        const nums = tokens.slice(firstNum);
        grades.forEach((g, i) => { if (['fo', 'go', 'fw'].includes(g.t) && nums[i] && out[g.t] === undefined) out[g.t] = nums[i].v; });
        return out;
    }
    tokens.forEach((t, i) => {
        if (!['fo', 'go', 'fw'].includes(t.t)) return;
        const nx = tokens.slice(i + 1).find((x, k, arr) => x.t === 'num' && !arr.slice(0, k).some((y) => y.t !== 'num'));
        if (nx && out[t.t] === undefined) out[t.t] = nx.v;
    });
    return out;
}

/** A date written in a report → 'YYYY-MM-DD' (dd.mm.yyyy, dd-mm-yy, dd/mm/yyyy, 12 DEC 2026, DEC 12 2026). */
function dateIn(s, year) {
    let m = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
    if (m) {
        const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
        if (Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31) return { date: `${y}-${pad(m[2])}-${pad(m[1])}`, end: m.index + m[0].length, start: m.index };
    }
    m = s.match(/\b(\d{1,2})(?:ST|ND|RD|TH)?[\s-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s-,]*(\d{2,4})?\b/i);
    if (m) {
        const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : year;
        if (y) return { date: `${y}-${pad(MONTHS[m[2].toUpperCase()])}-${pad(m[1])}`, end: m.index + m[0].length, start: m.index };
    }
    m = s.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*\s+(\d{1,2})(?:ST|ND|RD|TH)?,?\s*(\d{4})?\b/i);
    if (m) {
        const y = m[3] ? Number(m[3]) : year;
        if (y) return { date: `${y}-${pad(MONTHS[m[1].toUpperCase()])}-${pad(m[2])}`, end: m.index + m[0].length, start: m.index };
    }
    return null;
}

/** Times on a line with their zone: [{ hhmm: 'HH:MM', zone: 'UTC'|'LT'|null, at: index }] */
function timesIn(s) {
    const out = [];
    const re = /(?<![\d.,/:-])(\d{2}):?(\d{2})\s*(?:HRS?\.?|H\b)?\s*(UTC|GMT|Z\b|LT|LOCAL|SMT|ST\b)?/gi;
    let m;
    while ((m = re.exec(s))) {
        const hh = Number(m[1]);
        const mm = Number(m[2]);
        if (hh > 24 || mm > 59) continue;
        // a 4-digit year is not a time
        if (!m[3] && /^(19|20)\d\d$/.test(m[1] + m[2]) && !/\d{1,2}[./-]\d{1,2}[./-]$/.test(s.slice(0, m.index).trim())) continue;
        const z = m[3] ? m[3].toUpperCase() : null;
        out.push({ hhmm: `${pad(hh === 24 ? 0 : hh)}:${pad(mm)}`, zone: !z ? null : ['UTC', 'GMT', 'Z'].includes(z) ? 'UTC' : 'LT', at: m.index });
    }
    return out;
}

/** "(GMT-3)", "GMT +03:00", "UTC+3", "LT=UTC-3" → hours to add to UTC to get LT */
function offsetIn(s) {
    const m = s.match(/(?:GMT|UTC)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i);
    if (!m) return null;
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) + (m[3] ? Number(m[3]) / 60 : 0));
}

const addHours = (date, hhmm, hours) => {
    const t = Date.parse(`${date}T${hhmm}:00Z`) + hours * 3600000;
    return new Date(t).toISOString().slice(0, 16).replace('T', ' ');
};

/** Position "20 30.0 S – 035 40.0 W", "51°43.6'S 067°29.7'E", "[20 30.0; S]" → decimal degrees. */
function coord(s, hemis) {
    const re = new RegExp(`(\\d{1,3})(?:°|\\s|-)+\\s*(\\d{1,2}(?:[.,]\\d+)?)\\s*['’′]?\\s*[;,]?\\s*([${hemis}])\\b`, 'i');
    const m = s.match(re);
    if (!m) return null;
    const deg = Number(m[1]);
    const min = num(m[2]);
    if (min === null || min >= 60 || deg > (hemis === 'NS' ? 90 : 180)) return null;
    const v = deg + min / 60;
    return { v: /[SW]/i.test(m[3]) ? -v : v, end: m.index + m[0].length };
}

/** First number in a string (optionally only numbers followed by a unit) */
const firstNum = (s, unit) => {
    const m = unit ? s.match(new RegExp(`(-?\\d+(?:[.,]\\d+)?)\\s*(?:${unit})\\b`, 'i')) : s.match(/(-?\d+(?:[.,]\d+)?)/);
    return m ? num(m[1]) : null;
};

/** Hours "25 H", "24:00", "23h 30m", "7.3 HRS" → decimal hours */
function hoursIn(s) {
    let m = s.match(/(\d{1,3})\s*(?:H|HRS?|HOURS?)\s*(\d{1,2})\s*(?:M|MIN|MINS|MINUTES)\b/i);
    if (m) return Number(m[1]) + Number(m[2]) / 60;
    m = s.match(/\b(\d{1,3}):(\d{2})\b/);
    if (m && Number(m[2]) < 60 && !/\d{2}:\d{2}\s*(LT|UTC|GMT)/i.test(s)) return Number(m[1]) + Number(m[2]) / 60;
    return firstNum(s);
}

/** Port name from "ETA TO Recalada PS on 12 DEC…", "NEXT PORT: SANTOS / BRAZIL", "SANTOS; BRAZIL" */
function portName(s) {
    const t = s.replace(/\b(ETA|TO|FOR|AT|ON|NEXT PORT|DESTINATION PORT|PORT OF|P\.?S\.?|PILOT STATION|PBG|ROADS?|ANCHORAGE)\b/gi, ' ')
        .split(/[;/(,]|\b\d/)[0].replace(/\s+/g, ' ').trim();
    return t && t.length >= 3 && !/^(N\/?A|NIL|TBA|TBC)$/i.test(t) ? t.toUpperCase() : null;
}

/** Date + time + zone on an ETA / report line → { at: 'YYYY-MM-DD HH:MM', zone } */
function dateTimeIn(s, year) {
    const d = dateIn(s, year);
    if (!d) return null;
    const ts = timesIn(s.slice(d.end));
    const t = ts[0] ?? timesIn(s.slice(0, d.start)).at(-1);
    const off = offsetIn(s);
    return { at: `${d.date} ${t?.hhmm ?? '00:00'}`, zone: t?.zone ?? (off !== null ? 'LT' : null), offset: off, timeKnown: !!t };
}

/**
 * Reads one report. Returns the fields found (null = not in the report) plus `kind`, `guessed` (inferred fields),
 * `vessel` / `imo` (to match the Fleet record) and `warnings`.
 */
export function parseNoon(text, { subject = '', year = new Date().getFullYear() } = {}) {
    const raw = noonLines(text);
    const lines = restructure(raw);
    const all = lines.join('\n');
    const U = all.toUpperCase();
    const r = {
        kind: null, at_utc: null, at_lt: null, utc_offset: null, lat: null, lon: null, course: null, speed: null, distance: null, hours: null, dist_to_go: null,
        fo_cons: null, go_cons: null, fo_rob: null, go_rob: null, fw_rob: null, bf: null, dss: null, wind: null, next_port: null, eta: null, eta_zone: null,
        draft_fwd: null, draft_aft: null, condition: null, remarks: null, voy_ref: null, vessel: null, imo: null, guessed: [], warnings: [],
    };
    const guess = (k) => { if (!r.guessed.includes(k)) r.guessed.push(k); };
    const L = lines.map((l) => ({ l, u: l.toUpperCase(), lab: labelOf(l).toUpperCase(), val: valueOf(l) }));

    // ---------------------------------------------------------------- kind
    const head = `${subject}\n${raw.slice(0, 3).join('\n')}`.toUpperCase();
    const typeLine = L.find((x) => /REPORT TYPE/.test(x.lab));
    const tv = (typeLine?.val ?? '').toUpperCase();
    const kindOf = (s) => (/\bCOSP\b|COMMENCE(MENT)? OF SEA ?PASSAGE/.test(s) ? 'cosp' : /\bEOSP\b|END OF SEA ?PASSAGE/.test(s) ? 'eosp'
        : /\bNOON\b/.test(s) ? 'noon' : /\bDEP(ARTURE)?\b/.test(s) ? 'dep' : /\bARR(IVAL)?\b/.test(s) ? 'arr' : null);
    r.kind = (tv && kindOf(tv)) || kindOf(head)
        || (/DAILY REPORT|PORT REPORT|CARGO OPERATION|BERTH(ED)? REPORT|ANCHORAGE REPORT/.test(head + U.slice(0, 600)) ? 'port' : null);
    if (!r.kind) { r.kind = 'noon'; guess('kind'); }

    // ---------------------------------------------------------------- vessel / voyage
    const bare = L.findIndex((x) => /^VESSEL[’'`]?S?\s*NAME\s*:?$/i.test(x.l));
    const vl = L.find((x) => /VESSEL[’'`]?S?\s*NAME|^VESSEL\b|^M\/?V\b/.test(x.lab) && x.val && !/\//.test(x.lab)) ?? L.find((x) => /^(VESSEL|M\/V|MV)\b/i.test(x.l) && !/NAME/i.test(x.l));
    const vv = bare >= 0 && L[bare + 1] ? L[bare + 1].l
        : vl ? (vl.lab ? vl.val : vl.l.replace(/^VESSEL\s*:?\s*/i, '')) : (subject.match(/(?:M\/?V\.?\s*)?([A-Z][A-Z0-9 .-]{2,40}?)\s*[-/]\s*(?:DAILY|NOON|COSP|EOSP|DEP|ARR)/i)?.[1] ?? '');
    const vm = vv.replace(/^(M\/?V\.?|MV\.?)\s*/i, '').split(/\s{2,}|\/|VOYAGE|VOY\b|IMO/i)[0].trim();
    if (vm) r.vessel = vm.toUpperCase();
    r.imo = (all.match(/IMO(?:\s*(?:NO|NUMBER|N[O°]\.?))?\s*[:.]?\s*(\d{7})\b/i) ?? L.find((x) => /IMO/.test(x.lab) && /\b\d{7}\b/.test(x.val))?.val.match(/\b(\d{7})\b/))?.[1] ?? null;
    const voy = all.match(/VOY(?:AGE)?\.?\s*(?:NO|NUMBER)?\.?\s*:?\s*([0-9]{1,3}\s*[/-]\s*[0-9]{2,4}|[0-9]{3,})/i);
    if (voy) r.voy_ref = voy[1].replace(/\s/g, '');

    // ---------------------------------------------------------------- report time
    const notTime = /ETA|ETB|ETD|ARRIVAL|PILOT|NEXT|COMMENCED|COMPLETED|ESTIMATED/;
    const dated = L.filter((x) => !notTime.test(x.u) && dateIn(x.l, year));
    const timeLine = dated.find((x) => timesIn(x.l).some((t) => t.zone)) ?? dated.find((x) => timesIn(x.l).length)
        ?? dated.find((x) => /DATE|TIME|UTC|GMT|REPORT|OBSERVATION/.test(x.lab || x.u));
    if (timeLine) {
        const d = dateIn(timeLine.l, year);
        const ts = timesIn(timeLine.l);
        const off = offsetIn(timeLine.l);
        const utc = ts.find((t) => t.zone === 'UTC');
        const lt = ts.find((t) => t.zone === 'LT') ?? (!utc && ts[0] && off !== null ? ts[0] : null);
        const plain = !utc && !lt ? ts[0] : null;
        if (lt) r.at_lt = `${d.date} ${lt.hhmm}`;
        if (utc && lt) {
            let diff = (Number(lt.hhmm.slice(0, 2)) * 60 + Number(lt.hhmm.slice(3))) - (Number(utc.hhmm.slice(0, 2)) * 60 + Number(utc.hhmm.slice(3)));
            if (diff > 14 * 60) diff -= 1440;
            if (diff < -12 * 60) diff += 1440;
            r.utc_offset = diff / 60;
            r.at_utc = addHours(d.date, lt.hhmm, -r.utc_offset);
        } else if (utc) {
            // a second date on the line belongs to the UTC time when the line reads "08.12.2026 / 1200 LT / 1500 UTC" — same day here
            r.at_utc = `${d.date} ${utc.hhmm}`;
        } else if (lt && off !== null) {
            r.utc_offset = off;
            r.at_utc = addHours(d.date, lt.hhmm, -off);
        } else if (plain) {
            r.at_utc = `${d.date} ${plain.hhmm}`;
            guess('at_utc');
            r.warnings.push('Report time has no zone (UTC / LT) — taken as UTC; check.');
        } else if (!ts.length) {
            r.at_utc = `${d.date} 12:00`;
            guess('at_utc');
        }
    }
    if (!r.at_utc && !r.at_lt) r.warnings.push('Report time not found.');
    if (!r.at_utc && r.at_lt) r.warnings.push('Only local time (LT) given — enter the UTC offset to place it on the timeline.');

    // ---------------------------------------------------------------- position, course
    let lat = null;
    let lon = null;
    for (let i = 0; i < L.length && (lat === null || lon === null); i++) {
        const x = L[i];
        if (/PILOT|STATION|DESTINATION|ANCHORAGE POSITION FOR/.test(x.u)) continue;
        if (lat === null) {
            const a = coord(x.l, 'NS');
            if (a) {
                lat = a.v;
                const b = coord(x.l.slice(a.end), 'EW');
                if (b) {
                    lon = b.v;
                    const c = x.l.slice(a.end).slice(b.end).match(/^\s*[/,-]\s*(\d{1,3})\s*(?:°|T\b|DEG)?/i);
                    if (c && Number(c[1]) <= 360) r.course = Number(c[1]);
                }
                continue;
            }
        }
        if (lat !== null && lon === null) {
            const b = coord(x.l, 'EW');
            if (b) lon = b.v;
        }
    }
    r.lat = lat === null ? null : Math.round(lat * 1e6) / 1e6;
    r.lon = lon === null ? null : Math.round(lon * 1e6) / 1e6;
    const cl = L.find((x) => /COURSE/.test(x.lab));
    if (r.course === null && cl) {
        const c = firstNum(stripParens(cl.val));
        if (c !== null && c <= 360) r.course = c;
    }

    // ---------------------------------------------------------------- speed, distance, hours, distance to go
    const byLabel = (re, not) => L.find((x) => re.test(x.lab) && !(not && not.test(x.lab)) && /\d/.test(x.val));
    const sp = byLabel(/AVERAGE SPEED \(?OG|SPEED \(?OG/) ?? byLabel(/AV(ERA)?G(E)?\.?\s*SPEED|AVRG\.?\s*SPEED|DAILY AVERAGE SPEED|AVERAGE SPEED/, /\(LOG\)|TOTAL AV/)
        ?? L.find((x) => /AVERAGE SPEED/.test(x.u) && /\d/.test(x.u.split('AVERAGE SPEED')[1]));
    if (sp) {
        const s = sp.lab ? stripParens(sp.val) : sp.u.split('AVERAGE SPEED')[1].replace(/^[^\d]*/, '');
        const v = firstNum(s.replace(/^.*?(?:POSITION|SLIP)\.?\s*/i, ''));
        if (v !== null && v < 30) r.speed = v;
    }
    if (r.speed === null) {
        const cs = byLabel(/COURSE AND SPEED|SPEED/);
        if (cs) {
            const parts = stripParens(cs.val).split('/').map(num).filter((x) => x !== null);
            const v = /COURSE/.test(cs.lab) ? parts[1] : parts[0];
            if (v !== undefined && v < 30) { r.speed = v; guess('speed'); }
        }
    }
    const dl = byLabel(/DIST(ANCE)?.*(SINCE|FROM)\s+(THE\s+)?(LAST|PREVIOUS|PREV)|STEAMING DISTANCE|DISTANCE \(?OG|DIST(ANCE)? SAILED SINCE|DISTANCE RUN|DAY'?S RUN|DISTANCE MADE GOOD/, /TOTAL DIST|\(LOG\)|TO GO/);
    if (dl) r.distance = firstNum(stripParens(dl.val));
    const tg = byLabel(/DIST(ANCE)?\s*TO\s*(GO|NEXT)|REMAINING DIST|\bDTG\b/) ?? L.find((x) => /REMAINING DISTANCE|DISTANCE TO GO/.test(x.u));
    if (tg) r.dist_to_go = firstNum(stripParens(tg.lab ? tg.val : tg.u.replace(/.*(REMAINING DISTANCE|DISTANCE TO GO)/, '')));
    // Unlabelled "94.1 NM / 94.1 NM / 1180.9 NM" (since last / total / to go)
    if (r.distance === null) {
        const nmLine = L.find((x) => (x.u.match(/\d\s*NM\b/g) ?? []).length >= 2 && !/TOTAL|ETA/.test(x.lab));
        if (nmLine) {
            const v = [...nmLine.u.matchAll(/(\d+(?:[.,]\d+)?)\s*NM\b/g)].map((m) => num(m[1]));
            r.distance = v[0];
            if (r.dist_to_go === null && v.length >= 3) r.dist_to_go = v[2];
            guess('distance');
        }
    }
    const hl = byLabel(/STEAMING TIME|STEAMING HOURS|HOURS?\s*\/?\s*(MINUTES?)?\s*STEAMED|TIME SINCE (LAST|PREV)|STEAMED|HOURS SINCE|SAILING TIME|ELAPSED/, /TOTAL STEAM/)
        ?? L.find((x) => /STEAMED|STEAMING TIME/.test(x.u) && /\d\s*(H|HRS|HOURS)\b/.test(x.u));
    if (hl) {
        const v = hoursIn(stripParens(hl.lab ? hl.val : hl.u.replace(/.*(STEAMED|STEAMING TIME)[^)]*\)?/, '')));
        if (v !== null && v > 0 && v <= 48) r.hours = v;
    }
    if (r.hours === null && has(r.distance) && n(r.speed) > 0) { r.hours = Math.round(r.distance / r.speed * 10) / 10; guess('hours'); }

    // ---------------------------------------------------------------- fuel: daily consumption and ROB
    const ctxRe = { rob: /\bROBS?\b|R\.\s?O\.\s?B|REMAIN|\bBROB\b|ON BOARD|BUNKERS? ON/, cons: /CONS(UMPTION|UMED|\b|\.)|BURN|DAILY USE/ };
    const cons = [];
    const robs = [];
    const loose = [];
    let ctx = null;
    let ctxLeft = 0;
    for (const x of L) {
        const f = fuelsOf(x.l);
        const tag0 = ctxRe.rob.test(x.u) ? 'rob' : null;
        const hasFuel = f.fo !== undefined || f.go !== undefined || (f.fw !== undefined && (tag0 === 'rob' || (ctxLeft > 0 && ctx === 'rob')));
        const tag = ctxRe.rob.test(x.u) ? 'rob' : ctxRe.cons.test(x.u) ? 'cons' : null;
        if (!hasFuel) {
            if (tag && !/TOTAL CONSUMPTION/.test(x.u)) { ctx = tag; ctxLeft = 5; } else if (ctxLeft > 0) ctxLeft--;
            if (ctxLeft === 0) ctx = null;
            continue;
        }
        if (/TOTAL CONS/.test(x.u) && !/SINCE LAST|DAILY|LAST 24|FROM LAST/.test(x.u)) continue; // cumulative since COSP
        if (/BUNKER(ED|ING|S RECEIVED)|RECEIVED|SUPPLIED|BDN/.test(x.u)) continue;
        const which = tag ?? (ctxLeft > 0 ? ctx : null);
        const part = /\bM\/?E\b|MAIN ENGINE/.test(x.u) ? 'me' : /\bA\/?E\b|AUX|GENERATOR|D\/?G\b/.test(x.u) ? 'ae' : /BOILER/.test(x.u) ? 'boiler' : 'total';
        if (which === 'rob') robs.push(f);
        else if (which === 'cons') cons.push({ ...f, part });
        else loose.push({ ...f, x });
        if (ctxLeft > 0) ctxLeft--;
    }
    const pick = (list, k) => list.map((f) => f[k]).find((v) => v !== undefined && v !== null);
    if (robs.length) {
        r.fo_rob = pick(robs, 'fo') ?? null;
        r.go_rob = pick(robs, 'go') ?? null;
        r.fw_rob = pick(robs, 'fw') ?? null;
    }
    if (cons.length) {
        const totals = cons.filter((c) => c.part === 'total');
        if (totals.length) {
            r.fo_cons = pick(totals, 'fo') ?? null;
            r.go_cons = pick(totals, 'go') ?? null;
            // "M/E VLSFO 4.75 / A/E VLSFO 0.7 / LSMGO 0.2" listed under a total line that has only one grade
            const partsOnly = cons.filter((c) => c.part !== 'total');
            if (partsOnly.length && r.go_cons === null) r.go_cons = partsOnly.reduce((s, c) => (c.go !== undefined ? (s ?? 0) + c.go : s), null);
        } else {
            const sumOf = (k) => cons.reduce((s, c) => (c[k] !== undefined ? (s ?? 0) + c[k] : s), null);
            r.fo_cons = sumOf('fo');
            r.go_cons = sumOf('go');
        }
    }
    // Lines with fuel figures but no word saying which: the larger set is the ROB, the smaller the consumption
    if (loose.length) {
        const portish = ['cosp', 'eosp', 'dep', 'arr', 'port'].includes(r.kind);
        const unset = (k) => r[k] === null || r[k] === undefined;
        const ordered = [...loose].sort((a, b) => n(a.fo ?? a.go) - n(b.fo ?? b.go));
        if (ordered.length >= 2) {
            const small = ordered[0];
            const big = ordered[ordered.length - 1];
            if (unset('fo_cons') && unset('go_cons')) { r.fo_cons = small.fo ?? null; r.go_cons = small.go ?? null; guess('fo_cons'); guess('go_cons'); }
            if (unset('fo_rob') && unset('go_rob')) { r.fo_rob = big.fo ?? null; r.go_rob = big.go ?? null; r.fw_rob ??= big.fw ?? null; guess('fo_rob'); guess('go_rob'); }
        } else {
            const one = ordered[0];
            const looksRob = portish || n(one.fo) > 60 || n(one.go) > 30 || /COSP|EOSP/.test(one.x.u);
            if (looksRob && unset('fo_rob') && unset('go_rob')) { r.fo_rob = one.fo ?? null; r.go_rob = one.go ?? null; r.fw_rob ??= one.fw ?? null; guess('fo_rob'); guess('go_rob'); }
            else if (!looksRob && unset('fo_cons') && unset('go_cons')) { r.fo_cons = one.fo ?? null; r.go_cons = one.go ?? null; guess('fo_cons'); guess('go_cons'); }
        }
    }
    ['fo_rob', 'go_rob', 'fw_rob', 'fo_cons', 'go_cons'].forEach((k) => { if (r[k] === undefined) r[k] = null; });

    // ---------------------------------------------------------------- weather
    const bfBoth = all.match(/BEAUFORT\s*\/\s*DOUGLAS[^\n\d]*?(\d{1,2})\s*\/\s*(\d)/i);
    if (bfBoth) { r.bf = Number(bfBoth[1]); r.dss = Number(bfBoth[2]); }
    const bfm = all.match(/(?<![\d.])(\d{1,2})\s*BF\b/i) ?? all.match(/\bBF\s*[:=]?\s*(\d{1,2})\b/i) ?? all.match(/BEAUFORT[^\n\d]{0,40}?(\d{1,2})\b/i);
    if (r.bf === null && bfm && Number(bfm[1]) <= 12) r.bf = Number(bfm[1]);
    const wf = byLabel(/WIND FORCE|FORCE/);
    if (r.bf === null && wf) { const v = stripParens(wf.val).split('/').map(num).filter((x) => x !== null).at(-1); if (v !== undefined && v <= 12) r.bf = v; }
    const dssm = all.match(/(?<![\d.])(\d)\s*DSS\b/i) ?? all.match(/DOUGLAS[^\n\d]{0,40}?(\d)\b/i) ?? all.match(/SEA STATE\s*[:=]?\s*(\d)\b/i);
    if (r.dss === null && dssm) r.dss = Number(dssm[1]);
    const windKn = all.match(/WIND[^\n]*?(\d{1,2})\s*(?:KNOTS?|KNT|KTS?|KN)\b/i);
    if (windKn) {
        r.wind = `${windKn[1]} kn`;
        if (r.bf === null) { r.bf = bfFromKnots(Number(windKn[1])); guess('bf'); }
    }
    // Douglas from Beaufort when only the wind is reported (rough scale)
    if (r.dss === null && r.bf !== null) { r.dss = Math.min(9, Math.max(0, r.bf <= 1 ? r.bf : r.bf <= 3 ? r.bf - 1 : r.bf <= 6 ? r.bf - 2 : r.bf - 3)); guess('dss'); }

    // ---------------------------------------------------------------- next port and ETA
    const np = L.find((x) => /NEXT PORT|DESTINATION|BOUND FOR/.test(x.lab) && !/ETA|DATE|DISTANCE|AGENT/.test(x.lab) && x.val);
    if (np) r.next_port = portName(np.val);
    const etaLines = L.filter((x) => /\bETA\b/.test(x.u) && dateIn(x.l, year));
    const etaPick = etaLines.find((x) => !/PILOT|INTERMEDIATE|BUNKER/.test(x.lab || x.u)) ?? etaLines.find((x) => /PILOT/.test(x.u) && !/INTERMEDIATE/.test(x.u)) ?? etaLines[0];
    if (etaPick) {
        const dt = dateTimeIn(etaPick.val && etaPick.lab ? etaPick.val : etaPick.l, year);
        if (dt) {
            r.eta = dt.at;
            r.eta_zone = dt.zone === 'UTC' ? 'UTC' : dt.zone === 'LT' ? 'LT' : null;
            if (dt.offset !== null && dt.zone !== 'UTC') r.eta_zone = `LT (UTC${dt.offset >= 0 ? '+' : ''}${dt.offset})`;
            if (!r.eta_zone) { r.eta_zone = 'LT'; guess('eta'); }
        }
        const to = (etaPick.lab ? `${etaPick.lab} ${etaPick.val}` : etaPick.l).match(/\bETA\s*(?:TO|AT|FOR)\s+([A-Z][A-Za-z .'-]{2,40}?)\s*(?:P\.?S\.?|PILOT|PBG|ROADS?|ANCH\w*|\/|ON\b|\d|\(|$)/i);
        if (to && !r.next_port) r.next_port = portName(to[1]);
        if (r.dist_to_go === null) { const nm = etaPick.u.match(/(\d+(?:[.,]\d+)?)\s*NM\b/); if (nm) r.dist_to_go = num(nm[1]); }
    }
    if (!r.next_port) {
        const vt = all.match(/\bTO\s*:\s*([A-Z][A-Z .'-]{2,30})/i) ?? all.match(/\bFROM\s*:?\s*[A-Z .'-]+?\s+TO\s*:?\s*([A-Z][A-Z .'-]{2,30})/i);
        if (vt) { r.next_port = portName(vt[1]); guess('next_port'); }
    }

    // ---------------------------------------------------------------- drafts, condition, remarks
    const dr = L.find((x) => /DRAFT|DRAUGHT|\bDF\b|FWD|\bFORE\b/.test(x.u) && /\d[.,]\d/.test(x.u) && !/ESTIMATED ARRIVAL|ARRIVAL DRAFT/.test(x.u));
    if (dr) {
        const f = dr.u.match(/(?:\bF(?:WD|ORE)?|\bDF|DRAFT FORE[A-Z ]*)\s*[:=]?\s*(\d{1,2}[.,]\d{1,2})/);
        const a = dr.u.match(/(?:\bA(?:FT)?|\bDA|DRAFT AFT[A-Z ]*)\s*[:=]?\s*(\d{1,2}[.,]\d{1,2})/);
        if (f) r.draft_fwd = num(f[1]);
        if (a) r.draft_aft = num(a[1]);
    }
    if (r.draft_fwd === null) { const x = L.find((y) => /DRAFT FORE/.test(y.lab)); if (x) r.draft_fwd = firstNum(x.val); }
    if (r.draft_aft === null) { const x = L.find((y) => /DRAFT AFT/.test(y.lab)); if (x) r.draft_aft = firstNum(x.val); }
    if (/\bBALLAST(ED)?\b(?!\s*(WATER|TANK))/.test(U)) r.condition = 'ballast';
    else if (/\bLADEN\b|\bLOADED\b/.test(U)) r.condition = 'laden';
    const rm = L.filter((x) => /REMARK|STOPPAGE|DELAY/.test(x.lab || x.u) && x.val && !/^(NIL|NONE|N\/?A|-|\[?INSERT\]?)\.?$/i.test(x.val.trim()) && x.val.trim() !== x.l.trim());
    if (rm.length) r.remarks = rm.map((x) => x.val.trim()).join(' · ').slice(0, 500);

    return r;
}

// ---------------------------------------------------------------- summaries

const ts = (r) => r.at_utc ?? r.at_lt ?? '';
export const sortReports = (list) => [...list].sort((a, b) => ts(a).localeCompare(ts(b)) || (a.id ?? 0) - (b.id ?? 0));

/** Per-day figure (consumption reported for `hours` → per 24 h). */
const perDay = (v, hours) => (has(v) && n(hours) > 0 ? n(v) * 24 / n(hours) : null);

/**
 * Last report and the averages of the last `days` days of sea reports, measured against the CP warranty when given.
 * fleet: { perf_kn, perf_fo, perf_go }
 */
export function noonSummary(reports, fleet = {}, { days = 3, now = Date.now() } = {}) {
    const list = sortReports(reports);
    const last = list.at(-1) ?? null;
    const lastPos = [...list].reverse().find((r) => has(r.lat) && has(r.lon)) ?? null;
    const lastRob = [...list].reverse().find((r) => has(r.fo_rob) || has(r.go_rob)) ?? null;
    const cutoff = new Date(now - days * 86400000).toISOString().slice(0, 16).replace('T', ' ');
    const sea = list.filter((r) => SEA_KINDS.includes(r.kind) && n(r.hours) > 0 && ts(r) >= cutoff);
    const H = sea.reduce((s, r) => s + n(r.hours), 0);
    const D = sea.reduce((s, r) => s + n(r.distance), 0);
    const fo = sea.filter((r) => has(r.fo_cons));
    const go = sea.filter((r) => has(r.go_cons));
    const foDay = fo.length ? fo.reduce((s, r) => s + n(r.fo_cons), 0) * 24 / fo.reduce((s, r) => s + n(r.hours), 0) : null;
    const goDay = go.length ? go.reduce((s, r) => s + n(r.go_cons), 0) * 24 / go.reduce((s, r) => s + n(r.hours), 0) : null;
    const speed = H > 0 && D > 0 ? D / H : (sea.length ? sea.reduce((s, r) => s + n(r.speed), 0) / sea.length : null);
    const vsKn = has(fleet.perf_kn) && speed !== null ? speed - n(fleet.perf_kn) : null;
    const vsFo = has(fleet.perf_fo) && foDay !== null ? foDay - n(fleet.perf_fo) : null;
    const vsGo = has(fleet.perf_go) && goDay !== null ? goDay - n(fleet.perf_go) : null;
    const lastAge = last && last.at_utc ? (now - Date.parse(last.at_utc.replace(' ', 'T') + ':00Z')) / 3600000 : null;
    const endurance = lastRob && has(lastRob.fo_rob) && foDay ? n(lastRob.fo_rob) / foDay : null;
    return { count: list.length, last, lastPos, lastRob, lastAge, seaReports: sea.length, hours: H, distance: D, speed, foDay, goDay, vsKn, vsFo, vsGo, endurance, days };
}

/** Sea reports in the form the TC Desk speed & consumption claim reads. */
export function toPerfReports(reports) {
    return sortReports(reports).filter((r) => SEA_KINDS.includes(r.kind) && n(r.hours) > 0)
        .map((r) => ({ date: ts(r).slice(0, 10), hours: n(r.hours), distance: has(r.distance) ? n(r.distance) : (has(r.speed) ? n(r.speed) * n(r.hours) : 0),
            ifo: has(r.fo_cons) ? n(r.fo_cons) : 0, mgo: has(r.go_cons) ? n(r.go_cons) : 0, bf: has(r.bf) ? n(r.bf) : null, dss: has(r.dss) ? n(r.dss) : null, cur: null }));
}

/** "51°43.6'S 067°29.7'W" */
export function fmtPos(lat, lon) {
    if (!has(lat) || !has(lon)) return '';
    const p = (v, pos, neg, w) => { const a = Math.abs(n(v)); const d = Math.floor(a); const m = (a - d) * 60; return `${String(d).padStart(w, '0')}°${m.toFixed(1).padStart(4, '0')}'${n(v) < 0 ? neg : pos}`; };
    return `${p(lat, 'N', 'S', 2)} ${p(lon, 'E', 'W', 3)}`;
}

/** Plain-text line for e-mails: "BOSTON TRADER noon 08.12 1500 UTC · 20°30.0'S 035°40.0'W · 12.1 kn · VLSFO 21.5 / MGO 0.1 · ROB 422.7 / 169.4 · ETA SANTOS 11.12 1000 LT" */
export function noonLine(vessel, r) {
    const d = (s) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)} ${s.slice(11, 13)}${s.slice(14, 16)}` : '');
    const bits = [
        `${vessel ?? ''} ${KINDS[r.kind]?.split(' ')[0].toLowerCase() ?? r.kind} ${r.at_utc ? d(r.at_utc) + ' UTC' : d(r.at_lt) + ' LT'}`.trim(),
        fmtPos(r.lat, r.lon) || null,
        has(r.speed) ? `${n(r.speed).toFixed(1)} kn` : null,
        has(r.fo_cons) || has(r.go_cons) ? `cons FO ${has(r.fo_cons) ? n(r.fo_cons) : '-'} / GO ${has(r.go_cons) ? n(r.go_cons) : '-'}` : null,
        has(r.fo_rob) || has(r.go_rob) ? `ROB FO ${has(r.fo_rob) ? n(r.fo_rob) : '-'} / GO ${has(r.go_rob) ? n(r.go_rob) : '-'}` : null,
        r.eta ? `ETA ${r.next_port ?? ''} ${d(r.eta)} ${r.eta_zone ?? ''}`.replace(/\s+/g, ' ').trim() : null,
    ];
    return bits.filter(Boolean).join(' · ');
}
