// CHARTERING · Port calls · pre-arrival checklists by country / region.
// Each item: t (what), before_h (hours before ETA it should be done; the due date follows the ETA), hint (where / who).
// They are reminders for the desk, not legal advice: the agent's pre-arrival list and the local rules prevail.
// Templates are copied onto the call (modules/chartering_agents.php keeps them in ch_port_calls.checklist).

export const EEA = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'EL', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
    'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'NO']);

const NAMES = {
    US: ['UNITED STATES', 'USA', 'U.S.A.', 'US'], BR: ['BRAZIL', 'BRASIL'], AR: ['ARGENTINA'], UY: ['URUGUAY'], TR: ['TURKEY', 'TURKIYE', 'TÜRKİYE'],
    CN: ['CHINA'], RU: ['RUSSIA', 'RUSSIAN FEDERATION'], GB: ['UNITED KINGDOM', 'UK', 'ENGLAND', 'GREAT BRITAIN'], AU: ['AUSTRALIA'], CA: ['CANADA'],
    DE: ['GERMANY'], NL: ['NETHERLANDS', 'HOLLAND'], BE: ['BELGIUM'], FR: ['FRANCE'], ES: ['SPAIN'], IT: ['ITALY'], GR: ['GREECE'], PT: ['PORTUGAL'],
    PL: ['POLAND'], RO: ['ROMANIA'], BG: ['BULGARIA'], MT: ['MALTA'], CY: ['CYPRUS'], DK: ['DENMARK'], SE: ['SWEDEN'], FI: ['FINLAND'], NO: ['NORWAY'],
    EG: ['EGYPT'], PA: ['PANAMA'], TT: ['TRINIDAD', 'TRINIDAD AND TOBAGO'], BS: ['BAHAMAS'], GE: ['GEORGIA'], UA: ['UKRAINE'],
};

