// "Layout" dialog: the user puts a screen's sections in their own order and hides the ones they do not use.
// Saved per user on the server (chartering/prefs.js) — another user's screen does not change.
import { h, fill, toast } from '../core/dom.js';
import { modal } from '../core/ui.js';
import { pref, setPref, layoutValue } from './prefs.js';
import { applyLayout } from './engine/layout.js';

/** The user's order for this screen: [{ id, label, hidden }] */
export const layoutOf = (prefKey, defaults) => applyLayout(defaults, pref(prefKey));

/**
 * Opens the dialog. defaults: [{ id, label, hint? }] in the screen's default order. onChange() redraws the screen.
 */
export function layoutDialog({ title, prefKey, defaults, onChange }) {
    let list = layoutOf(prefKey, defaults);
    const box = h('ol.lay-list');
    let dragId = null;

    const move = (i, d) => {
        const j = i + d;
        if (j < 0 || j >= list.length) return;
        [list[i], list[j]] = [list[j], list[i]];
        draw();
        box.querySelector(`[data-id="${list[j].id}"] .lay-${d < 0 ? 'up' : 'down'}`)?.focus();
    };

    function draw() {
        fill(box, list.map((s, i) => h('li.lay-item', {
            dataset: { id: s.id }, draggable: 'true', class: s.hidden ? 'is-hidden' : '',
            on: {
                dragstart: (e) => { dragId = s.id; e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('is-drag'); },
                dragend: (e) => { dragId = null; e.currentTarget.classList.remove('is-drag'); },
                dragover: (e) => { if (dragId && dragId !== s.id) { e.preventDefault(); e.currentTarget.classList.add('is-over'); } },
                dragleave: (e) => e.currentTarget.classList.remove('is-over'),
                drop: (e) => {
                    e.preventDefault();
                    const from = list.findIndex((x) => x.id === dragId);
                    const [item] = list.splice(from, 1);
                    list.splice(list.findIndex((x) => x.id === s.id) + (from <= i ? 1 : 0), 0, item);
                    draw();
                },
            },
        },
        h('span.lay-grip', { title: 'Drag to move', 'aria-hidden': 'true' }, '⋮⋮'),
        h('span.lay-no', String(i + 1)),
        h('label.check.lay-label', h('input', { type: 'checkbox', checked: !s.hidden, on: { change: (e) => { s.hidden = !e.target.checked; draw(); } } }),
            h('span', s.label), s.hint ? h('small.dim', ' ' + s.hint) : null),
        h('span.spacer'),
        h('button.tiny.ghost.lay-up', { type: 'button', title: 'Move up', disabled: i === 0, on: { click: () => move(i, -1) } }, '↑'),
        h('button.tiny.ghost.lay-down', { type: 'button', title: 'Move down', disabled: i === list.length - 1, on: { click: () => move(i, 1) } }, '↓'),
        h('button.tiny.ghost', { type: 'button', title: 'Move to the top', disabled: i === 0, on: { click: () => { list.unshift(...list.splice(i, 1)); draw(); } } }, '⤒'))));
    }
    draw();

    modal({
        title, width: 520,
        body: h('div.lay',
            h('p.dim', 'Drag the sections (or use ↑ ↓) into the order you want and untick the ones you do not need. Only your own screen changes — other users keep theirs.'),
            box),
        foot: h('button.tiny.ghost', { type: 'button', title: 'Default order, everything shown', on: { click: () => { list = defaults.map((d) => ({ ...d, hidden: false })); draw(); } } }, '↺ Default'),
        actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: async () => {
            const isDefault = list.every((s, i) => s.id === defaults[i]?.id && !s.hidden);
            await setPref(prefKey, isDefault ? null : layoutValue(list));
            onChange?.();
            toast('Layout saved — only for your account.');
        } }],
    });
}

/** Toolbar button that opens the dialog. */
export function layoutButton(opts, label = '⚙ Layout') {
    return h('button', { type: 'button', title: 'Arrange / hide this screen’s sections (only for your account)', on: { click: () => layoutDialog(opts) } }, label);
}
