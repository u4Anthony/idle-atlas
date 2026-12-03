import { levelToXp } from '../legacyMath';

// ============================================================================
// 2. ALL 25 EARLY ACCESS SKILLS & MASTERY GUILD RANKS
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

// ============================================================================
// 3. FALLBACK ITEMS & ACTIONS DATABASE (USED ONLY WHEN LIVE SYNC IS OFF)
// ============================================================================

const DEFAULT_ITEMS = {
  // Logs
  normal_logs: { name: 'Normal Logs', sell: 2, keepDefault: true, keepReason: 'Needed for Ranching Enclosures (200) & early Firemaking' },
  oak_logs: { name: 'Oak Logs', sell: 5, keepDefault: true, keepReason: 'Used in early Fletching, Firemaking & Act 1 quests' },
  willow_logs: { name: 'Willow Logs', sell: 10 },
  teak_logs: { name: 'Teak Logs', sell: 18 },
  maple_logs: { name: 'Maple Logs', sell: 28 },
  yew_logs: { name: 'Yew Logs', sell: 45 },
  ashen_logs: { name: 'Ashen Logs', sell: 72 },
  redwood_logs: { name: 'Redwood Logs', sell: 110 },
  // Ores & Shop
  copper_ore: { name: 'Copper Ore', sell: 3 },
  tin_ore: { name: 'Tin Ore', sell: 3 },
  iron_ore: { name: 'Iron Ore', sell: 7 },
  coal_ore: { name: 'Coal Ore', sell: 12 },
  mithril_ore: { name: 'Mithril Ore', sell: 25 },
  adamantite_ore: { name: 'Adamantite Ore', sell: 45 },
  dawnsteel_ore: { name: 'Dawnsteel Ore', sell: 85 },
  meteorite_ore: { name: 'Meteorite Ore', sell: 140 },
  bucket_of_sand: { name: 'Bucket of Sand', sell: 1, shopCost: 1 },
  leather: { name: 'Leather', sell: 8, shopCost: 12 },
  bread: { name: 'Bread', sell: 15, shopCost: 25 },
  sticks: { name: 'Sticks', sell: 2, shopCost: 4 },
  string: { name: 'String', sell: 5, shopCost: 8 },
  gold_bar: { name: 'Gold Bar', sell: 110, shopCost: 140 },
  uncut_sapphire: { name: 'Uncut Sapphire', sell: 45 },
  uncut_emerald: { name: 'Uncut Emerald', sell: 120 },
  uncut_diamond: { name: 'Uncut Diamond', sell: 360 },
  // Bars & Smithing outputs
  copper_bar: { name: 'Copper Bar', sell: 7, keepDefault: true, keepReason: 'Early tool upgrades & Act 1 Smithing quests' },
  copper_platebody: { name: 'Copper Platebody', sell: 127 },
  molten_glass: { name: 'Molten Glass', sell: 2 },
  iron_bar: { name: 'Iron Bar', sell: 15, keepDefault: true, keepReason: 'Core material for Iron gear, snares & quests' },
  iron_dagger: { name: 'Iron Dagger', sell: 32 },
  steel_bar: { name: 'Steel Bar', sell: 45 },
  mithril_bar: { name: 'Mithril Bar', sell: 75 },
  mithril_platebody: { name: 'Mithril Platebody', sell: 420 },
  dawnsteel_bar: { name: 'Dawnsteel Bar', sell: 180 },
  meteorite_bar: { name: 'Meteorite Bar', sell: 310 },
  meteorite_boots: { name: 'Meteorite Boots', sell: 980 },
  infernal_pickaxe: { name: 'Infernal Pickaxe', sell: 2800 },
  // Crafting outputs
  pack_of_vials: { name: 'Pack of Vials', sell: 20 },
  leather_gloves: { name: 'Leather Gloves', sell: 18 },
  cut_sapphire: { name: 'Cut Sapphire', sell: 95 },
  cut_emerald: { name: 'Cut Emerald', sell: 210 },
  emerald_amulet: { name: 'Emerald Amulet', sell: 340 },
  cut_diamond: { name: 'Cut Diamond', sell: 520 },
  diamond_ring: { name: 'Diamond Ring', sell: 860 },
  // Fish & Food
  raw_shrimp: { name: 'Raw Shrimp', sell: 4 },
  raw_trout: { name: 'Raw Trout', sell: 18 },
  raw_lobster: { name: 'Raw Lobster', sell: 55 },
  raw_swordfish: { name: 'Raw Swordfish', sell: 145 },
  raw_shark: { name: 'Raw Shark', sell: 390 },
  raw_manta_ray: { name: 'Raw Manta Ray', sell: 830 },
  raw_whale: { name: 'Raw Whale', sell: 4500 },
  cooked_shrimp: { name: 'Cooked Shrimp', sell: 9 },
  cooked_lobster: { name: 'Cooked Lobster', sell: 82 },
  cooked_manta_ray: { name: 'Cooked Manta Ray', sell: 980 },
  cooked_whale: { name: 'Cooked Whale', sell: 5800 },
  raw_giant_chicken: { name: 'Raw Giant Chicken', sell: 42 },
  giant_chicken_sandwich: { name: 'Giant Chicken Sandwich', sell: 295 },
  // Hunting / Beastcrafting / Misc
  feathers: { name: 'Feathers', sell: 3, keepDefault: true, keepReason: 'Essential for Fletching arrows & Beastcrafting baskets' },
  feather_basket: { name: 'Feather Basket', sell: 135 },
  glow_spores: { name: 'Glow Spores', sell: 15, keepDefault: true, keepReason: 'Rare progression reagent for Herblore & Act 2 unlocks' },
  rune_essence: { name: 'Rune Essence', sell: 4, shopCost: 6 },
  air_rune: { name: 'Air Rune', sell: 7 },
  herb_leaf: { name: 'Garum Herb', sell: 18 },
  minor_potion: { name: 'Minor Gathering Potion', sell: 65 },
  arrow_shafts: { name: 'Arrow Shafts', sell: 12 },
  shortbow: { name: 'Yew Shortbow', sell: 130 },
  stardust: { name: 'Stardust', sell: 14 },
};

