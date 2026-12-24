/**
 * Canonical Semampire Coffee Shop Modifiers & Add-ons.
 * Shared between browser POS UI and Node.js server so modifier pricing & HPP are always server-verified.
 */

export const OUTLETS = [
  { slug: 'blok-m', label: 'Semampire Blok M', short: 'Blok M' },
  { slug: 'subud', label: 'Semampire Subud', short: 'Wisma Subud' },
];

export const OUTLET_LABELS = Object.fromEntries(OUTLETS.map((o) => [o.slug, o.short]));

export const MODIFIER_GROUPS = {
  temp: {
    id: 'temp',
    label: 'Suhu',
    type: 'single',
    options: [
      { id: 'iced', label: 'Iced', priceDelta: 0, hppDelta: 0 },
      { id: 'hot', label: 'Hot', priceDelta: 0, hppDelta: 0 },
    ],
  },
  ice: {
    id: 'ice',
    label: 'Level Es',
    type: 'single',
    options: [
      { id: 'ice-normal', label: 'Normal Ice', priceDelta: 0, hppDelta: 0 },
      { id: 'ice-less', label: 'Less Ice', priceDelta: 0, hppDelta: 0 },
      { id: 'ice-none', label: 'No Ice', priceDelta: 0, hppDelta: 0 },
    ],
  },
  sugar: {
    id: 'sugar',
    label: 'Level Gula',
    type: 'single',
    options: [
      { id: 'sugar-normal', label: 'Normal Sugar', priceDelta: 0, hppDelta: 0 },
      { id: 'sugar-less', label: 'Less Sugar', priceDelta: 0, hppDelta: 0 },
      { id: 'sugar-none', label: 'No Sugar', priceDelta: 0, hppDelta: 0 },
    ],
  },
  addons: {
    id: 'addons',
    label: 'Add-On Tambahan',
    type: 'multi',
    options: [
      { id: 'oat-milk', label: 'Oat Milk', priceDelta: 8000, hppDelta: 4500 },
      { id: 'extra-shot', label: 'Extra Espresso Shot', priceDelta: 6000, hppDelta: 2500 },
      { id: 'sea-salt-cream', label: 'Sea Salt Cream', priceDelta: 6000, hppDelta: 2500 },
      { id: 'caramel-syrup', label: 'Caramel Syrup', priceDelta: 5000, hppDelta: 1500 },
      { id: 'hazelnut-syrup', label: 'Hazelnut Syrup', priceDelta: 5000, hppDelta: 1500 },
    ],
  },
  pastryPrep: {
    id: 'pastryPrep',
    label: 'Penyajian Pastry',
    type: 'multi',
    options: [
      { id: 'reheat', label: 'Hangatkan (Reheat)', priceDelta: 0, hppDelta: 0 },
      { id: 'cut-two', label: 'Potong 2 Bagian', priceDelta: 0, hppDelta: 0 },
    ],
  },
};

export const ALL_MODIFIER_OPTIONS = Object.values(MODIFIER_GROUPS).flatMap((g) => g.options);
export const MODIFIER_BY_ID = Object.fromEntries(ALL_MODIFIER_OPTIONS.map((o) => [o.id, o]));

/**
 * Resolves raw modifier IDs against the canonical server allowlist and sums price/HPP deltas.
 */
export function resolveModifiers(modifierIds) {
  if (!Array.isArray(modifierIds)) return { list: [], priceDelta: 0, hppDelta: 0, summary: '' };
  const seen = new Set();
  const list = [];
  let priceDelta = 0;
  let hppDelta = 0;
  for (const rawId of modifierIds) {
    const id = String(rawId || '').trim();
    if (!id || seen.has(id) || !MODIFIER_BY_ID[id]) continue;
    seen.add(id);
    const opt = MODIFIER_BY_ID[id];
    list.push({ id: opt.id, label: opt.label, priceDelta: opt.priceDelta });
    priceDelta += opt.priceDelta;
    hppDelta += opt.hppDelta;
  }
  const summary = list.map((m) => m.label).join(', ');
  return { list, priceDelta, hppDelta, summary };
}

/**
 * Exports rows as an Excel-compatible UTF-8 BOM CSV file download (browser only).
 */
export function downloadCsv(filename, headers, rows) {
  const esc = (val) => {
    const str = String(val ?? '');
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
