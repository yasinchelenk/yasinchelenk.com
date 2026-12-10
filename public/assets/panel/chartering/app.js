// Chartering Desk (/chartering): standalone shell around the chartering tabs.
// Same login and API as the operations panel, but none of the panel's tabs, data or branding.
import { h, store, toast } from '../core/dom.js';
import { post } from '../core/api.js';
import { live } from '../core/live.js';
import { popover } from '../core/ui.js';
import { renderLogin, renderForcedTotp, loadSession } from '../auth.js';
import { changePassword, twoStep, usersDialog } from '../account.js';
import { transferDialog } from './transfer.js';
import { notes } from '../core/notes.js';
import { undoTab } from '../core/undo.js';

export const TABS = [
    { code: 'ch-market', label: 'Market', tip: 'Baltic indices, TC earnings, charter rates, period TC, bunker prices' },
    { code: 'ch-monitor', label: 'Position Monitor', tip: 'Watchlist with live AIS, manual positions, map, tracks and laycan reach' },
    { code: 'ch-board', label: 'Tonnage & Cargo', tip: 'Market positions, cargo orders, matching and the distance matrix' },
    { code: 'ch-voyage', label: 'Voyage Estimator', tip: 'Intake, bunkers, freight, TCE, breakeven and sensitivity' },
    { code: 'ch-fixtures', label: 'Fixtures', tip: 'Fixture register from recaps, post-fixture checklist, deadlines, document templates' },
    { code: 'ch-ops', label: 'Operations', tip: 'Voyage operations: arrival / departure reports with ROBs, actual vs initial P&L, milestones, balancing' },
    { code: 'ch-accounts', label: 'Accounts', tip: 'Receivables & payables with payments, ageing, statements, cash-flow calendar and voyage statistics' },
    { code: 'ch-sof', label: 'SOF', tip: 'Statement of facts: templates, chronological events, stoppages, checks' },
    { code: 'ch-laytime', label: 'Laytime & Demurrage', tip: 'Time sheets from the SOF, demurrage / despatch, claim letter' },
    { code: 'ch-fleet', label: 'Fleet', tip: 'Own / managed vessels: current charter, min-max redelivery, hire, next dry dock and each vessel’s voyage log' },
    // Read-only board for other departments (crew, supply): an account with only this page sees nothing else, not even History
    { code: 'ch-status', label: 'Vessel Status', tip: 'Read-only board for crew / supply: charterers and period, position, next port, agents, cargo, next dry dock', viewOnly: true },
    { code: 'ch-claims', label: 'Claims', tip: 'Claim and P&I case files: parties, amounts, time bars, next action and the timeline of mails and documents' },
    { code: 'ch-tc', label: 'TC Desk', tip: 'Hire statement and schedule, off-hire, speed & consumption claim' },
    { code: 'ch-calc', label: 'Calculators', tip: 'TPC/draft, intake & SF, draft survey, deadfreight, bunkers, ETA, EU ETS, commissions' },
    { code: 'ch-ports', label: 'Ports', tip: 'Port database (limits, density, time zone, NOR rules, agent) and the distance matrix' },
    { code: 'ch-kb', label: 'Knowledge', tip: 'Glossary, regions, CP forms, vessel sizes, stowage factors, handybulk lessons' },
    { code: 'ch-contacts', label: 'Contacts', tip: 'Owners, operators, charterers, brokers, agents, surveyors, bunker suppliers' },
    // Shared History tab: the server only lists the Chartering sections this account may see
    { code: 'gecmis', label: 'History', tip: 'Who changed what and when; deleted records and undo' },
];
const root = document.getElementById('app');
// Name, logo and footer come from the server config (desk.*, site.url) — see templates/chartering/shell.php
const BRAND = { ad: 'Chartering Desk', kisa: 'Chartering Desk', footer: '', logo: null, ...JSON.parse(root.dataset.brand || '{}') };
const brandMark = () => (BRAND.logo ? h('img', { src: BRAND.logo, alt: BRAND.kisa }) : BRAND.kisa);
const mounted = new Map();
let info = null;
let ctx = null;
let current = null;
let host;
let tabsNav;
let menuBtn;
let meWrap;

async function boot() {
    root.replaceChildren(h('div.splash', h('div.splash__logo', brandMark())));
    try {
        info = await loadSession('chartering');
    } catch {
        root.replaceChildren(h('div.auth', h('div.auth__card', h('p', 'Server unreachable — check your connection and reload.'), h('button.primary', { on: { click: () => location.reload() } }, 'Reload'))));
        return;
    }
    info.firma = BRAND;
    if (!info.user) return renderLogin(root, info, afterLogin, { register: !info.kurulum, kaynak: 'chartering' });
    start();
}

async function afterLogin() {
    info = await loadSession('chartering');
    info.firma = BRAND;
    start();
}

const allowed = (code) => (code === 'gecmis' && hasPages()) || info.user.role === 'yonetici' || info.user.pages === null || info.user.pages.includes(code);
const hasPages = () => TABS.some((t) => t.code !== 'gecmis' && !t.viewOnly && allowed(t.code));