/** "BRAZIL", "Brasil", "br" → "BR" */
export function countryCode(s) {
    const t = String(s ?? '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(t)) return t;
    for (const [cc, names] of Object.entries(NAMES)) if (names.includes(t)) return cc;
    return null;
}

const COMMON = [
    { t: 'Agent appointed and confirmed; 24 h contact received', before_h: 120 },
    { t: 'ETA notices sent (charterers / agent / receivers as per CP)', before_h: 72, hint: 'CP notice clause: 7 / 5 / 3 / 2 / 1 days' },
    { t: 'Pre-arrival documents to agent: crew list, ship’s particulars, certificates, last 10 ports, ISPS', before_h: 72 },
    { t: 'Maritime Declaration of Health / free pratique arranged', before_h: 48 },
    { t: 'PDA received and funded', before_h: 48 },
    { t: 'Berth, draft, air draft and LOA restrictions checked against arrival condition', before_h: 72 },
    { t: 'Waste delivery notification (MARPOL) sent', before_h: 24 },
    { t: 'Bunkers / fresh water / stores / spares requests placed (if any)', before_h: 72 },
    { t: 'Crew change, visas and travel arranged (if any)', before_h: 96 },
];

/** Templates: key → { label, items, when(cc) } — `when` picks the templates that fit a country automatically. */
export const TEMPLATES = {
    common: { label: 'Every call', items: COMMON, when: () => true },
    us: { label: 'United States (USCG / CBP / EPA)', when: (cc) => cc === 'US', items: [
        { t: 'eNOAD (advance notice of arrival) submitted to USCG NVMC', before_h: 96, hint: '96 h before arrival; on a shorter voyage at departure, and at least 24 h before arrival' },
        { t: 'Ballast water report to NBIC', before_h: 24, hint: 'Before arrival; check the ballast water management method' },
        { t: 'COFR (Certificate of Financial Responsibility) valid', before_h: 120 },
        { t: 'Vessel Response Plan / Non-Tank VRP and Qualified Individual in place', before_h: 120 },
        { t: 'EPA Vessel General Permit coverage (NOI) and annual report confirmed', before_h: 120, hint: 'Check with the managers — a missing NOI delays clearance' },
        { t: 'Crew US visas (C1/D) checked; crew list for CBP', before_h: 96 },
        { t: 'Asian gypsy moth certificate (if the vessel called a regulated Far East area)', before_h: 96 },
    ] },
    eu: { label: 'EU / EEA port', when: (cc) => EEA.has(cc), items: [
        { t: 'Pre-arrival notifications via the national Maritime Single Window', before_h: 24 },
        { t: 'Security pre-arrival information (ISPS)', before_h: 24 },
        { t: 'Waste notification (EU port reception facilities directive)', before_h: 24 },
        { t: 'EU ETS / MRV: call noted for the emissions report and EUA invoicing to charterers', before_h: 0, hint: 'Voyage into / out of the EU 50 %, at berth in the EU and intra-EU 100 %' },
        { t: 'PSC: last inspection date and THETIS window checked', before_h: 72 },
    ] },
    br: { label: 'Brazil', when: (cc) => cc === 'BR', items: [
        { t: 'ANVISA free pratique (Livre Prática) requested via agent', before_h: 48 },
        { t: 'Ballast water report to the Port Authority (Capitania dos Portos) — form from agent', before_h: 24 },
        { t: 'Federal Police: crew list / visas for disembarking crew', before_h: 48 },
        { t: 'Cargo manifest in the customs system (agent / charterers)', before_h: 48 },
        { t: 'Pilot booking and draft limits (port / channel) confirmed', before_h: 48 },
    ] },
    ar: { label: 'Argentina / River Plate', when: (cc) => cc === 'AR' || cc === 'UY', items: [
        { t: 'Prefectura Naval Argentina pre-arrival documents via agent', before_h: 48 },
        { t: 'River Plate / Paraná: draft forecast, river pilots and Recalada booking', before_h: 72 },
        { t: 'SENASA / hold inspection arranged (agricultural cargo)', before_h: 48 },
        { t: 'Ballast water declaration as per Prefectura rules', before_h: 24 },
    ] },
    tr: { label: 'Türkiye', when: (cc) => cc === 'TR', items: [
        { t: 'Tek pencere / LYBS liman bildirimi (acente)', before_h: 24 },
        { t: 'Sağlık (HSSGM) serbest pratika', before_h: 24 },
        { t: 'Kılavuzluk / römorkör talebi', before_h: 12 },
        { t: 'Boğaz geçişi: geçiş planı ve kılavuz (gerekiyorsa)', before_h: 24 },
    ] },
    canal: { label: 'Canal / strait transit', when: () => false, items: [
        { t: 'Transit booking / slot and canal agent confirmed', before_h: 72 },
        { t: 'Transit dues funded (agent)', before_h: 48 },
        { t: 'Canal requirements checked (searchlight, mooring boats, tonnage certificate)', before_h: 72 },
    ] },
    loading: { label: 'Loading', when: () => false, items: [
        { t: 'Holds clean / ready (hold inspection, survey booked)', before_h: 48 },
        { t: 'Stowage plan agreed with master and shippers', before_h: 48 },
        { t: 'B/L draft checked (Bills of Lading check list)', before_h: 0 },
        { t: 'LOI wording received if B/Ls to be released without originals', before_h: 0 },
    ] },
    disch: { label: 'Discharging', when: () => false, items: [
        { t: 'Receivers / notify party and original B/L status confirmed', before_h: 72 },
        { t: 'NOR wording / tendering instructions to master', before_h: 24 },
        { t: 'Cargo survey / draft survey arranged (if required)', before_h: 48 },
    ] },
};

/** The templates that fit a call: always "Every call", then the country's, then the purpose's. */
export function templatesFor(call) {
    const cc = countryCode(call.country);
    const keys = Object.entries(TEMPLATES).filter(([, t]) => cc && t.when(cc)).map(([k]) => k);
    if (!keys.includes('common')) keys.unshift('common');
    if (['load', 'load_disch'].includes(call.purpose)) keys.push('loading');
    if (['disch', 'load_disch'].includes(call.purpose)) keys.push('disch');
    if (call.purpose === 'transit') keys.push('canal');
    return keys;
}

let seq = 0;
/** Items of template `key` for a call (ids unique within the call). */
export function itemsOf(key, existing = []) {
    const have = new Set(existing.map((x) => x.t.toLowerCase()));
    return (TEMPLATES[key]?.items ?? []).filter((x) => !have.has(x.t.toLowerCase()))
        .map((x) => ({ id: `${key}-${Date.now().toString(36)}-${++seq}`, t: x.t, before_h: x.before_h ?? null, note: x.hint ?? null, done: false, due: null, src: key }));
}

/** Due date of an item: its own, or the call's ETA − before_h (port local date). */
export function dueOf(item, call) {
    if (item.due) return item.due;
    if (!call?.eta || item.before_h === null || item.before_h === undefined) return null;
    const t = Date.parse(String(call.eta).replace(' ', 'T') + 'Z') - Number(item.before_h) * 3600000;
    return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

/** { open, done, overdue, dueSoon } for the boards */
export function checklistState(call, today = new Date().toISOString().slice(0, 10)) {
    const list = Array.isArray(call.checklist) ? call.checklist : (() => { try { return JSON.parse(call.checklist || '[]'); } catch { return []; } })();
    const open = list.filter((x) => !x.done);
    const due = open.map((x) => dueOf(x, call)).filter(Boolean);
    const soon = new Date(Date.parse(today + 'T00:00:00Z') + 2 * 86400000).toISOString().slice(0, 10);
    return { list, total: list.length, open: open.length, done: list.length - open.length, overdue: due.filter((d) => d < today).length, dueSoon: due.filter((d) => d >= today && d <= soon).length };
}
