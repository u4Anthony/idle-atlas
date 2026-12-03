// ============================================================================
// ALL 25 EARLY ACCESS SKILLS
// ============================================================================

const SKILLS = [
  // Gathering (9)
  { id: 'Woodcutting', category: 'Gathering', color: 'text-emerald-400' },
  { id: 'Mining', category: 'Gathering', color: 'text-slate-300' },
  { id: 'Fishing', category: 'Gathering', color: 'text-sky-400' },
  { id: 'Thieving', category: 'Gathering', color: 'text-purple-400' },
  { id: 'Farming', category: 'Gathering', color: 'text-lime-400' },
  { id: 'Ranching', category: 'Gathering', color: 'text-amber-300' },
  { id: 'Hunting', category: 'Gathering', color: 'text-orange-400' },
  { id: 'Agility', category: 'Gathering', color: 'text-cyan-400' },
  { id: 'Astrology', category: 'Gathering', color: 'text-indigo-400' },
  // Artisan (8)
  { id: 'Smithing', category: 'Artisan', color: 'text-zinc-300' },
  { id: 'Crafting', category: 'Artisan', color: 'text-amber-400' },
  { id: 'Fletching', category: 'Artisan', color: 'text-teal-400' },
  { id: 'Runecrafting', category: 'Artisan', color: 'text-violet-400' },
  { id: 'Beastcrafting', category: 'Artisan', color: 'text-rose-300' },
  { id: 'Cooking', category: 'Artisan', color: 'text-orange-300' },
  { id: 'Herblore', category: 'Artisan', color: 'text-green-400' },
  { id: 'Firemaking', category: 'Artisan', color: 'text-red-400' },
  // Combat (8)
  { id: 'Attack', category: 'Combat', color: 'text-rose-400' },
  { id: 'Strength', category: 'Combat', color: 'text-emerald-300' },
  { id: 'Defence', category: 'Combat', color: 'text-sky-300' },
  { id: 'Hitpoints', category: 'Combat', color: 'text-red-400' },
  { id: 'Ranged', category: 'Combat', color: 'text-lime-300' },
  { id: 'Magic', category: 'Combat', color: 'text-indigo-300' },
  { id: 'Prayer', category: 'Combat', color: 'text-yellow-300' },
  { id: 'Slayer', category: 'Combat', color: 'text-fuchsia-400' },
];

const SKILL_LOOKUP = Object.fromEntries(
  SKILLS.map((s) => [s.id.toLowerCase(), s.id])
);

export { SKILLS, SKILL_LOOKUP };
