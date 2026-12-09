// Level <-> XP lookups in the engine's XP table: the profile's `xpTable`, where index L is the total XP needed to
// reach level L (index 0 unused). A lookup, not a formula: the numbers come from the engine.

export function maxLevel(table) {
  return Math.max(1, (table?.length || 2) - 1);
}

// A profile payload may omit xpTable (or send an empty one). Keep the previous table so level
// lookups do not collapse every skill to level 1.
export function resolveXpTable(candidate, fallback) {
  if (Array.isArray(candidate) && candidate.length > 0) return candidate;
  return Array.isArray(fallback) ? fallback : [];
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
