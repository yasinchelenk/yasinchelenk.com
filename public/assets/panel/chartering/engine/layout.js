// Per-user section layout (Fleet overview, vessel page …): pure helper used by chartering/prefs.js and layout.js.

/**
 * Applies a saved layout to the screen's sections: [{ id, label }] in their default order + saved [{ id, hidden }]
 * → [{ id, label, hidden }] in the user's order. Sections added to the screen later (not in the saved list) keep
 * their default place relative to their neighbours; saved ids that no longer exist are dropped.
 */
export function applyLayout(defaults, saved) {
    if (!Array.isArray(saved) || !saved.length) return defaults.map((d) => ({ ...d, hidden: false }));
    const known = new Map(defaults.map((d) => [d.id, d]));
    const out = saved.filter((s) => s && known.has(s.id)).map((s) => ({ ...known.get(s.id), hidden: !!s.hidden }));
    defaults.forEach((d, i) => {
        if (out.some((x) => x.id === d.id)) return;
        // New section: after the nearest earlier default that is in the list (else at the top)
        const before = defaults.slice(0, i).reverse().find((p) => out.some((x) => x.id === p.id));
        const at = before ? out.findIndex((x) => x.id === before.id) + 1 : 0;
        out.splice(at, 0, { ...d, hidden: false });
    });
    return out;
}