function start() {
    if (info.ikiAdimZorunlu && !info.user.totp) return renderForcedTotp(root, info, info.user, afterLogin);
    mounted.forEach((m) => m.inst?.dispose?.());
    mounted.clear();
    current = null;
    ctx = {
        desk: true, user: info.user, info, firma: BRAND, open: (code, param) => show(code, param), allowed, setUser: (u) => { Object.assign(ctx.user, u); drawMe(); },
        refreshMe: async () => { info.bekleyen = (await loadSession('chartering')).bekleyen; drawMe(); },
    };
    document.title = BRAND.ad;
    root.replaceChildren(buildShell());
    live.start(info.user);
    notes.load().catch(() => {});

    const visible = TABS.filter((t) => allowed(t.code));
    if (!visible.length) {
        host.replaceChildren(h('div.empty-state', 'Your account is active, but no pages have been opened for you yet. The administrator will give you access shortly.'));
        return;
    }
    const saved = store.get('ch_tab', null, true);
    show(visible.some((t) => t.code === saved) ? saved : visible[0].code);
}

function buildShell() {
    tabsNav = h('nav.tabs');
    menuBtn = h('button.tab-menu-btn', { type: 'button', on: { click: () => mobileMenu() } });
    meWrap = h('div');
    host = h('main.host');
    drawTabs();
    drawMe();
    return h('div.app', h('header.topbar', h('span.topbar__logo', brandMark()), menuBtn, tabsNav, h('div.topbar__right', meWrap)), host);
}

function drawTabs() {
    tabsNav.replaceChildren(...TABS.filter((t) => allowed(t.code)).map((t) => h('button.tab', {
        type: 'button', title: t.tip, class: t.code === current ? 'is-active' : '', on: { click: () => show(t.code) },
    }, t.label)));
    menuBtn.replaceChildren(h('span.tab-menu-btn__icon', '☰'), h('span', TABS.find((t) => t.code === current)?.label ?? 'Menu'));
}

function mobileMenu() {
    let pop;
    const item = (t) => h('button.mobile-nav__item' + (t.code === current ? '.is-active' : ''), { type: 'button', on: { click: () => { pop.close(); show(t.code); } } }, t.label);
    pop = popover(menuBtn, h('nav.mobile-nav', h('div.mobile-nav__group', TABS.filter((t) => allowed(t.code)).map(item))), { className: 'mobile-nav-pop', align: 'right' });
}

function drawMe() {
    const u = ctx.user;
    const chip = h('button.user-chip.me-chip', { type: 'button', style: { '--c': u.color }, title: `${u.name} (@${u.username})` }, u.name.split(' ')[0]);
    chip.onclick = () => {
        let pop;
        const item = (label, fn, opts = {}) => h('button.ctx-menu__item' + (opts.danger ? '.is-danger' : ''), { type: 'button', on: { click: () => { pop.close(); fn(); } } },
            h('span.ctx-menu__label', label), opts.hint ? h('small.ctx-menu__hint', opts.hint) : null);
        pop = popover(chip, h('div',
            h('div.acc-menu__who', h('strong', u.name), h('small', '@' + u.username)),
            u.role === 'yonetici' ? item('Users', () => usersDialog(ctx), { hint: info.bekleyen ? `${info.bekleyen} waiting` : '' }) : null,
            u.role === 'yonetici' ? item('Data transfer', transferDialog, { hint: 'move desk data' }) : null,
            item('Change my password', changePassword),
            item('Two-step verification', () => twoStep(ctx), { hint: u.totp ? 'on' : 'off' }),
            h('div.ctx-menu__sep'),
            item('Sign out', signOut, { danger: true })), { align: 'right', className: 'acc-menu' });
    };
    meWrap.replaceChildren(chip);
}

async function signOut() {
    await post('oturum/cikis').catch(() => {});
    live.stop();
    store.del('ch_tab', true);
    location.reload();
}

async function show(code, param) {
    if (!allowed(code)) code = TABS.find((t) => allowed(t.code))?.code;
    if (!code) return;
    const prev = current;
    current = code;
    store.set('ch_tab', code, true);
    drawTabs();
    if (prev && prev !== code) {
        const m = mounted.get(prev);
        m?.inst?.dispose?.();
        m?.body.remove();
        mounted.delete(prev);
    }
    if (mounted.has(code)) return;
    const body = h('section.tab-body', { dataset: { tab: code } }, h('div.empty-state', 'Loading…'));
    host.append(body);
    const m = { body, inst: null };
    mounted.set(code, m);
    try {
        const mod = await import(`../tabs/${code}.js`);
        body.replaceChildren();
        m.inst = (await mod.mount(body, ctx, param)) ?? null;
    } catch (e) {
        console.error(e);
        body.replaceChildren(h('div.empty-state', 'Page could not be loaded: ' + e.message));
    }
}

// Keyboard (spec §14): "/" focuses the tab's search box, "N" presses its "+ …" (new record) button
document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !current || document.querySelector('.modal-back')) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
    const body = mounted.get(current)?.body;
    if (!body) return;
    if (e.key === '/') {
        const s = body.querySelector('input[type=search]');
        if (s) { e.preventDefault(); s.focus(); s.select(); }
    } else if (e.key === 'n' || e.key === 'N') {
        const b = [...body.querySelectorAll('button')].find((x) => /^\+\s?\S/.test(x.textContent.trim()) && x.offsetParent);
        if (b) { e.preventDefault(); b.click(); }
    }
});

window.addEventListener('ops:oturum-dustu', () => {
    live.stop();
    toast('Session expired — please sign in again.', 'error');
    setTimeout(() => location.reload(), 900);
});
window.addEventListener('ops:iki-adim', () => afterLogin());
// 🕘 Show changes (cell menu) opens History with that cell's filter
window.addEventListener('ops:gecmis', (e) => show('gecmis', e.detail));

// Ctrl+Z: undo my last change on this tab
document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || !current) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable="plaintext-only"]')) return;
    if (document.querySelector('.modal-back, .cell-float, .tpl-editor')) return;
    e.preventDefault();
    undoTab(current).catch(() => {});
});

boot();
