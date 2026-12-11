// Per-user screen preferences (Fleet section layout, …) kept on the server for the signed-in user
// (modules/chartering_prefs.php), so each person sees their own layout on every computer. A copy stays in this browser
// for the first paint and for when the server cannot be reached.
import { store } from '../core/dom.js';
import { get, put } from '../core/api.js';

export { applyLayout } from './engine/layout.js';

let loaded = null;
let cache = {};

/** Loads the user's preferences once per page. */
export function loadPrefs() {
    loaded ??= get('chartering/prefs').then((x) => { cache = x && typeof x === 'object' ? x : {}; return cache; }).catch(() => { loaded = null; return cache; });
    return loaded;
}

export function pref(key, fallback = null) {
    return key in cache ? cache[key] : store.get('pref_' + key, fallback);
}

/** Saves (null = back to default). Resolves when the server has it; the screen can redraw at once. */
export async function setPref(key, value) {
    if (value === null) { delete cache[key]; store.del('pref_' + key); } else { cache[key] = value; store.set('pref_' + key, value); }
    await put(`chartering/prefs/${encodeURIComponent(key)}`, { value });
}

/** What is stored: order + hidden flags only. */
export const layoutValue = (list) => list.map((x) => ({ id: x.id, hidden: !!x.hidden }));
