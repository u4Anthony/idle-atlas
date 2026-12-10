// Display metadata for the game's known skills. The profile's `levels` keys are the source of truth for
// which skills exist; unknown/renamed skills are kept and grouped under "Other" rather than dropped.
const SKILL_META = {
  // Gathering
  Woodcutting: { category: 'Gathering', color: 'text-emerald-400' },
  Mining: { category: 'Gathering', color: 'text-slate-300' },
  Fishing: { category: 'Gathering', color: 'text-sky-400' },
  Thieving: { category: 'Gathering', color: 'text-purple-400' },
  Farming: { category: 'Gathering', color: 'text-lime-400' },
  Ranching: { category: 'Gathering', color: 'text-amber-300' },
  Hunting: { category: 'Gathering', color: 'text-orange-400' },
  Agility: { category: 'Gathering', color: 'text-cyan-400' },
  Astrology: { category: 'Gathering', color: 'text-indigo-400' },
  // Artisan
  Smithing: { category: 'Artisan', color: 'text-zinc-300' },
  Crafting: { category: 'Artisan', color: 'text-amber-400' },
  Fletching: { category: 'Artisan', color: 'text-teal-400' },
  Runecrafting: { category: 'Artisan', color: 'text-violet-400' },
  Beastcrafting: { category: 'Artisan', color: 'text-rose-300' },
  Cooking: { category: 'Artisan', color: 'text-orange-300' },
  Herblore: { category: 'Artisan', color: 'text-green-400' },
  Firemaking: { category: 'Artisan', color: 'text-red-400' },
  // Combat
  Attack: { category: 'Combat', color: 'text-rose-400' },
  Strength: { category: 'Combat', color: 'text-emerald-400' },
  Defence: { category: 'Combat', color: 'text-sky-400' },
  Hitpoints: { category: 'Combat', color: 'text-red-400' },
  Ranged: { category: 'Combat', color: 'text-lime-400' },
  Magic: { category: 'Combat', color: 'text-indigo-400' },
  Prayer: { category: 'Combat', color: 'text-yellow-400' },
  Slayer: { category: 'Combat', color: 'text-fuchsia-400' },
};

const SKILL_ORDER = Object.keys(SKILL_META);
const CATEGORY_ORDER = ['Gathering', 'Artisan', 'Combat', 'Other'];
const DEFAULT_SKILL_COLOR = 'text-slate-200';

function canonicalSkillId(rawId) {
  const raw = String(rawId).split(':').pop().trim();
  const known = SKILL_ORDER.find((id) => id.toLowerCase() === raw.toLowerCase());
  return known || raw;
}

// The profile's level keys decide which skills exist. Known skills keep their category/color and
// canonical ordering; new/renamed skills are preserved alphabetically under "Other".
function buildSkillList(rawIds) {
  const unique = new Map();
  for (const rawId of Array.isArray(rawIds) ? rawIds : []) {
    const id = canonicalSkillId(rawId);
    if (!unique.has(id.toLowerCase())) unique.set(id.toLowerCase(), id);
  }

  const skills = [];
  for (const knownId of SKILL_ORDER) {
    const id = unique.get(knownId.toLowerCase());
    if (id === undefined) continue;
    skills.push({ id, ...SKILL_META[knownId] });
    unique.delete(knownId.toLowerCase());
  }
  for (const id of [...unique.values()].sort((a, b) => a.localeCompare(b))) {
    skills.push({ id, category: 'Other', color: DEFAULT_SKILL_COLOR });
  }
  return skills;
}

export { CATEGORY_ORDER, SKILL_META, buildSkillList, canonicalSkillId };