const DEFAULT_ACTIONS = [
  // --- WOODCUTTING ---
  { id: 'wc_normal', skill: 'Woodcutting', name: 'Normal Tree', level: 1, xp: 3, interval: 3.0, outputItem: 'normal_logs', outputQty: 1, inputs: [] },
  { id: 'wc_oak', skill: 'Woodcutting', name: 'Oak Tree', level: 10, xp: 8, interval: 4.0, outputItem: 'oak_logs', outputQty: 1, inputs: [] },
  { id: 'wc_willow', skill: 'Woodcutting', name: 'Willow Tree', level: 25, xp: 19, interval: 5.0, outputItem: 'willow_logs', outputQty: 1, inputs: [] },
  { id: 'wc_teak', skill: 'Woodcutting', name: 'Teak Tree', level: 35, xp: 24, interval: 6.0, outputItem: 'teak_logs', outputQty: 1, inputs: [] },
  { id: 'wc_maple', skill: 'Woodcutting', name: 'Maple Tree', level: 45, xp: 39, interval: 8.0, outputItem: 'maple_logs', outputQty: 1, inputs: [] },
  { id: 'wc_mahogany', skill: 'Woodcutting', name: 'Mahogany Tree', level: 55, xp: 57, interval: 10.0, outputItem: 'maple_logs', outputQty: 1, inputs: [] },
  { id: 'wc_yew', skill: 'Woodcutting', name: 'Yew Tree', level: 60, xp: 92, interval: 14.0, outputItem: 'yew_logs', outputQty: 1, inputs: [] },
  { id: 'wc_magic', skill: 'Woodcutting', name: 'Magic Tree', level: 75, xp: 135, interval: 20.0, outputItem: 'yew_logs', outputQty: 1, inputs: [] },
  { id: 'wc_ashen', skill: 'Woodcutting', name: 'Ashen Tree', level: 80, xp: 170, interval: 22.0, outputItem: 'ashen_logs', outputQty: 1, inputs: [] },
  { id: 'wc_redwood', skill: 'Woodcutting', name: 'Redwood Tree', level: 90, xp: 210, interval: 25.0, outputItem: 'redwood_logs', outputQty: 1, inputs: [] },

  // --- MINING ---
  { id: 'mine_copper', skill: 'Mining', name: 'Copper Ore', level: 1, xp: 4, interval: 3.0, outputItem: 'copper_ore', outputQty: 1, inputs: [] },
  { id: 'mine_tin', skill: 'Mining', name: 'Tin Ore', level: 1, xp: 4, interval: 3.0, outputItem: 'tin_ore', outputQty: 1, inputs: [] },
  { id: 'mine_iron', skill: 'Mining', name: 'Iron Ore', level: 15, xp: 8, interval: 3.0, outputItem: 'iron_ore', outputQty: 1, inputs: [] },
  { id: 'mine_coal', skill: 'Mining', name: 'Coal Ore', level: 25, xp: 10, interval: 3.0, outputItem: 'coal_ore', outputQty: 1, inputs: [] },
  { id: 'mine_mithril', skill: 'Mining', name: 'Mithril Ore', level: 40, xp: 24, interval: 3.0, outputItem: 'mithril_ore', outputQty: 1, inputs: [] },
  { id: 'mine_adamant', skill: 'Mining', name: 'Adamantite Ore', level: 55, xp: 38, interval: 3.0, outputItem: 'adamantite_ore', outputQty: 1, inputs: [] },
  { id: 'mine_dawnsteel', skill: 'Mining', name: 'Dawnsteel Ore', level: 70, xp: 62, interval: 3.0, outputItem: 'dawnsteel_ore', outputQty: 1, inputs: [] },
  { id: 'mine_dense_coal', skill: 'Mining', name: 'Dense Coal Vein', level: 80, xp: 49, interval: 3.0, outputItem: 'coal_ore', outputQty: 3, inputs: [] },
  { id: 'mine_meteorite', skill: 'Mining', name: 'Meteorite Ore', level: 85, xp: 84, interval: 3.5, outputItem: 'meteorite_ore', outputQty: 1, inputs: [] },

  // --- SMITHING ---
  { id: 'sm_copper_bar', skill: 'Smithing', name: 'Copper Bar', level: 1, xp: 6, interval: 2.0, outputItem: 'copper_bar', outputQty: 1, inputs: [{ item: 'copper_ore', qty: 1 }] },
  { id: 'sm_molten_glass', skill: 'Smithing', name: 'Molten Glass', level: 5, xp: 8, interval: 2.0, outputItem: 'molten_glass', outputQty: 1, inputs: [{ item: 'bucket_of_sand', qty: 1 }] },
  { id: 'sm_copper_plate', skill: 'Smithing', name: 'Copper Platebody', level: 12, xp: 38, interval: 2.5, outputItem: 'copper_platebody', outputQty: 1, inputs: [{ item: 'copper_bar', qty: 5 }] },
  { id: 'sm_iron_bar', skill: 'Smithing', name: 'Iron Bar', level: 15, xp: 12, interval: 2.0, outputItem: 'iron_bar', outputQty: 1, inputs: [{ item: 'iron_ore', qty: 1 }] },
  { id: 'sm_iron_dagger', skill: 'Smithing', name: 'Iron Dagger', level: 15, xp: 16, interval: 2.0, outputItem: 'iron_dagger', outputQty: 1, inputs: [{ item: 'iron_bar', qty: 1 }] },
  { id: 'sm_steel_bar', skill: 'Smithing', name: 'Steel Bar', level: 30, xp: 20, interval: 2.0, outputItem: 'steel_bar', outputQty: 1, inputs: [{ item: 'iron_ore', qty: 1 }, { item: 'coal_ore', qty: 2 }] },
  { id: 'sm_mithril_bar', skill: 'Smithing', name: 'Mithril Bar', level: 40, xp: 30, interval: 2.0, outputItem: 'mithril_bar', outputQty: 1, inputs: [{ item: 'mithril_ore', qty: 1 }, { item: 'coal_ore', qty: 2 }] },
  { id: 'sm_mithril_plate', skill: 'Smithing', name: 'Mithril Platebody', level: 48, xp: 145, interval: 2.5, outputItem: 'mithril_platebody', outputQty: 1, inputs: [{ item: 'mithril_bar', qty: 5 }] },
  { id: 'sm_dawnsteel_bar', skill: 'Smithing', name: 'Dawnsteel Bar', level: 70, xp: 41, interval: 2.0, outputItem: 'dawnsteel_bar', outputQty: 1, inputs: [{ item: 'dawnsteel_ore', qty: 1 }, { item: 'coal_ore', qty: 2 }] },
  { id: 'sm_meteorite_bar', skill: 'Smithing', name: 'Meteorite Bar', level: 85, xp: 64, interval: 2.0, outputItem: 'meteorite_bar', outputQty: 1, inputs: [{ item: 'meteorite_ore', qty: 1 }, { item: 'coal_ore', qty: 3 }] },
  { id: 'sm_meteorite_boots', skill: 'Smithing', name: 'Meteorite Boots', level: 85, xp: 260, interval: 2.5, outputItem: 'meteorite_boots', outputQty: 1, inputs: [{ item: 'meteorite_bar', qty: 3 }] },
  { id: 'sm_infernal_pick', skill: 'Smithing', name: 'Infernal Pickaxe', level: 98, xp: 520, interval: 3.0, outputItem: 'infernal_pickaxe', outputQty: 1, inputs: [{ item: 'meteorite_bar', qty: 6 }] },

  // --- CRAFTING ---
  { id: 'cr_leather_gloves', skill: 'Crafting', name: 'Leather Gloves', level: 1, xp: 10, interval: 2.0, outputItem: 'leather_gloves', outputQty: 1, inputs: [{ item: 'leather', qty: 1 }] },
  { id: 'cr_vials', skill: 'Crafting', name: 'Pack of Vials', level: 8, xp: 22, interval: 2.0, outputItem: 'pack_of_vials', outputQty: 1, inputs: [{ item: 'molten_glass', qty: 2 }] },
  { id: 'cr_sapphire', skill: 'Crafting', name: 'Cut Sapphire', level: 20, xp: 35, interval: 2.0, outputItem: 'cut_sapphire', outputQty: 1, inputs: [{ item: 'uncut_sapphire', qty: 1 }] },
  { id: 'cr_emerald_amulet', skill: 'Crafting', name: 'Emerald Amulet', level: 45, xp: 85, interval: 2.5, outputItem: 'emerald_amulet', outputQty: 1, inputs: [{ item: 'uncut_emerald', qty: 1 }, { item: 'gold_bar', qty: 1 }] },
  { id: 'cr_diamond_ring', skill: 'Crafting', name: 'Diamond Ring', level: 70, xp: 155, interval: 2.5, outputItem: 'diamond_ring', outputQty: 1, inputs: [{ item: 'uncut_diamond', qty: 1 }, { item: 'gold_bar', qty: 1 }] },

  // --- FISHING ---
  { id: 'fish_shrimp', skill: 'Fishing', name: 'Shallow Shores (Shrimp)', level: 1, xp: 5, interval: 4.0, outputItem: 'raw_shrimp', outputQty: 1, inputs: [] },
  { id: 'fish_trout', skill: 'Fishing', name: 'River (Trout)', level: 20, xp: 18, interval: 6.0, outputItem: 'raw_trout', outputQty: 1, inputs: [] },
  { id: 'fish_lobster', skill: 'Fishing', name: 'Coast (Lobster)', level: 45, xp: 42, interval: 9.0, outputItem: 'raw_lobster', outputQty: 1, inputs: [] },
  { id: 'fish_swordfish', skill: 'Fishing', name: 'Open Sea (Swordfish)', level: 65, xp: 78, interval: 12.0, outputItem: 'raw_swordfish', outputQty: 1, inputs: [] },
  { id: 'fish_shark', skill: 'Fishing', name: 'Deep Trench (Shark)', level: 80, xp: 125, interval: 16.0, outputItem: 'raw_shark', outputQty: 1, inputs: [] },
  { id: 'fish_deep_blue', skill: 'Fishing', name: 'Deep Blue Pool (90% Manta / 10% Whale)', level: 98, xp: 240, interval: 26.0, outputItem: 'raw_manta_ray', outputQty: 1, directGp: 1197, inputs: [], note: '90% Raw Manta Ray (830 GP) + 10% Raw Whale (4500 GP)' },

  // --- COOKING ---
  { id: 'cook_shrimp', skill: 'Cooking', name: 'Cooked Shrimp', level: 1, xp: 8, interval: 2.5, outputItem: 'cooked_shrimp', outputQty: 1, inputs: [{ item: 'raw_shrimp', qty: 1 }] },
  { id: 'cook_sandwich', skill: 'Cooking', name: 'Giant Chicken Sandwich', level: 35, xp: 75, interval: 3.0, outputItem: 'giant_chicken_sandwich', outputQty: 1, inputs: [{ item: 'raw_giant_chicken', qty: 1 }, { item: 'bread', qty: 1 }] },
  { id: 'cook_lobster', skill: 'Cooking', name: 'Cooked Lobster', level: 45, xp: 55, interval: 3.0, outputItem: 'cooked_lobster', outputQty: 1, inputs: [{ item: 'raw_lobster', qty: 1 }] },
  { id: 'cook_manta', skill: 'Cooking', name: 'Cooked Manta Ray', level: 90, xp: 180, interval: 4.0, outputItem: 'cooked_manta_ray', outputQty: 1, inputs: [{ item: 'raw_manta_ray', qty: 1 }] },
  { id: 'cook_whale', skill: 'Cooking', name: 'Cooked Whale', level: 95, xp: 290, interval: 4.5, outputItem: 'cooked_whale', outputQty: 1, inputs: [{ item: 'raw_whale', qty: 1 }] },

  // --- THIEVING ---
  { id: 'th_peasant', skill: 'Thieving', name: 'Pickpocket Peasant', level: 1, xp: 12, interval: 3.0, directGp: 15, inputs: [], usesFood: true },
  { id: 'th_merchant', skill: 'Thieving', name: 'Pickpocket Merchant', level: 25, xp: 42, interval: 3.0, directGp: 75, inputs: [], usesFood: true },
  { id: 'th_chief', skill: 'Thieving', name: 'Thug Chief (Drops Key Half A)', level: 45, xp: 85, interval: 3.0, directGp: 195, inputs: [], usesFood: true },
  { id: 'th_chest', skill: 'Thieving', name: 'Locked Thug Chest', level: 55, xp: 110, interval: 2.8, directGp: 145, keyDirectGp: 420, inputs: [], usesFood: true, isThugChest: true },

  // --- HUNTING & BEASTCRAFTING ---
  { id: 'hunt_rabbit', skill: 'Hunting', name: 'Trapless Bushland Rabbit', level: 15, xp: 28, interval: 3.5, directGp: 85, inputs: [] },
  { id: 'hunt_bird', skill: 'Hunting', name: 'Bird Trap', level: 30, xp: 52, interval: 4.0, directGp: 140, outputItem: 'feathers', outputQty: 8, inputs: [] },
  { id: 'bc_feather_basket', skill: 'Beastcrafting', name: 'Feather Basket', level: 10, xp: 34, interval: 2.5, outputItem: 'feather_basket', outputQty: 1, inputs: [{ item: 'feathers', qty: 10 }, { item: 'sticks', qty: 2 }, { item: 'string', qty: 1 }] },

  // --- COMBAT LOOPS ---
  { id: 'cbt_golbin', skill: 'Attack', name: 'Golbin', level: 1, xp: 18, interval: 4.5, directGp: 24, inputs: [], usesFood: true, combatSkills: ['Attack', 'Strength', 'Defence', 'Hitpoints', 'Ranged', 'Magic', 'Prayer', 'Slayer'] },
  { id: 'cbt_mind_golbin', skill: 'Magic', name: 'Mind Golbin', level: 10, xp: 32, interval: 5.0, directGp: 45, inputs: [], usesFood: true, combatSkills: ['Attack', 'Strength', 'Defence', 'Hitpoints', 'Ranged', 'Magic', 'Prayer', 'Slayer'] },
  { id: 'cbt_giant_chicken', skill: 'Strength', name: 'Giant Chicken (Fast Dagger)', level: 20, xp: 48, interval: 3.2, directGp: 68, outputItem: 'raw_giant_chicken', outputQty: 1, inputs: [], usesFood: true, combatSkills: ['Attack', 'Strength', 'Defence', 'Hitpoints', 'Ranged', 'Magic', 'Prayer', 'Slayer'] },
  { id: 'cbt_golbin_dungeon', skill: 'Slayer', name: 'Golbin Dungeon Clear', level: 35, xp: 140, interval: 12.0, directGp: 280, inputs: [], usesFood: true, combatSkills: ['Attack', 'Strength', 'Defence', 'Hitpoints', 'Ranged', 'Magic', 'Prayer', 'Slayer'] },

  // --- ASTROLOGY (ALL 12 CONSTELLATIONS, 3.0s BASE STUDY) ---
  { id: 'ast_deedree', skill: 'Astrology', name: 'Deedree', level: 1, xp: 4, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Woodcutting', level: 8 }, { skill: 'Farming', level: 6 }] },
  { id: 'ast_terra', skill: 'Astrology', name: 'Terra', level: 10, xp: 7, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Mining', level: 8 }, { skill: 'Strength', level: 8 }] },
  { id: 'ast_ameria', skill: 'Astrology', name: 'Ameria', level: 25, xp: 10, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Fishing', level: 8 }, { skill: 'Firemaking', level: 8 }] },
  { id: 'ast_ceedyr', skill: 'Astrology', name: 'Ceedyr', level: 35, xp: 12, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Hunting', level: 8 }, { skill: 'Beastcrafting', level: 8 }] },
  { id: 'ast_iridan', skill: 'Astrology', name: 'Iridan', level: 45, xp: 15, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Smithing', level: 8 }, { skill: 'Attack', level: 8 }] },
  { id: 'ast_syllia', skill: 'Astrology', name: 'Syllia', level: 55, xp: 21, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Fletching', level: 8 }, { skill: 'Ranged', level: 8 }] },
  { id: 'ast_arachi', skill: 'Astrology', name: 'Arachi', level: 70, xp: 31, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Runecrafting', level: 8 }, { skill: 'Magic', level: 8 }] },
  { id: 'ast_hyden', skill: 'Astrology', name: 'Hyden', level: 80, xp: 35, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Crafting', level: 8 }, { skill: 'Prayer', level: 8 }] },
  { id: 'ast_vale', skill: 'Astrology', name: 'Vale', level: 85, xp: 39, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Cooking', level: 8 }, { skill: 'Hitpoints', level: 14 }] },
  { id: 'ast_ko', skill: 'Astrology', name: 'Ko', level: 90, xp: 42, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Agility', level: 8 }, { skill: 'Thieving', level: 8 }] },
  { id: 'ast_tellus', skill: 'Astrology', name: 'Tellus', level: 92, xp: 45, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Defence', level: 8 }, { skill: 'Slayer', level: 8 }] },
  { id: 'ast_qimican', skill: 'Astrology', name: 'Qimican', level: 95, xp: 47, interval: 3.0, inputs: [], secondaryAnyOf: [{ skill: 'Herblore', level: 8 }, { skill: 'Ranching', level: 6 }] },

  // --- OTHER SKILLS (FALLBACK ACTIONS) ---
  { id: 'fm_normal', skill: 'Firemaking', name: 'Burn Normal Logs', level: 1, xp: 14, interval: 2.0, directGp: 2, inputs: [{ item: 'normal_logs', qty: 1 }] },
  { id: 'fm_maple', skill: 'Firemaking', name: 'Burn Maple Logs', level: 55, xp: 68, interval: 2.5, directGp: 10, inputs: [{ item: 'maple_logs', qty: 1 }] },
  { id: 'fm_redwood', skill: 'Firemaking', name: 'Burn Redwood Logs', level: 90, xp: 165, interval: 3.0, directGp: 25, inputs: [{ item: 'redwood_logs', qty: 1 }] },
  { id: 'fl_shafts', skill: 'Fletching', name: 'Arrow Shafts', level: 1, xp: 12, interval: 2.0, outputItem: 'arrow_shafts', outputQty: 1, inputs: [{ item: 'normal_logs', qty: 1 }] },
  { id: 'fl_yew_bow', skill: 'Fletching', name: 'Yew Shortbow', level: 70, xp: 112, interval: 2.5, outputItem: 'shortbow', outputQty: 1, inputs: [{ item: 'yew_logs', qty: 1 }, { item: 'string', qty: 1 }] },
  { id: 'rc_air', skill: 'Runecrafting', name: 'Air Runes', level: 1, xp: 14, interval: 2.0, outputItem: 'air_rune', outputQty: 2, inputs: [{ item: 'rune_essence', qty: 1 }] },
  { id: 'rc_astral', skill: 'Runecrafting', name: 'Astral Runes', level: 60, xp: 78, interval: 2.2, outputItem: 'air_rune', outputQty: 6, inputs: [{ item: 'rune_essence', qty: 1 }] },
  { id: 'ag_1', skill: 'Agility', name: 'Timber Balance Beam', level: 1, xp: 16, interval: 3.5, directGp: 12, inputs: [] },
  { id: 'ag_50', skill: 'Agility', name: 'Cliffside Rope Course', level: 50, xp: 72, interval: 4.5, directGp: 65, inputs: [] },
  { id: 'hb_1', skill: 'Herblore', name: 'Minor Gathering Potion', level: 1, xp: 24, interval: 2.5, outputItem: 'minor_potion', outputQty: 1, inputs: [{ item: 'herb_leaf', qty: 1 }] },
  { id: 'farm_1', skill: 'Farming', name: 'Garum Herb Patch', level: 1, xp: 45, interval: 10.0, outputItem: 'herb_leaf', outputQty: 3, inputs: [] },
  { id: 'ranch_1', skill: 'Ranching', name: 'Pasture Enclosure Tending', level: 1, xp: 52, interval: 8.0, directGp: 110, inputs: [] },
];

// ============================================================================
// 4. STARTER PRESETS & DEFAULT STATE
// ============================================================================

const buildSkillMap = (overrides = {}, defaultLvl = 1) => {
  const map = {};
  SKILLS.forEach((s) => {
    const lvl = overrides[s.id] ?? defaultLvl;
    map[s.id] = { level: lvl, xp: levelToXp(lvl) };
  });
  return map;
};

const PRESETS = {
  early: {
    name: 'Early Game (Lv 1–20)',
    gp: 4200,
    masteryRank: 'None',
    thugChestKey: false,
    modifiers: { astroXp: 0, speedPct: 0, presPct: 0, doublePct: 0 },
    skills: buildSkillMap({
      Woodcutting: 14, Mining: 16, Fishing: 12, Smithing: 15, Crafting: 10,
      Cooking: 12, Thieving: 10, Attack: 12, Strength: 12, Defence: 10, Hitpoints: 15,
    }, 1),
    bank: {
      normal_logs: 240, oak_logs: 120, copper_ore: 320, copper_bar: 65,
      iron_ore: 180, iron_bar: 40, raw_shrimp: 250, cooked_shrimp: 180,
      feathers: 420, glow_spores: 14, bucket_of_sand: 150,
    },
  },
  mid: {
    name: 'Mid-Game Act 1/2 (Lv 50–70)',
    gp: 185000,
    masteryRank: 'Journeyman',
    thugChestKey: true,
    modifiers: { astroXp: 8, speedPct: 12, presPct: 15, doublePct: 10 },
    skills: buildSkillMap({
      Woodcutting: 62, Mining: 68, Fishing: 58, Thieving: 60, Farming: 52,
      Ranching: 50, Hunting: 45, Agility: 54, Astrology: 55,
      Smithing: 65, Crafting: 56, Fletching: 52, Runecrafting: 50,
      Beastcrafting: 48, Cooking: 60, Herblore: 50, Firemaking: 58,
      Attack: 60, Strength: 64, Defence: 58, Hitpoints: 65, Ranged: 55, Magic: 58, Prayer: 50, Slayer: 52,
    }, 50),
    bank: {
      normal_logs: 450, oak_logs: 310, yew_logs: 180, copper_bar: 120,
      iron_ore: 850, iron_bar: 220, coal_ore: 1600, mithril_ore: 640, mithril_bar: 190,
      raw_lobster: 900, cooked_lobster: 620, uncut_emerald: 110, uncut_sapphire: 240,
      feathers: 1800, glow_spores: 65, raw_giant_chicken: 220,
    },
  },
  late: {
    name: 'Late EA (Lv 80–99)',
    gp: 2450000,
    masteryRank: 'Veteran',
    thugChestKey: true,
    modifiers: { astroXp: 15, speedPct: 22, presPct: 35, doublePct: 25 },
    skills: buildSkillMap({
      Woodcutting: 92, Mining: 94, Fishing: 98, Thieving: 90, Farming: 85,
      Ranching: 84, Hunting: 82, Agility: 88, Astrology: 90,
      Smithing: 92, Crafting: 86, Fletching: 85, Runecrafting: 84,
      Beastcrafting: 82, Cooking: 95, Herblore: 85, Firemaking: 90,
      Attack: 90, Strength: 94, Defence: 90, Hitpoints: 95, Ranged: 88, Magic: 92, Prayer: 85, Slayer: 88,
    }, 85),
    bank: {
      normal_logs: 800, oak_logs: 500, redwood_logs: 1400, coal_ore: 4200,
      dawnsteel_ore: 950, meteorite_ore: 620, meteorite_bar: 140,
      raw_manta_ray: 750, raw_whale: 145, cooked_manta_ray: 820,
      uncut_diamond: 160, feathers: 5200, glow_spores: 180,
    },
  },
};

export { SKILLS, SKILL_LOOKUP, DEFAULT_ITEMS, DEFAULT_ACTIONS, buildSkillMap, PRESETS };
