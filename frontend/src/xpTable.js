// Level <-> XP lookups in the engine's XP table: the profile's `xpTable`, where index L is the total XP needed to
// reach level L (index 0 unused). A lookup, not a formula: the numbers come from the engine.

export function maxLevel(table) {
  return Math.max(1, (table?.length || 2) - 1);
}

export function clampLevel(table, level) {
  return Math.max(1, Math.min(maxLevel(table), Math.floor(Number(level) || 1)));
}

export function levelToXp(table, level) {
  return table?.[clampLevel(table, level)] ?? 0;
}

export function xpToLevel(table, xp) {
  const val = Math.max(0, Number(xp) || 0);
  let low = 1;
  let high = maxLevel(table);
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((table?.[mid] ?? Infinity) <= val) low = mid;
    else high = mid - 1;
  }
  return low;
}
