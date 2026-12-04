import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Sparkles, Coins, Clock, Shield, Database,
  AlertTriangle, CheckCircle2, Lock, Unlock, Download, Upload,
  TrendingUp, Layers, Zap, Plus, Copy,
  Menu, X, Info, Package, RefreshCw,
  Loader2, Search
} from 'lucide-react';
import { useMelvorLiveSync } from './hooks/useMelvorLiveSync';

// ============================================================================
// 1. EXACT MELVOR IDLE 2 MATH ENGINE (XP TABLE, 60HZ TICKS, PRESERVATION)
// ============================================================================

const MAX_LEVEL = 120;
const PET_DENOMINATOR = 13034431; // Exact Lv 99 XP

/**
 * Exact RuneScape / Melvor cumulative XP table for levels 1..120.
 * Lv 1 = 0, Lv 92 = 6,517,253, Lv 99 = 13,034,431, Lv 120 = 104,273,167.
 */
const XP_TABLE = (() => {
  const table = [0, 0]; // index 0 unused, index 1 = 0
  let points = 0;
  for (let lvl = 1; lvl < MAX_LEVEL; lvl++) {
    points += Math.floor(lvl + 300 * Math.pow(2, lvl / 7));
    table[lvl + 1] = Math.floor(points / 4);
  }
  return table;
})();

const levelToXp = (level) => {
  const clamped = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
  return XP_TABLE[clamped];
};

const xpToLevel = (xp) => {
  const val = Math.max(0, Math.floor(Number(xp) || 0));
  let low = 1;
  let high = MAX_LEVEL;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (XP_TABLE[mid] <= val) low = mid;
    else high = mid - 1;
  }
  return low;
};

/** 60Hz physics tick quantization (Melvor Idle 2 Game.PropagateTick) */
const quantizeInterval = (seconds) => {
  const safe = Math.max(0.1, Number(seconds) || 1);
  return Math.max(1, Math.round(safe * 60)) / 60;
};

/** Pet drop probability over a given XP gain */
const calcPetChance = (xpGained) => {
  if (!xpGained || xpGained <= 0) return 0;
  return (1 - Math.pow(1 - 1 / PET_DENOMINATOR, xpGained)) * 100;
};

// Formatting helpers
const fmtNum = (n, decimals = 1) => {
  if (n === null || n === undefined || Number.isNaN(n)) return '0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(decimals)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(decimals)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(decimals)}k`;
  return `${sign}${Math.round(abs).toLocaleString()}`;
};

const fmtExact = (n) => Math.round(Number(n) || 0).toLocaleString();

const fmtTime = (hours) => {
  if (!Number.isFinite(hours) || hours <= 0) return '0m';
  const totalSec = Math.round(hours * 3600);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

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

const MASTERY_GUILD_RANKS = {
  None: { label: 'None', xpBonus: 0, presBonus: 0, doubleBonus: 0, desc: 'No guild bonuses' },
  Apprentice: { label: 'Apprentice', xpBonus: 10, presBonus: 0, doubleBonus: 0, desc: '+10% Skill XP' },
  Journeyman: { label: 'Journeyman', xpBonus: 10, presBonus: 5, doubleBonus: 5, desc: '+10% XP, +5% Pres/Double' },
  Veteran: { label: 'Veteran', xpBonus: 10, presBonus: 10, doubleBonus: 10, desc: '+10% XP, +10% Pres/Double, 2nd Utility' },
};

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

const STORAGE_KEY = 'mi2_optimizer_state_v1';

const buildInitialState = (presetKey = 'mid') => {
  const p = PRESETS[presetKey];
  return {
    presetKey,
    gp: p.gp,
    masteryRank: p.masteryRank,
    thugChestKey: p.thugChestKey,
    modifiers: { ...p.modifiers },
    skills: JSON.parse(JSON.stringify(p.skills)),
    bank: { ...p.bank },
    keepList: {},
    keepListVersion: 1,
    customActions: [],
  };
};

// ============================================================================
// 5. DEPENDENCY & PRODUCTION CHAIN SOLVER
// ============================================================================

function getEffectiveModifiers(state, localMods = null) {
  const rank = MASTERY_GUILD_RANKS[state.masteryRank] || MASTERY_GUILD_RANKS.None;
  const mods = localMods || state.modifiers;
  const xpMult = 1 + (rank.xpBonus + (Number(mods.astroXp) || 0)) / 100;
  const speedPct = Math.min(75, Math.max(0, Number(mods.speedPct) || 0));
  const pres = Math.min(0.80, Math.max(0, (rank.presBonus + (Number(mods.presPct) || 0)) / 100));
  const dbl = Math.max(0, (rank.doubleBonus + (Number(mods.doublePct) || 0)) / 100);
  return { xpMult, speedPct, pres, dbl };
}

function getActionInterval(action, speedPct) {
  // Unpacked live actions already include character speed/HP modifiers
  if (action.rawId) return quantizeInterval(action.interval);
  return quantizeInterval(action.interval * (1 - speedPct / 100));
}

function getActionDirectGp(action, items, thugChestKey) {
  if (action.isThugChest && thugChestKey && action.keyDirectGp) {
    return action.keyDirectGp;
  }
  if (action.directGp) return action.directGp;
  if (action.outputItem && items[action.outputItem]) {
    return (items[action.outputItem].sell || 0) * (action.outputQty || 1);
  }
  return 0;
}

/**
 * Recursively computes time (seconds), shop cost (GP), and raw materials needed
 * to produce `qtyNeeded` units of `itemId`, accounting for compounding preservation & doubling.
 */
function resolveItemProduction(itemId, qtyNeeded, allActions, items, mods, visited = new Set()) {
  if (qtyNeeded <= 0) return { timeSec: 0, shopCost: 0, rawMaterials: {}, steps: [] };
  const item = items[itemId];
  if (visited.has(itemId)) {
    return {
      timeSec: 0,
      shopCost: (item?.shopCost || item?.sell || 0) * qtyNeeded,
      rawMaterials: { [itemId]: qtyNeeded },
      steps: [],
    };
  }
  const producer = allActions.find((a) => a.outputItem === itemId && !a.isThugChest);
  if (!producer) {
    return {
      timeSec: 0,
      shopCost: (item?.shopCost || 0) * qtyNeeded,
      rawMaterials: { [itemId]: qtyNeeded },
      steps: [],
    };
  }

  const nextVisited = new Set(visited);
  nextVisited.add(itemId);

  const dblMult = producer.rawId ? 1 : 1 + mods.dbl;
  const outputPerAction = (producer.outputQty || 1) * dblMult;
  const actionsNeeded = qtyNeeded / outputPerAction;
  const interval = getActionInterval(producer, mods.speedPct);
  let totalTime = actionsNeeded * interval;
  let totalShopCost = 0;
  const rawMaterials = {};
  const steps = [{ action: producer, actionsNeeded, timeSec: totalTime }];

  if (!producer.inputs || producer.inputs.length === 0) {
    rawMaterials[itemId] = (rawMaterials[itemId] || 0) + qtyNeeded;
  } else {
    for (const inp of producer.inputs) {
      const consumedInputQty = actionsNeeded * inp.qty * (1 - mods.pres);
      const sub = resolveItemProduction(inp.item, consumedInputQty, allActions, items, mods, nextVisited);
      totalTime += sub.timeSec;
      totalShopCost += sub.shopCost;
      Object.entries(sub.rawMaterials).forEach(([k, v]) => {
        rawMaterials[k] = (rawMaterials[k] || 0) + v;
      });
      steps.push(...sub.steps);
    }
  }

  return { timeSec: totalTime, shopCost: totalShopCost, rawMaterials, steps };
}

/**
 * Evaluates a single action for both Pure Skill XP/hr and Self-Sufficient End-to-End XP/hr & GP/hr.
 * Prefers pre-computed melvor2sim rates (liveXpHr / liveGpHr) when available so modifiers aren't double-counted.
 */
function evaluateAction(action, allActions, items, mods, thugChestKey) {
  const interval = getActionInterval(action, mods.speedPct);
  const isLive = Boolean(action.rawId);
  const xpPerAction = isLive ? action.xp : action.xp * mods.xpMult;
  const pureXpHr = (xpPerAction / interval) * 3600;

  let upstreamTimePerAction = 0;
  let shopCostPerAction = 0;
  const rawPerAction = {};

  if (action.inputs && action.inputs.length > 0) {
    for (const inp of action.inputs) {
      const consumedQty = inp.qty * (1 - mods.pres);
      const sub = resolveItemProduction(inp.item, consumedQty, allActions, items, mods, new Set([action.outputItem]));
      upstreamTimePerAction += sub.timeSec;
      shopCostPerAction += sub.shopCost;
      Object.entries(sub.rawMaterials).forEach(([k, v]) => {
        rawPerAction[k] = (rawPerAction[k] || 0) + v;
      });
    }
  }

  const totalCycleSec = interval + upstreamTimePerAction;
  const fallbackSelfXpHr = (xpPerAction / totalCycleSec) * 3600;
  const selfSufficientXpHr = typeof action.liveXpHr === 'number' ? action.liveXpHr : fallbackSelfXpHr;

  const baseGp = getActionDirectGp(action, items, thugChestKey);
  const grossGpPerAction = action.directGp || isLive ? baseGp : baseGp * (1 + mods.dbl);
  const netGpPerAction = grossGpPerAction - shopCostPerAction;
  const fallbackNetGpHr = (netGpPerAction / totalCycleSec) * 3600;
  const netGpHr = typeof action.liveGpHr === 'number'
    ? action.liveGpHr
    : isLive
    ? 0
    : fallbackNetGpHr;

  return {
    action,
    interval,
    xpPerAction,
    pureXpHr,
    selfSufficientXpHr,
    upstreamTimePerAction,
    totalCycleSec,
    shopCostPerAction,
    netGpPerAction,
    netGpHr,
    rawPerAction,
  };
}

// ============================================================================
// 6. MAIN APPLICATION COMPONENT
// ============================================================================

export default function App() {
  const [state, setState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage errors
    }
    return buildInitialState('mid');
  });

  const [activeTab, setActiveTab] = useState('leveling');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [liveSyncEnabled, setLiveSyncEnabled] = useState(true);

  const [liveCatalog, setLiveCatalog] = useState({
    character: '',
    items: null,
    actions: null,
    bonusesBySkill: {},
    masteryRanks: {},
    safety: null,
    warnings: [],
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  const showToast = useCallback((msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  // Apply full live save snapshots without wiping targets or keep-list settings.
  const handleLiveProfile = useCallback((incoming) => {
    if (!incoming) return;

    if (incoming.items || incoming.actions || incoming.bonusesBySkill) {
      setLiveCatalog((prev) => ({
        character: incoming.character || prev.character,
        items: incoming.items || prev.items,
        actions: incoming.actions || prev.actions,
        bonusesBySkill: incoming.bonusesBySkill || prev.bonusesBySkill,
        masteryRanks: incoming.masteryRanks || prev.masteryRanks,
        safety: incoming.safety || prev.safety,
        warnings: incoming.warnings || [],
      }));
    }

    setState((prev) => {
      let changed = false;
      const next = { ...prev };

      if (typeof incoming.gp === 'number' && !Number.isNaN(incoming.gp)) {
        next.gp = incoming.gp;
        changed = true;
      }

      if (incoming.levels && typeof incoming.levels === 'object') {
        let skillsChanged = false;
        const nextSkills = { ...prev.skills };

        Object.entries(incoming.levels).forEach(([rawKey, val]) => {
          const matchedId = SKILL_LOOKUP[rawKey.toLowerCase()];
          if (!matchedId) return;

          if (typeof val === 'number' && !Number.isNaN(val)) {
            const clamped = Math.max(1, Math.min(MAX_LEVEL, Math.floor(val)));
            nextSkills[matchedId] = { level: clamped, xp: levelToXp(clamped) };
            skillsChanged = true;
          } else if (val && typeof val === 'object') {
            const rawXp = typeof val.xp === 'number' && !Number.isNaN(val.xp)
              ? Math.max(0, Math.floor(val.xp))
              : null;
            const rawLvl = typeof val.level === 'number' && !Number.isNaN(val.level)
              ? Math.max(1, Math.min(MAX_LEVEL, Math.floor(val.level)))
              : rawXp !== null
              ? xpToLevel(rawXp)
              : null;

            if (rawLvl !== null) {
              nextSkills[matchedId] = {
                level: rawLvl,
                xp: rawXp !== null ? rawXp : levelToXp(rawLvl),
              };
              skillsChanged = true;
            }
          }
        });

        if (skillsChanged) {
          next.skills = nextSkills;
          changed = true;
        }
      }

      if (incoming.bank && typeof incoming.bank === 'object') {
        const nextBank = Object.fromEntries(
          Object.entries(incoming.bank)
            .filter(([, qty]) => typeof qty === 'number' && Number.isFinite(qty))
            .map(([itemId, qty]) => [itemId, Math.max(0, Math.floor(qty))])
        );
        const bankChanged = Object.keys(prev.bank).length !== Object.keys(nextBank).length
          || Object.entries(nextBank).some(([itemId, qty]) => prev.bank[itemId] !== qty);

        if (bankChanged) {
          next.bank = nextBank;
          changed = true;
        }
      }

      return changed ? next : prev;
    });
  }, []);

  const liveSync = useMelvorLiveSync({
    onProfileUpdate: handleLiveProfile,
    enabled: liveSyncEnabled,
  });

  const activeItems = useMemo(
    () => (liveCatalog.items ? { ...DEFAULT_ITEMS, ...liveCatalog.items } : DEFAULT_ITEMS),
    [liveCatalog.items]
  );

  const allActions = useMemo(
    () => [...(liveCatalog.actions || DEFAULT_ACTIONS), ...(state.customActions || [])],
    [liveCatalog.actions, state.customActions]
  );

  const totalLevel = useMemo(
    () => Object.values(state.skills).reduce((acc, s) => acc + (s.level || 1), 0),
    [state.skills]
  );

  const activeBonusCount = useMemo(
    () =>
      Object.values(liveCatalog.bonusesBySkill || {}).reduce(
        (acc, entry) => acc + (entry?.sources?.length || 0),
        0
      ),
    [liveCatalog.bonusesBySkill]
  );

  const applyPreset = (key) => {
    setState(buildInitialState(key));
    showToast(`Loaded preset: ${PRESETS[key].name}`);
  };

  const handleExportJson = () => {
    const str = JSON.stringify(state, null, 2);
    setJsonInput(str);
    setShowJsonModal(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonInput);
      if (!parsed.skills || !parsed.bank) {
        showToast('Invalid JSON: missing skills or bank object.', 'error');
        return;
      }
      setState(parsed);
      setShowJsonModal(false);
      showToast('Profile & data imported successfully!');
    } catch {
      showToast('Failed to parse JSON. Check syntax.', 'error');
    }
  };

  const navItems = [
    { id: 'leveling', label: 'Skill Leveling', icon: TrendingUp },
    { id: 'gold', label: 'Gold Optimizer', icon: Coins },
    { id: 'afk', label: 'Offline / AFK', icon: Clock },
    { id: 'roi', label: 'ROI & Combat', icon: Shield },
    { id: 'profile', label: 'Profile & Bank', icon: Database },
  ];

  const syncTooltip = liveSync.error
    ? `Sync error: ${liveSync.error}`
    : liveSync.decoderMode === 'builtin-inspector'
    ? 'Watching saves with the built-in profile reader'
    : liveSync.decoderMode
    ? `Live sync active (${liveSync.decoderMode})`
    : 'Toggle live save sync';

  const isDynamicLive = liveSyncEnabled && liveSync.status === 'connected' && Boolean(liveCatalog.actions);

  return (
    <div className="app-shell min-h-screen bg-[#0b0f17] text-slate-100 flex flex-col font-sans selection:bg-amber-500/30">
      {/* Persistent Top Status Bar */}
      <header className="sticky top-0 z-30 bg-[#131a26]/95 backdrop-blur border-b border-slate-800/80 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg bg-slate-800/80 text-slate-300 hover:text-white"
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <Sparkles size={19} className="text-slate-950" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white flex items-center gap-2">
                <span className="font-serif">Idle Atlas</span>
                {liveCatalog.character ? (
                  <span className="hidden sm:inline-block text-[10px] tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {liveCatalog.character}
                  </span>
                ) : (
                  <span className="hidden sm:inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    EA v0.2
                  </span>
                )}
              </h1>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                {isDynamicLive
                  ? `Dynamic Engine • ${liveCatalog.actions.length.toLocaleString()} Unpacked Actions • ${activeBonusCount} Active Bonuses`
                  : 'Melvor Idle 2 companion • progression, bank & combat planning'}
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 sm:gap-3">
            {/* Live Save Sync Pill */}
            <div
              title={syncTooltip}
              className="flex items-center gap-2 text-xs bg-[#0b0f17] border border-slate-700/90 px-2.5 py-1.5 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setLiveSyncEnabled((prev) => !prev)}
                className="flex items-center gap-1.5 text-slate-200 hover:text-white transition"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    !liveSyncEnabled
                      ? 'bg-slate-500'
                      : liveSync.status === 'connected'
                      ? 'bg-emerald-400 animate-pulse'
                      : liveSync.status === 'error'
                      ? 'bg-rose-400'
                      : 'bg-amber-400'
                  }`}
                />
                <span className="font-medium">
                  {!liveSyncEnabled
                    ? 'Sync Paused'
                    : liveSync.status === 'connected'
                    ? 'Live Sync'
                    : liveSync.status === 'error'
                    ? 'Sync Error'
                    : 'Connecting'}
                </span>
              </button>

              {liveSyncEnabled && liveSync.saves.length > 0 && (
                <select
                  value={liveSync.selectedSaveId}
                  onChange={(e) => liveSync.setSelectedSaveId(e.target.value)}
                  className="bg-[#131a26] text-slate-200 rounded px-1.5 py-0.5 border border-slate-700 focus:outline-none focus:border-amber-500 max-w-[160px] truncate"
                >
                  {liveSync.saves.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fileName}
                    </option>
                  ))}
                </select>
              )}

              {liveSyncEnabled && (
                <button
                  type="button"
                  onClick={liveSync.syncNow}
                  className="text-amber-400 hover:text-amber-300 flex items-center gap-1"
                  title="Force refresh save file now"
                >
                  <RefreshCw size={12} />
                </button>
              )}

              {liveSyncEnabled && liveSync.lastSyncedAt && (
                <span className="hidden md:inline text-[11px] text-slate-400">
                  {liveSync.lastSyncedAt.toLocaleTimeString()}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-slate-800 text-xs">
              <div className="flex items-center gap-1.5">
                <Layers size={14} className="text-sky-400" />
                <span className="text-slate-400">Total:</span>
                <span className="font-bold text-white">{totalLevel}</span>
              </div>
              <span className="text-slate-700">|</span>
              <div className="flex items-center gap-1.5">
                <Coins size={14} className="text-amber-400" />
                <span className="font-bold text-amber-300">{fmtNum(state.gp)} GP</span>
              </div>
            </div>

            <select
              value={state.presetKey}
              onChange={(e) => applyPreset(e.target.value)}
              className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              title="Switch starter preset"
            >
              {Object.entries(PRESETS).map(([k, p]) => (
                <option key={k} value={k}>{p.name}</option>
              ))}
            </select>

            <button
              onClick={handleExportJson}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 transition"
            >
              <Download size={14} />
              <span className="hidden sm:inline">Save / Load JSON</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex flex-col lg:flex-row">
        {/* Sidebar Navigation */}
        <aside
          className={`${
            mobileMenuOpen ? 'block' : 'hidden'
          } lg:block w-full lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-[#0e141f] p-3`}
        >
          <nav className="flex flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition text-left ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <Icon size={17} className={active ? 'text-amber-400' : 'text-slate-500'} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Engine / Modifiers Summary */}
          <div className="mt-6 p-3.5 rounded-xl bg-[#131a26] border border-slate-800/90 text-xs space-y-2">
            <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              {isDynamicLive ? 'Dynamic Live Engine' : 'Fallback Modifiers'}
            </div>
            {isDynamicLive ? (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-400">Unpacked Actions</span>
                  <span className="text-emerald-300 font-semibold">{liveCatalog.actions.length.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Catalog Items</span>
                  <span className="text-sky-300 font-semibold">{Object.keys(activeItems).length.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Active Bonuses</span>
                  <span className="text-amber-300 font-semibold">{activeBonusCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Bank Stacks</span>
                  <span className="text-purple-300 font-semibold">
                    {Object.values(state.bank).filter((q) => q > 0).length}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 pt-1 leading-relaxed">
                  Reading Astrology nodes, Shop gear, Toolbelts & Mastery from the selected save.
                </p>
              </>
            ) : (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-400">Mastery Guild</span>
                  <span className="text-amber-300 font-semibold">{state.masteryRank}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Astrology XP</span>
                  <span className="text-sky-300 font-semibold">+{state.modifiers.astroXp}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Speed Reduction</span>
                  <span className="text-emerald-300 font-semibold">-{state.modifiers.speedPct}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Preservation</span>
                  <span className="text-purple-300 font-semibold">
                    {Math.min(80, state.modifiers.presPct + MASTERY_GUILD_RANKS[state.masteryRank].presBonus)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Doubling</span>
                  <span className="text-cyan-300 font-semibold">
                    {state.modifiers.doublePct + MASTERY_GUILD_RANKS[state.masteryRank].doubleBonus}%
                  </span>
                </div>
              </>
            )}
          </div>
        </aside>

        {/* Active Workspace */}
        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
          {activeTab === 'leveling' && (
            <SkillLevelingWorkspace
              state={state}
              setState={setState}
              allActions={allActions}
              items={activeItems}
              liveCatalog={liveCatalog}
              liveSync={liveSync}
              liveSyncEnabled={liveSyncEnabled}
            />
          )}
          {activeTab === 'gold' && (
            <GoldOptimizerWorkspace
              state={state}
              setState={setState}
              allActions={allActions}
              items={activeItems}
            />
          )}
          {activeTab === 'afk' && (
            <AfkPlannerWorkspace
              state={state}
              allActions={allActions}
              items={activeItems}
            />
          )}
          {activeTab === 'roi' && (
            <RoiCombatWorkspace state={state} liveCatalog={liveCatalog} fetchSafety={liveSync.fetchSafety} />
          )}
          {activeTab === 'profile' && (
            <ProfileBankWorkspace
              state={state}
              setState={setState}
              allActions={allActions}
              items={activeItems}
              liveCatalog={liveCatalog}
              showToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-xl border text-sm font-medium flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
              : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toast.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          {toast.msg}
        </div>
      )}

      {/* Save / Load JSON Modal */}
      {showJsonModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131a26] border border-slate-700 rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Database size={18} className="text-amber-400" />
                Save / Load Optimizer State (JSON)
              </h3>
              <button onClick={() => setShowJsonModal(false)} className="text-slate-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Copy this JSON to back up your profile, bank, and custom recipes, or paste a saved JSON below to restore it.
            </p>
            <textarea
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              rows={12}
              className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(jsonInput);
                  showToast('Copied JSON to clipboard!');
                }}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <Copy size={14} /> Copy
              </button>
              <button
                onClick={handleImportJson}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 flex items-center gap-1.5"
              >
                <Upload size={14} /> Import & Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 1: SKILL LEVELING OPTIMIZER
// ============================================================================

function StageAllocationCard({ title, stages, totalHours, note, warning, future = false }) {
  if (!stages?.length) return null;
  const colors = ['bg-sky-500', 'bg-indigo-500', 'bg-emerald-500', 'bg-amber-500', 'bg-purple-500', 'bg-rose-500'];
  const hasRepeatedAction = stages.some((stage, index) =>
    stages.slice(0, index).some((previous) => previous.actionName === stage.actionName)
  );
  const materialTotals = Object.values(stages.reduce((totals, stage) => {
    for (const resource of stage.resources || []) {
      const total = totals[resource.name] || { name: resource.name, required: 0, inBank: 0, boughtFromShop: 0, fromPassive: 0 };
      total.required += Number(resource.required) || 0;
      total.inBank = Math.max(total.inBank, Number(resource.inBank) || 0);
      total.boughtFromShop += Number(resource.boughtFromShop) || 0;
      total.fromPassive += Number(resource.fromPassive) || 0;
      totals[resource.name] = total;
    }
    return totals;
  }, {})).sort((a, b) => b.required - a.required);
  const totalShopGpSpent = stages.reduce((total, stage) => total + (Number(stage.shopGpSpent) || 0), 0);

  return (
    <section className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <h3 className="font-semibold text-slate-200">{title}</h3>
        <span className="text-slate-400">{stages.length} stage(s) · {fmtTime(totalHours)}</span>
      </div>
      {note && <p className="text-[11px] text-slate-400 leading-relaxed">{note}</p>}
      {hasRepeatedAction && (
        <p className="text-[11px] text-slate-400 leading-relaxed">
          An action can return in a later level range after a different method is faster in between.
        </p>
      )}
      {warning && (
        <p className="text-[11px] text-amber-200">
          Route stops at level {stages.at(-1)?.toLvl ?? 'current'}: {warning}
        </p>
      )}
      <div className="w-full h-3 rounded-full overflow-hidden bg-[#0b0f17] flex" aria-hidden="true">
        {stages.map((stage, index) => (
          <div
            key={`${stage.fromLvl}-${stage.toLvl}-${index}`}
            style={{ width: `${totalHours > 0 ? (stage.hours / totalHours) * 100 : 0}%` }}
            className={`${colors[index % colors.length]} h-full`}
            title={`${stage.actionName}: ${fmtTime(stage.hours)}`}
          />
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-2 pr-3">Stage</th>
              <th className="py-2 pr-3">Optimal Action & Resources</th>
              <th className="py-2 pr-3 text-right">XP</th>
              <th className="py-2 pr-3 text-right">Actions</th>
              <th className="py-2 pr-3 text-right">XP/hr</th>
              <th className="py-2 text-right">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {stages.map((stage, index) => (
              <tr key={`${stage.fromLvl}-${stage.toLvl}-${index}`} className="hover:bg-slate-800/30 align-top">
                <td className="py-2.5 pr-3 font-medium text-slate-300 whitespace-nowrap">
                  <span className={`inline-block w-2 h-2 rounded-full mr-2 ${colors[index % colors.length]}`} />
                  Lv {stage.fromLvl} → {stage.toLvl}
                </td>
                <td className="py-2.5 pr-3 font-semibold text-white min-w-64">
                  <div>{stage.actionName}</div>
                  {stage.chain?.length > 0 && (
                    <div className="text-[11px] font-normal text-slate-400 mt-0.5">
                      {stage.chain
                        .map((entry) => `${entry.count ? `${fmtExact(entry.count)}× ` : ''}${entry.name}`)
                        .join(' → ')}
                    </div>
                  )}
                  {future && stage.chain?.filter((entry) => entry.requirements?.length > 0).map((entry) => (
                    <div key={`${entry.name}-requirements`} className="mt-1 text-[10px] font-normal text-amber-200">
                      {entry.name} requires: {entry.requirements.join(', ')}.
                    </div>
                  ))}
                  {stage.resources?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 font-normal">
                      {stage.resources.map((resource) => {
                        const shopQty = resource.boughtFromShop || 0;
                        const passiveQty = resource.fromPassive || 0;
                        const stillNeeded = Math.max(0, resource.shortfall - shopQty - passiveQty);
                        const sourceTitle = [
                          shopQty > 0 ? `buys ${fmtExact(shopQty)} from the Shop` : '',
                          passiveQty > 0 ? `gets ${fmtExact(passiveQty)} from passive sources` : '',
                        ].filter(Boolean).join('; ');
                        return (
                          <span
                            key={resource.name}
                            title={`${fmtExact(resource.inBank)} in the save bank; ${fmtExact(resource.required)} required for this stage${resource.plannedFromBank > 0 ? `; planner allocates ${fmtExact(resource.plannedFromBank)} from bank stock` : ''}${sourceTitle}`}
                            className={`rounded border px-1.5 py-1 text-[10px] ${
                              stillNeeded > 0
                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                            }`}
                          >
                            {resource.name} {fmtExact(resource.inBank)} / {fmtExact(resource.required)}
                            {resource.plannedFromBank > 0 && ` · uses ${fmtExact(resource.plannedFromBank)} banked`}
                            {shopQty > 0 && ` · buy ${fmtExact(shopQty)} from Shop`}
                            {passiveQty > 0 && ` · passive ${fmtExact(passiveQty)}`}
                            {stillNeeded > 0 && ` · need ${fmtExact(stillNeeded)}`}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {stage.passiveSources?.map((source) => (
                    <div key={`${source.item}-${source.source}`} className="mt-1 text-[10px] font-normal text-amber-200">
                      Future source: {source.source} produces {source.item}. Unlock first: {source.requirements.join(', ')}.
                    </div>
                  ))}
                  {future && stage.requires?.length > 0 && (
                    <div className="mt-1 text-[10px] font-normal text-amber-200">
                      Unlock first: {stage.requires.join(', ')}
                    </div>
                  )}
                  {stage.note && (
                    <div className="text-[11px] font-normal text-amber-300/80 mt-0.5">{stage.note}</div>
                  )}
                </td>
                <td className="py-2.5 pr-3 text-right text-sky-300">{fmtNum(stage.xp)}</td>
                <td className="py-2.5 pr-3 text-right text-slate-300">{fmtExact(stage.actions)}</td>
                <td className="py-2.5 pr-3 text-right text-emerald-400 whitespace-nowrap">{fmtNum(stage.xpHr)}/hr</td>
                <td className="py-2.5 text-right font-semibold text-amber-300 whitespace-nowrap">{fmtTime(stage.hours)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {materialTotals.length > 0 && (
        <div className="border-t border-slate-800 pt-3 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-xs font-semibold text-slate-200">Materials needed across all stages</h4>
            {totalShopGpSpent > 0 && (
              <span className="text-[11px] text-amber-200">Estimated shop spend: {fmtExact(totalShopGpSpent)} GP</span>
            )}
          </div>
          <p className="text-[10px] text-slate-400">Quantities are summed across the full route; save bank stock is shown once.</p>
          <div className="max-h-56 overflow-auto">
            <table className="w-full text-xs text-left">
              <thead className="sticky top-0 bg-[#131a26] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-1.5 pr-3">Material</th>
                  <th className="py-1.5 px-3 text-right">Required total</th>
                  <th className="py-1.5 px-3 text-right">In bank</th>
                  <th className="py-1.5 px-3 text-right">Passive</th>
                  <th className="py-1.5 pl-3 text-right">Shop bought</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {materialTotals.map((resource) => (
                  <tr key={resource.name}>
                    <td className="py-1.5 pr-3 text-slate-200">{resource.name}</td>
                    <td className="py-1.5 px-3 text-right font-medium text-slate-200">{fmtExact(resource.required)}</td>
                    <td className="py-1.5 px-3 text-right text-slate-300">{fmtExact(resource.inBank)}</td>
                    <td className="py-1.5 px-3 text-right text-slate-300">{fmtExact(resource.fromPassive)}</td>
                    <td className="py-1.5 pl-3 text-right text-slate-300">{fmtExact(resource.boughtFromShop)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function SkillLevelingWorkspace({
  state,
  setState,
  allActions,
  items = DEFAULT_ITEMS,
  liveCatalog,
  liveSync,
  liveSyncEnabled,
}) {
  const [selectedSkill, setSelectedSkill] = useState('Woodcutting');
  const [targetLevel, setTargetLevel] = useState(80);
  const [mode, setMode] = useState('bank_first');
  const [livePlan, setLivePlan] = useState(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState(null);

  const currentSkill = useMemo(
    () => state.skills[selectedSkill] || { level: 1, xp: 0 },
    [state.skills, selectedSkill]
  );
  const {
    status: liveSyncStatus,
    selectedSaveId,
    lastSyncedAt,
    fetchPlan: fetchLivePlan,
  } = liveSync;
  const mods = useMemo(() => getEffectiveModifiers(state), [state]);

  useEffect(() => {
    if (!liveSyncEnabled || liveSyncStatus !== 'connected' || !fetchLivePlan) {
      return;
    }
    if (targetLevel <= (currentSkill.level || 1)) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setPlanLoading(true);
      setPlanError(null);
      try {
        const res = await fetchLivePlan({
          skill: selectedSkill,
          target: targetLevel,
          mode,
        });
        if (res?.availablePlan && !res.availablePlan.ok) {
          throw new Error(res.availablePlan.error || 'The live planner could not build this route.');
        }
        if (!cancelled) setLivePlan(res);
      } catch (err) {
        if (!cancelled) {
          setPlanError(err.message);
          setLivePlan(null);
        }
      } finally {
        if (!cancelled) setPlanLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    liveSyncEnabled,
    liveSyncStatus,
    selectedSaveId,
    lastSyncedAt,
    fetchLivePlan,
    selectedSkill,
    targetLevel,
    mode,
    currentSkill.level,
  ]);

  const hasLivePlan = Boolean(
    livePlan
    && livePlan.availablePlan
    && livePlan.availablePlan.ok
    && livePlan.skill === selectedSkill
    && livePlan.targetLevel === targetLevel
    && targetLevel > (currentSkill.level || 1)
    && liveSyncEnabled
    && liveSync.status === 'connected'
  );

  const updateCurrentLevel = (lvl) => {
    const clamped = Math.max(1, Math.min(MAX_LEVEL, Number(lvl) || 1));
    setState((prev) => ({
      ...prev,
      skills: {
        ...prev.skills,
        [selectedSkill]: { level: clamped, xp: levelToXp(clamped) },
      },
    }));
  };

  // Actions applicable to the selected skill (fallback planner)
  const skillActions = useMemo(() => {
    return allActions.filter(
      (a) => a.skill === selectedSkill || (a.combatSkills && a.combatSkills.includes(selectedSkill))
    );
  }, [allActions, selectedSkill]);

  const meetsSecondaryReq = useCallback(
    (action) => {
      if (action.secondaryAnyOf?.length > 0 && !action.secondaryAnyOf.some(
        (req) => (state.skills[req.skill]?.level || 1) >= req.level
      )) return false;
      if (action.rawId) {
        const otherRequirements = (action.unlockRequirements || []).filter(
          (req) => req !== `${action.skill} ${action.level}`
        );
        return otherRequirements.length === 0;
      }
      return true;
    },
    [state.skills]
  );

  // Fallback piecewise pathfinding across level unlocks
  const fallbackPlan = useMemo(() => {
    const startXp = currentSkill.xp;
    const endXp = levelToXp(targetLevel);
    if (endXp <= startXp || skillActions.length === 0) {
      return { remainingXp: 0, stages: [], totalHours: 0, totalActions: 0, materials: {} };
    }

    const evaluated = skillActions.map((a) => evaluateAction(a, allActions, items, mods, state.thugChestKey));
    const breakpoints = Array.from(
      new Set([
        currentSkill.level,
        targetLevel,
        ...evaluated
          .filter((e) => meetsSecondaryReq(e.action))
          .map((e) => e.action.level)
          .filter((l) => l > currentSkill.level && l < targetLevel),
      ])
    ).sort((a, b) => a - b);

    const stages = [];
    const totalMaterials = {};
    let totalHours = 0;
    let totalActions = 0;
    const tempBank = { ...state.bank };
    const summarizeResources = (quantities) => Object.entries(quantities)
      .filter(([, required]) => required > 0)
      .map(([itemId, required]) => ({
        name: items[itemId]?.name || itemId,
        required,
        inBank: state.bank[itemId] || 0,
        shortfall: Math.max(0, required - (state.bank[itemId] || 0)),
      }))
      .sort((a, b) => b.required - a.required);

    for (let i = 0; i < breakpoints.length - 1; i++) {
      const segStartLvl = breakpoints[i];
      const segEndLvl = breakpoints[i + 1];
      const segStartXp = Math.max(startXp, levelToXp(segStartLvl));
      const segEndXp = levelToXp(segEndLvl);
      let segXpRemaining = segEndXp - segStartXp;
      if (segXpRemaining <= 0) continue;

      const unlocked = evaluated.filter(
        (e) => e.action.level <= segStartLvl && meetsSecondaryReq(e.action)
      );
      if (unlocked.length === 0) continue;

      if (mode === 'bank_first') {
        const sortedPure = [...unlocked].sort((a, b) => b.pureXpHr - a.pureXpHr);
        for (const cand of sortedPure) {
          if (segXpRemaining <= 0) break;
          if (!cand.action.inputs || cand.action.inputs.length === 0) continue;
          let maxActions = Infinity;
          for (const inp of cand.action.inputs) {
            const avail = tempBank[inp.item] || 0;
            const perAct = inp.qty * (1 - mods.pres);
            maxActions = Math.min(maxActions, perAct > 0 ? Math.floor(avail / perAct) : Infinity);
          }
          if (maxActions > 0 && Number.isFinite(maxActions)) {
            const stageMaterials = {};
            const needed = Math.ceil(segXpRemaining / cand.xpPerAction);
            const doActs = Math.min(maxActions, needed);
            const xpDone = Math.min(segXpRemaining, doActs * cand.xpPerAction);
            const hrs = (doActs * cand.interval) / 3600;
            cand.action.inputs.forEach((inp) => {
              const used = Math.ceil(doActs * inp.qty * (1 - mods.pres));
              tempBank[inp.item] = Math.max(0, (tempBank[inp.item] || 0) - used);
              totalMaterials[inp.item] = (totalMaterials[inp.item] || 0) + used;
              stageMaterials[inp.item] = (stageMaterials[inp.item] || 0) + used;
            });
            stages.push({
              fromLvl: segStartLvl,
              toLvl: xpToLevel(segStartXp + xpDone),
              actionName: `${cand.action.name} (From Bank)`,
              xp: xpDone,
              actions: doActs,
              hours: hrs,
              xpHr: cand.pureXpHr,
              resources: summarizeResources(stageMaterials),
            });
            totalHours += hrs;
            totalActions += doActs;
            segXpRemaining -= xpDone;
          }
        }
      }

      if (segXpRemaining > 0) {
        const best = [...unlocked].sort((a, b) =>
          mode === 'pure' ? b.pureXpHr - a.pureXpHr : b.selfSufficientXpHr - a.selfSufficientXpHr
        )[0];

        const actionsNeeded = Math.ceil(segXpRemaining / best.xpPerAction);
        const cycleSec = mode === 'pure' ? best.interval : best.totalCycleSec;
        const hrs = (actionsNeeded * cycleSec) / 3600;
        const xpHr = mode === 'pure' ? best.pureXpHr : best.selfSufficientXpHr;
        const stageMaterials = {};

        Object.entries(best.rawPerAction).forEach(([itemId, qtyPerAct]) => {
          const required = Math.ceil(qtyPerAct * actionsNeeded);
          totalMaterials[itemId] = (totalMaterials[itemId] || 0) + required;
          stageMaterials[itemId] = (stageMaterials[itemId] || 0) + required;
        });

        stages.push({
          fromLvl: segStartLvl,
          toLvl: segEndLvl,
          actionName: best.action.name,
          xp: segXpRemaining,
          actions: actionsNeeded,
          hours: hrs,
          xpHr,
          resources: summarizeResources(stageMaterials),
        });
        totalHours += hrs;
        totalActions += actionsNeeded;
      }
    }

    return {
      remainingXp: endXp - startXp,
      stages,
      totalHours,
      totalActions,
      materials: totalMaterials,
    };
  }, [currentSkill, targetLevel, skillActions, allActions, items, mods, mode, state.bank, state.thugChestKey, meetsSecondaryReq]);

  const activePlan = hasLivePlan ? livePlan.availablePlan : fallbackPlan;
  const futurePlan = hasLivePlan ? livePlan.futurePlan : null;
  const stages = activePlan.stages || [];
  const remainingXp = activePlan.remainingXp || 0;
  const totalHours = activePlan.totalHours || 0;
  const totalActions = activePlan.totalActions || 0;
  const effectiveXpHr =
    typeof activePlan.effectiveXpHr === 'number' && activePlan.effectiveXpHr > 0
      ? activePlan.effectiveXpHr
      : totalHours > 0
      ? remainingXp / totalHours
      : 0;
  const petChance = calcPetChance(remainingXp);
  const materials = activePlan.materials || {};

  const skillBonuses = liveCatalog?.bonusesBySkill?.[selectedSkill];
  const globalBonuses = liveCatalog?.bonusesBySkill?.Global;
  const skillMasteryRank = liveCatalog?.masteryRanks?.[selectedSkill];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            Skill Leveling Optimizer
            {hasLivePlan && (
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Live Save Engine
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-400">
            Plans use your other skill levels, unlocked Astrology bonuses, available actions and bank resources.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'bank_first', label: 'Available Now · Use Bank' },
            { id: 'self_sufficient', label: 'Available Now · Gather/Buy' },
            { id: 'no_shop', label: 'Available Now · No Shop' },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => setMode(m.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                mode === m.id
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-[#131a26] text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Controls Card */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-[#131a26] border border-slate-800 rounded-2xl p-4">
        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Target Skill</label>
          <select
            value={selectedSkill}
            onChange={(e) => setSelectedSkill(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          >
            {SKILLS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} (Lv {state.skills[s.id]?.level || 1})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Current Level</label>
          <input
            type="number"
            min={1}
            max={119}
            value={currentSkill.level}
            onChange={(e) => updateCurrentLevel(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          />
          <div className="text-[11px] text-slate-500 mt-1">{fmtExact(currentSkill.xp)} XP</div>
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Target Level</label>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="number"
              min={2}
              max={120}
              value={targetLevel}
              onChange={(e) => setTargetLevel(Math.max(2, Math.min(120, Number(e.target.value) || 2)))}
              className="w-24 bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
            />
            {[
              { lvl: 50, label: '50' },
              { lvl: 70, label: '70 (Act 2)' },
              { lvl: 80, label: '80' },
              { lvl: 92, label: '92 (50%)' },
              { lvl: 99, label: '99 (EA Cap)' },
              { lvl: 120, label: '120' },
            ].map((chip) => (
              <button
                key={chip.lvl}
                onClick={() => setTargetLevel(chip.lvl)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                  targetLevel === chip.lvl
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-[#0b0f17] text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Per-Skill Character Modifiers from Save */}
      {(skillBonuses?.totals?.length > 0 || globalBonuses?.totals?.length > 0 || skillMasteryRank || planLoading) && (
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-white flex items-center gap-2">
              <Zap size={14} className="text-amber-400" />
              Active {selectedSkill} Bonuses (From Live Save)
              {skillMasteryRank && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
                  Mastery: {skillMasteryRank}
                </span>
              )}
            </div>
            {planLoading && (
              <span className="text-[11px] text-sky-400 flex items-center gap-1">
                <Loader2 size={12} className="animate-spin" /> Calculating live route…
              </span>
            )}
          </div>
          {skillBonuses?.totals?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {skillBonuses.totals.map((b) => (
                <span
                  key={b.stat}
                  className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-slate-800 text-[11px] text-slate-200"
                >
                  <span className="text-emerald-400 font-bold">
                    {b.value > 0 ? `+${b.value}` : b.value}
                  </span>{' '}
                  {b.label}
                </span>
              ))}
            </div>
          )}
          {skillBonuses?.sources?.length > 0 && (
            <details className="text-[11px] text-slate-400">
              <summary className="cursor-pointer hover:text-slate-200 select-none">
                Inspect {skillBonuses.sources.length} active {selectedSkill} sources (Astrology, Shop, Toolbelt, Gear)
              </summary>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {skillBonuses.sources.map((s, idx) => (
                  <div key={idx} className="px-2 py-1 rounded bg-[#0b0f17] border border-slate-800/70">
                    <span className="text-slate-200 font-medium">{s.source}</span>:{' '}
                    <span className="text-emerald-400">{s.value > 0 ? `+${s.value}` : s.value}</span> {s.label}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {planError && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
          Dynamic planner note: {planError} (showing local fallback calculation)
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard label="Remaining XP" value={fmtNum(remainingXp, 2)} sub={fmtExact(remainingXp)} accent="text-sky-400" />
        <KpiCard label="Total Time" value={fmtTime(totalHours)} sub={`${totalHours.toFixed(1)} hrs`} accent="text-amber-400" />
        <KpiCard label="Effective XP/hr" value={fmtNum(effectiveXpHr, 1)} sub="Weighted avg" accent="text-emerald-400" />
        <KpiCard label="Total Actions" value={fmtNum(totalActions, 1)} sub={fmtExact(totalActions)} accent="text-slate-200" />
        <KpiCard label="Pet Drop Chance" value={`${petChance.toFixed(1)}%`} sub="1 / 13.03M XP" accent="text-purple-400" />
      </div>

      <StageAllocationCard
        title="Time Allocation by Stage · Available Now"
        stages={stages}
        totalHours={totalHours}
        warning={activePlan.stuck}
        note={mode === 'bank_first'
          ? 'Uses bank stock first, then gathering or shop sources. “Buy” marks shop purchases; “uses” marks stock allocated from your bank.'
          : mode === 'no_shop'
          ? 'Uses unlocked action chains without drawing down bank stock or buying from the shop. Chips compare save bank with each stage’s resource need.'
          : 'Uses unlocked actions and gathers or buys ingredients without drawing down bank stock. “Buy” marks shop purchases; chips compare your bank with each stage’s need.'}
      />
      {!stages.length && activePlan.stuck && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-amber-100">
          No complete available route was found. {activePlan.stuck}
        </div>
      )}
      {futurePlan?.ok && (
        <StageAllocationCard
          title="Best Path with Further Unlocks"
          stages={futurePlan.stages}
          totalHours={futurePlan.totalHours || 0}
          note={futurePlan.assumptions}
          warning={futurePlan.stuck}
          future
        />
      )}
      {futurePlan?.ok && !futurePlan.stages?.length && futurePlan.stuck && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-amber-100">
          No future route was found. {futurePlan.stuck}
        </div>
      )}
      {futurePlan && !futurePlan.ok && (
        <div className="rounded-lg border border-slate-700 bg-[#131a26] p-3 text-xs text-slate-400">
          Future unlock estimate unavailable: {futurePlan.error}
        </div>
      )}

      {/* Secondary Skills & Outputs from Live Planner */}
      {(activePlan.otherSkills?.length > 0 || activePlan.products?.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {activePlan.otherSkills?.length > 0 && (
            <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers size={15} className="text-sky-400" />
                Secondary Skills Trained Along the Way
              </h3>
              <div className="space-y-1.5 text-xs">
                {activePlan.otherSkills.map((sk, idx) => (
                  <div key={idx} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-slate-800/80">
                    <span className="font-medium text-slate-200">{sk.skill}</span>
                    <span className="text-sky-300">
                      +{fmtNum(sk.xp)} XP
                      {sk.fromLvl && sk.toLvl ? ` (Lv ${sk.fromLvl} → ${sk.toLvl})` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activePlan.products?.length > 0 && (
            <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2.5">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Package size={15} className="text-amber-400" />
                Items Produced Along the Route
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs max-h-48 overflow-y-auto pr-1">
                {activePlan.products.map((prod, idx) => (
                  <div key={idx} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-slate-800/80">
                    <span className="text-slate-200 truncate pr-2">{prod.name}</span>
                    <span className="text-emerald-400 font-semibold shrink-0">×{fmtExact(prod.qty)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Material Requirements & Bank Deficit Table (Fallback Mode) */}
      {Object.keys(materials).length > 0 && (
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Package size={16} className="text-amber-400" />
            Upstream Material Requirements & Bank Deficit
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Material</th>
                  <th className="py-2 pr-3 text-right">Required (w/ Pres)</th>
                  <th className="py-2 pr-3 text-right">In Bank</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {Object.entries(materials).map(([itemId, req]) => {
                  const owned = state.bank[itemId] || 0;
                  const diff = owned - req;
                  const item = items[itemId];
                  return (
                    <tr key={itemId}>
                      <td className="py-2 pr-3 font-medium text-slate-200">{item?.name || itemId}</td>
                      <td className="py-2 pr-3 text-right text-slate-300">{fmtExact(req)}</td>
                      <td className="py-2 pr-3 text-right text-slate-300">{fmtExact(owned)}</td>
                      <td className="py-2 text-right font-semibold">
                        {diff >= 0 ? (
                          <span className="text-emerald-400">+{fmtExact(diff)} Surplus</span>
                        ) : (
                          <span className="text-rose-400">{fmtExact(diff)} Deficit</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 2: GOLD-MAKING OPTIMIZER
// ============================================================================

function GoldOptimizerWorkspace({ state, setState, allActions, items = DEFAULT_ITEMS }) {
  const [targetGp, setTargetGp] = useState(500000);
  const [onlyUnlocked, setOnlyUnlocked] = useState(true);
  const [subTab, setSubTab] = useState('loops'); // 'loops' | 'bank'

  const mods = useMemo(() => getEffectiveModifiers(state), [state]);

  const rankedLoops = useMemo(() => {
    return allActions
      .map((action) => {
        const meetsLevel = (state.skills[action.skill]?.level || 1) >= action.level;
        const availableNow = meetsLevel && (!action.rawId || action.unlocked === true);
        if (onlyUnlocked && !availableNow) return null;

        const evaluation = evaluateAction(action, allActions, items, mods, state.thugChestKey);
        const useFutureRate = !onlyUnlocked && !availableNow && Number.isFinite(action.futureGpHr);
        return {
          ...evaluation,
          netGpHr: useFutureRate ? action.futureGpHr : evaluation.netGpHr,
          futureMethod: useFutureRate,
          unlockRequirements: action.unlockRequirements || [],
        };
      })
      .filter((row) => row && row.netGpHr > 0 && Number.isFinite(row.netGpHr))
      .sort((a, b) => b.netGpHr - a.netGpHr);
  }, [allActions, items, onlyUnlocked, state.skills, mods, state.thugChestKey]);

  const bestLoopGpHr = rankedLoops[0]?.netGpHr || 0;
  const remainingGp = Math.max(0, targetGp - (state.gp || 0));

  // Bank liquidation analysis
  const liquidationRows = useMemo(() => {
    const rows = [];
    Object.entries(state.bank).forEach(([itemId, qty]) => {
      if (!qty || qty <= 0) return;
      const item = items[itemId];
      if (!item || !item.sell) return;
      const protectedItem = !!state.keepList[itemId];
      const rawValue = item.sell * qty;

      const consumers = allActions.filter(
        (a) =>
          (state.skills[a.skill]?.level || 1) >= a.level &&
          (!a.rawId || a.unlocked === true) &&
          a.inputs?.some((inp) => inp.item === itemId)
      );

      let bestProc = null;
      consumers.forEach((c) => {
        const inp = c.inputs.find((i) => i.item === itemId);
        const actions = Math.floor(qty / (inp.qty * (1 - mods.pres)));
        if (actions <= 0) return;
        const outItem = items[c.outputItem];
        if (!outItem || !outItem.sell) return;
        const extraCost = c.inputs
          .filter((i) => i.item !== itemId)
          .reduce(
            (acc, i) =>
              acc + (items[i.item]?.shopCost || items[i.item]?.sell || 0) * i.qty * (1 - mods.pres) * actions,
            0
          );
        const dblMult = c.rawId ? 1 : 1 + mods.dbl;
        const procVal = actions * (c.outputQty || 1) * dblMult * outItem.sell - extraCost;
        const hrs = (actions * getActionInterval(c, mods.speedPct)) / 3600;
        const extraProfit = procVal - rawValue;
        const marginalGpHr = hrs > 0 ? extraProfit / hrs : 0;
        if (!bestProc || marginalGpHr > bestProc.marginalGpHr) {
          bestProc = { recipeName: c.name, procVal, extraProfit, hrs, marginalGpHr };
        }
      });

      rows.push({
        itemId,
        name: item.name,
        qty,
        protectedItem,
        keepReason: item.keepReason,
        rawValue,
        bestProc,
      });
    });
    return rows.sort((a, b) => Number(a.protectedItem) - Number(b.protectedItem) || b.rawValue - a.rawValue);
  }, [state.bank, state.keepList, state.skills, allActions, items, mods]);

  const liquidationPlan = useMemo(() => liquidationRows.reduce(
    (acc, row) => {
      const qtyToSell = row.protectedItem || acc.shortfall <= 0
        ? 0
        : Math.min(row.qty, Math.ceil(acc.shortfall / (items[row.itemId]?.sell || 1)));
      const gpTowardGoal = qtyToSell * (items[row.itemId]?.sell || 0);
      acc.rows.push({ ...row, qtyToSell, gpTowardGoal });
      acc.shortfall = Math.max(0, acc.shortfall - gpTowardGoal);
      return acc;
    },
    { rows: [], shortfall: remainingGp },
  ).rows, [liquidationRows, items, remainingGp]);
  const bankValueAvailable = liquidationPlan.reduce(
    (total, row) => total + (row.protectedItem ? 0 : row.rawValue),
    0
  );
  const remainingAfterBank = Math.max(0, remainingGp - bankValueAvailable);

  const top8 = rankedLoops.slice(0, 8);
  const maxChartGp = top8[0]?.netGpHr || 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Gold-Making Optimizer</h2>
          <p className="text-xs text-slate-400">
            Sustainable rates use complete ingredient chains. Bank sales show exact quantities toward your goal.
          </p>
        </div>
        <div className="flex gap-1.5">
          <button
            onClick={() => setSubTab('loops')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              subTab === 'loops'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-[#131a26] text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            Sustainable GP Loops
          </button>
          <button
            onClick={() => setSubTab('bank')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              subTab === 'bank'
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                : 'bg-[#131a26] text-slate-400 border-slate-800 hover:text-white'
            }`}
          >
            Bank Liquidation
          </button>
        </div>
      </div>

      {/* Target GP Controls */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center flex-wrap gap-2">
          <span className="text-xs text-slate-400 font-medium">Target GP:</span>
          <input
            type="number"
            min={1000}
            step={10000}
            value={targetGp}
            onChange={(e) => setTargetGp(Math.max(1000, Number(e.target.value) || 0))}
            className="w-32 bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-1.5 text-sm text-amber-300 font-bold focus:outline-none focus:border-amber-500"
          />
          {[
            { v: 18000, l: '18k (Ranch)' },
            { v: 100000, l: '100k' },
            { v: 500000, l: '500k' },
            { v: 1000000, l: '1M' },
            { v: 5000000, l: '5M' },
          ].map((c) => (
            <button
              key={c.v}
              onClick={() => setTargetGp(c.v)}
              className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-slate-800 hover:border-amber-500/40 text-xs text-slate-300"
            >
              {c.l}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-xs">
          <label className="flex items-center gap-2 cursor-pointer text-slate-300">
            <input
              type="checkbox"
              checked={onlyUnlocked}
              onChange={(e) => setOnlyUnlocked(e.target.checked)}
              className="accent-amber-500"
            />
            Unlocked Only
          </label>
          <label className="flex items-center gap-2 cursor-pointer text-slate-300">
            <input
              type="checkbox"
              checked={state.thugChestKey}
              onChange={(e) => setState((prev) => ({ ...prev, thugChestKey: e.target.checked }))}
              className="accent-amber-500"
            />
            Thug Chest Key Owned
          </label>
        </div>
      </div>

      {subTab === 'loops' ? (
        <>
          {/* Horizontal Bar Chart */}
          <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">Top Sustainable Methods (Net GP/hr)</h3>
            <p className="text-[11px] text-slate-400">
              Methods rank by sustainable GP/hr; changing the goal changes the time estimate. Current GP: {fmtNum(state.gp || 0)} ·
              {' '}unprotected bank value: {fmtNum(bankValueAvailable)} · remaining after selling it: {fmtNum(remainingAfterBank)}.
            </p>
            <div className="space-y-2.5">
              {top8.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No sellable methods are available for these filters. Check live save sync and item sale values.
                </p>
              ) : top8.map((row) => {
                const pct = Math.max(4, (row.netGpHr / maxChartGp) * 100);
                return (
                  <div key={row.action.id} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-200 font-medium">
                        {row.action.name}{' '}
                        <span className="text-slate-500">({row.action.skill} Lv {row.action.level})</span>
                        {row.futureMethod && (
                          <span className="ml-2 rounded border border-violet-400/30 bg-violet-400/10 px-1.5 py-0.5 text-[10px] text-violet-200">
                            Future unlock
                          </span>
                        )}
                      </span>
                      <span className="text-amber-300 font-bold">{fmtNum(row.netGpHr)} GP/hr</span>
                    </div>
                    {row.futureMethod && row.unlockRequirements.length > 0 && (
                      <p className="text-[10px] text-violet-200/80">Requires {row.unlockRequirements.join(', ')}</p>
                    )}
                    <div className="w-full h-2.5 rounded-full bg-[#0b0f17] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Detailed Loops Table */}
          <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 pr-3">Skill / Lv</th>
                  <th className="py-2 pr-3 text-right">Net GP/hr</th>
                  <th className="py-2 pr-3 text-right">Time for {fmtNum(remainingGp)} more GP</th>
                  <th className="py-2 pr-3 text-right">XP/hr</th>
                  <th className="py-2 text-right">Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {rankedLoops.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-slate-400">
                      No sustainable methods match the current filters.
                    </td>
                  </tr>
                )}
                {rankedLoops.slice(0, 20).map((r) => (
                  <tr key={r.action.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-semibold text-white">
                      {r.action.name}
                      {r.futureMethod && (
                        <div className="mt-0.5 text-[10px] font-normal text-violet-200">
                          Future unlock: {r.unlockRequirements.join(', ') || 'skill levels / other requirements'}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-400">
                      {r.action.skill} {r.action.level}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-bold text-amber-300">{fmtNum(r.netGpHr)}</td>
                    <td className="py-2.5 pr-3 text-right text-emerald-400">
                      {fmtTime(remainingGp / r.netGpHr)}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-sky-300">{fmtNum(r.selfSufficientXpHr)}</td>
                    <td className="py-2.5 text-right">
                      {r.futureMethod ? (
                        <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-200 border border-violet-500/30 text-[10px]">
                          What-if
                        </span>
                      ) : r.action.usesFood ? (
                        <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[10px]">
                          Uses Food
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
                          Zero Risk
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        /* Bank Liquidation Tab */
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Goal shortfall: {fmtNum(remainingGp)} GP. The sell plan uses unprotected stacks first; protected items are excluded.
              {bestLoopGpHr > 0 && ` Best sustainable method: ${fmtNum(bestLoopGpHr)} GP/hr.`}
            </span>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 pr-3">Item (Qty)</th>
                <th className="py-2 pr-3 text-right">Raw Value</th>
                <th className="py-2 pr-3 text-right">Sell Toward Goal</th>
                <th className="py-2 pr-3 text-right">GP Toward Goal</th>
                <th className="py-2 pr-3">Best Processing</th>
                <th className="py-2 pr-3 text-right">Extra Profit</th>
                <th className="py-2 pr-3 text-right">Marginal GP/hr</th>
                <th className="py-2 text-right">Recommendation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {liquidationPlan.slice(0, 80).map((row) => {
                const worthProcessing = row.bestProc && row.bestProc.marginalGpHr >= bestLoopGpHr && row.bestProc.extraProfit > 0;
                return (
                  <tr key={row.itemId} className={row.protectedItem ? 'opacity-60' : ''}>
                    <td className="py-2.5 pr-3 font-medium text-white">
                      {row.name} <span className="text-slate-400">×{fmtExact(row.qty)}</span>
                      {row.protectedItem && (
                        <span className="ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]">
                          <Lock size={10} /> Protected
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-amber-300">{fmtNum(row.rawValue)}</td>
                    <td className="py-2.5 pr-3 text-right text-slate-200">
                      {row.qtyToSell > 0 ? `${fmtExact(row.qtyToSell)} / ${fmtExact(row.qty)}` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-amber-200">
                      {row.gpTowardGoal > 0 ? fmtNum(row.gpTowardGoal) : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-300">
                      {row.bestProc ? `${row.bestProc.recipeName} (${fmtTime(row.bestProc.hrs)})` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-emerald-400">
                      {row.bestProc ? `+${fmtNum(row.bestProc.extraProfit)}` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-slate-300">
                      {row.bestProc ? `${fmtNum(row.bestProc.marginalGpHr)}/hr` : '—'}
                    </td>
                    <td className="py-2.5 text-right">
                      {row.protectedItem ? (
                        <span className="text-sky-400 font-medium">Keep (Protected)</span>
                      ) : row.qtyToSell > 0 ? (
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-200 border border-amber-500/30 font-semibold">
                          Sell Planned Qty
                        </span>
                      ) : worthProcessing ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold">
                          Process & Sell
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                          Optional
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 3: OFFLINE / AFK PLANNER
// ============================================================================

function AfkPlannerWorkspace({ state, allActions, items = DEFAULT_ITEMS }) {
  const [hours, setHours] = useState(8);
  const [selectedActionId, setSelectedActionId] = useState('auto');
  const mods = useMemo(() => getEffectiveModifiers(state), [state]);

  const unlockedActions = useMemo(
    () =>
      allActions
        .filter((a) => {
          const meetsLvl = (state.skills[a.skill]?.level || 1) >= a.level;
          return a.rawId ? a.unlocked === true && meetsLvl : meetsLvl;
        })
        .sort((a, b) => a.skill.localeCompare(b.skill) || a.level - b.level || a.name.localeCompare(b.name)),
    [allActions, state.skills]
  );
  const actionSkills = [...new Set(unlockedActions.map((action) => action.skill))];

  // Auto-recommend best uninterrupted AFK action for the window
  const chosenAction = useMemo(() => {
    if (selectedActionId !== 'auto') {
      return allActions.find((a) => a.id === selectedActionId) || unlockedActions[0];
    }
    const evaluated = unlockedActions.map((a) => {
      const interval = getActionInterval(a, mods.speedPct);
      const maxActs = Math.floor((hours * 3600) / interval);
      let canSurvive = true;
      if (a.inputs && a.inputs.length > 0) {
        for (const inp of a.inputs) {
          const needed = maxActs * inp.qty * (1 - mods.pres);
          if ((state.bank[inp.item] || 0) < needed) canSurvive = false;
        }
      }
      const xpPerAct = a.rawId ? a.xp : a.xp * mods.xpMult;
      const xpHr = typeof a.liveXpHr === 'number' ? a.liveXpHr : (xpPerAct / interval) * 3600;
      return { action: a, canSurvive, xpHr };
    });
    const survivors = evaluated.filter((e) => e.canSurvive).sort((a, b) => b.xpHr - a.xpHr);
    return (survivors[0] || evaluated[0])?.action;
  }, [selectedActionId, allActions, unlockedActions, hours, mods, state.bank]);

  const sim = useMemo(() => {
    if (!chosenAction) return null;
    const isLive = Boolean(chosenAction.rawId);
    const interval = getActionInterval(chosenAction, mods.speedPct);
    const windowActions = Math.floor((hours * 3600) / interval);
    let actualActions = windowActions;
    let bottleneck = null;

    const inputDetails = (chosenAction.inputs || []).map((inp) => {
      const owned = state.bank[inp.item] || 0;
      const perAct = inp.qty * (1 - mods.pres);
      const neededForWindow = Math.ceil(windowActions * perAct);
      const sustainableActions = perAct > 0 ? Math.floor(owned / perAct) : windowActions;
      const depletionHrs = (sustainableActions * interval) / 3600;
      if (sustainableActions < actualActions) {
        actualActions = sustainableActions;
        bottleneck = {
          itemId: inp.item,
          itemName: items[inp.item]?.name || inp.item,
          missing: Math.max(0, neededForWindow - owned),
          depletionHrs,
        };
      }
      return { itemId: inp.item, name: items[inp.item]?.name || inp.item, owned, neededForWindow, depletionHrs };
    });

    let prepGatherHours = 0;
    if (bottleneck && bottleneck.missing > 0) {
      const res = resolveItemProduction(bottleneck.itemId, bottleneck.missing, allActions, items, mods);
      prepGatherHours = res.timeSec / 3600;
    }

    const actualHours = (actualActions * interval) / 3600;
    const xpPerAct = isLive ? chosenAction.xp : chosenAction.xp * mods.xpMult;
    const totalXp = actualActions * xpPerAct;
    const startXp = state.skills[chosenAction.skill]?.xp || 0;
    const endLvl = xpToLevel(startXp + totalXp);
    const startLvl = state.skills[chosenAction.skill]?.level || 1;
    const gpPerAct =
      getActionDirectGp(chosenAction, items, state.thugChestKey) *
      (chosenAction.directGp || isLive ? 1 : 1 + mods.dbl);
    const totalGp =
      typeof chosenAction.liveGpHr === 'number'
        ? chosenAction.liveGpHr * actualHours
        : actualActions * gpPerAct;

    return {
      interval,
      windowActions,
      actualActions,
      actualHours,
      bottleneck,
      prepGatherHours,
      inputDetails,
      totalXp,
      levelsGained: Math.max(0, endLvl - startLvl),
      endLvl,
      totalGp,
      petChance: calcPetChance(totalXp),
    };
  }, [chosenAction, hours, mods, state.bank, state.skills, state.thugChestKey, allActions, items]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Offline / AFK Session Planner</h2>
        <p className="text-xs text-slate-400">
          Calculate exact bank depletion times up to Melvor Idle 2's 24-hour offline cap.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#131a26] border border-slate-800 rounded-2xl p-4">
        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-slate-400 uppercase tracking-wider">AFK Window</span>
            <span className="font-bold text-amber-300">{hours} Hours</span>
          </div>
          <input
            type="range"
            min={1}
            max={24}
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            className="w-full accent-amber-500"
          />
          <div className="flex gap-2">
            {[2, 8, 12, 24].map((h) => (
              <button
                key={h}
                onClick={() => setHours(h)}
                className={`px-2.5 py-1 rounded-lg text-xs border ${
                  hours === h
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-[#0b0f17] text-slate-400 border-slate-800'
                }`}
              >
                {h}h {h === 8 ? '(Overnight)' : h === 24 ? '(Max Cap)' : ''}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Activity</label>
          <select
            value={selectedActionId}
            onChange={(e) => setSelectedActionId(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          >
            <option value="auto">Auto-Recommend Best Uninterrupted AFK Action</option>
            {actionSkills.map((skill) => (
              <optgroup key={skill} label={skill}>
                {unlockedActions.filter((action) => action.skill === skill).map((action) => (
                  <option key={action.id} value={action.id}>
                    [Lv {action.level}] {action.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {unlockedActions.length === 0 && (
            <p className="mt-2 text-xs text-slate-400">No unlocked actions were found in the current save.</p>
          )}
        </div>
      </div>

      {sim && (
        <>
          {sim.bottleneck ? (
            <div className="p-4 rounded-2xl bg-rose-950/40 border border-rose-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="text-rose-400 shrink-0 mt-0.5" size={20} />
                <div>
                  <div className="text-sm font-bold text-rose-200">
                    Stall Warning: Halts at {fmtTime(sim.bottleneck.depletionHrs)}
                  </div>
                  <p className="text-xs text-rose-300/90 mt-0.5">
                    Missing <span className="font-bold">{fmtExact(sim.bottleneck.missing)} {sim.bottleneck.itemName}</span> to survive the full {hours}h window.
                  </p>
                </div>
              </div>
              {sim.prepGatherHours > 0 && (
                <div className="px-3 py-2 rounded-xl bg-rose-950/70 border border-rose-500/30 text-xs text-rose-200 shrink-0">
                  Prep Gather Time: <span className="font-bold text-white">{fmtTime(sim.prepGatherHours)}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-emerald-950/35 border border-emerald-500/35 flex items-center gap-3">
              <CheckCircle2 className="text-emerald-400 shrink-0" size={20} />
              <div className="text-sm text-emerald-200">
                <span className="font-bold">{chosenAction.name}</span> will run cleanly for the entire <span className="font-bold">{hours}h</span> window without stalling!
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard label="Expected XP" value={fmtNum(sim.totalXp)} sub={`+${sim.levelsGained} lvls (→ Lv ${sim.endLvl})`} accent="text-sky-400" />
            <KpiCard label="Actions Completed" value={fmtExact(sim.actualActions)} sub={`${sim.interval.toFixed(2)}s / act`} accent="text-slate-200" />
            <KpiCard label="Gross GP Value" value={fmtNum(sim.totalGp)} sub="Outputs / drops" accent="text-amber-400" />
            <KpiCard label="Pet Drop Chance" value={`${sim.petChance.toFixed(2)}%`} sub="During session" accent="text-purple-400" />
          </div>
        </>
      )}
    </div>
  );
}

// ============================================================================
// WORKSPACE 4: UPGRADE ROI, UNLOCK ROADMAP & COMBAT/DROP TOOLS
// ============================================================================

const ROI_PRESETS = [
  { name: 'Ranching Enclosure', gpCost: 18000, prepHrs: 0.25, baseGpHr: 45000, gainGpHr: 12000 },
  { name: 'Thug Chest Key Grind', gpCost: 0, prepHrs: 2.5, baseGpHr: 60000, gainGpHr: 110000 },
  { name: 'Agility Gathering Gear', gpCost: 4200, prepHrs: 0, baseGpHr: 25000, gainGpHr: 3800 },
  { name: 'Astrology Star Forge', gpCost: 50000, prepHrs: 4, baseGpHr: 85000, gainGpHr: 24000 },
];

function RoiCombatWorkspace({ state, liveCatalog, fetchSafety }) {
  const [roi, setRoi] = useState(ROI_PRESETS[0]);
  const totalCapitalCost = roi.gpCost + roi.prepHrs * roi.baseGpHr;
  const breakEvenHours = roi.gainGpHr > 0 ? totalCapitalCost / roi.gainGpHr : Infinity;
  const net24h = roi.gainGpHr * 24 - totalCapitalCost;
  const net7d = roi.gainGpHr * 168 - totalCapitalCost;
  const liveSafety = liveCatalog?.safety;
  const [activityGroup, setActivityGroup] = useState('combat');
  const [targetId, setTargetId] = useState('');
  const [foodChoice, setFoodChoice] = useState('');
  const [safetySimulation, setSafetySimulation] = useState(null);
  const [safetyError, setSafetyError] = useState('');
  const [safetyLoading, setSafetyLoading] = useState(false);
  const targets = liveSafety?.activities?.[activityGroup] || [];
  const selectedTarget = targets.find((target) => target.id === targetId) || targets[0];
  const foods = liveSafety?.foods || [];
  const defaultFood = foods.find((food) => food.id === liveSafety?.currentFoodId)
    || foods.find((food) => food.equipped)
    || foods[0];
  const selectedFood = foodChoice === 'none' ? null : foods.find((food) => food.id === foodChoice) || defaultFood;
  const selectedFoodId = selectedFood?.id || '';
  const simulationMatches = safetySimulation?.targetId === selectedTarget?.id
    && safetySimulation?.foodId === (selectedFoodId || null);
  const simulatedStats = simulationMatches ? safetySimulation?.loadoutStats : null;
  const measuredTarget = simulatedStats?.target || selectedTarget;
  const maxHp = measuredTarget?.playerMaxHp
    || simulatedStats?.maxHp
    || liveSafety?.maxHp
    || 10 * (state.skills.Hitpoints?.level || 1);
  const baseMaxHp = simulatedStats?.baseMaxHp || liveSafety?.baseMaxHp || maxHp;
  const hpBonus = simulatedStats?.hpBonus ?? (maxHp - baseMaxHp);
  const autoEatPct = measuredTarget?.autoEatThresholdPct ?? simulatedStats?.autoEatThresholdPct ?? liveSafety?.autoEatThresholdPct;
  const autoEatAtHp = measuredTarget?.autoEatAtHp ?? simulatedStats?.autoEatAtHp ?? liveSafety?.autoEatAtHp;
  const damageReductionPct = measuredTarget?.damageReductionPct ?? simulatedStats?.damageReductionPct ?? liveSafety?.damageReductionPct;
  const damageReductionLabel = typeof damageReductionPct === 'number'
    ? damageReductionPct >= 0
      ? `${damageReductionPct.toFixed(1)}% less damage taken`
      : `${Math.abs(damageReductionPct).toFixed(1)}% more damage taken`
    : 'Sync save';
  const targetDamage = Number(measuredTarget?.damageAfterMitigation ?? selectedTarget?.maxHit ?? 0);
  const hpAfterHit = Math.max(0, maxHp - targetDamage);
  const oneHitSurvivable = targetDamage < maxHp;
  const foodTriggers = autoEatAtHp !== undefined && hpAfterHit <= autoEatAtHp;
  const runSafetySimulation = async () => {
    if (activityGroup !== 'combat' || !selectedTarget || !fetchSafety) return;
    setSafetyLoading(true);
    setSafetyError('');
    setSafetySimulation(null);
    try {
      const result = await fetchSafety({ activityId: selectedTarget.id, foodId: selectedFoodId });
      setSafetySimulation(result);
    } catch (error) {
      setSafetyError(error.message || 'The combat simulation could not run.');
    } finally {
      setSafetyLoading(false);
    }
  };

  const [dropDenom, setDropDenom] = useState(250);
  const [killsPerHr, setKillsPerHr] = useState(180);
  const p = 1 / Math.max(1, dropDenom);
  const meanKills = dropDenom;
  const p50 = dropDenom === 1 ? 1 : Math.ceil(Math.log(0.5) / Math.log(1 - p));
  const p90 = dropDenom === 1 ? 1 : Math.ceil(Math.log(0.1) / Math.log(1 - p));
  const p99 = dropDenom === 1 ? 1 : Math.ceil(Math.log(0.01) / Math.log(1 - p));

  const unlocks = [
    { name: 'Astrology Unlock', req: 'Woodcutting 8', ok: (state.skills.Woodcutting?.level || 1) >= 8 },
    { name: 'Hunting Unlock', req: 'Crafting 3 (+5 Basic Snares)', ok: (state.skills.Crafting?.level || 1) >= 3 },
    { name: 'Runecrafting Unlock', req: 'Mining 8 & Crafting 5', ok: (state.skills.Mining?.level || 1) >= 8 && (state.skills.Crafting?.level || 1) >= 5 },
    { name: 'Agility Unlock', req: 'Cooking 15', ok: (state.skills.Cooking?.level || 1) >= 15 },
    { name: 'Star Forge', req: 'Astrology 45 & Smithing 45', ok: (state.skills.Astrology?.level || 1) >= 45 && (state.skills.Smithing?.level || 1) >= 45 },
    { name: 'Act 2 Readiness', req: 'Combat / Gathering ~Lv 70', ok: (state.skills.Hitpoints?.level || 1) >= 70 },
    { name: 'Infernal Pickaxe', req: 'Smithing 98', ok: (state.skills.Smithing?.level || 1) >= 98 },
    { name: "Kraken's Domain", req: 'Fishing 99 (+200 Overminds)', ok: (state.skills.Fishing?.level || 1) >= 99 },
  ];

  const chartMaxH = Math.max(24, Math.min(200, Math.ceil((Number.isFinite(breakEvenHours) ? breakEvenHours : 24) * 2)));
  const minVal = -totalCapitalCost;
  const maxVal = roi.gainGpHr * chartMaxH - totalCapitalCost;
  const range = Math.max(1, maxVal - minVal);
  const zeroY = 100 - ((0 - minVal) / range) * 80 - 10;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Upgrade ROI, Unlocks & Combat Tools</h2>
        <p className="text-xs text-slate-400">
          Calculate upgrade payback curves, track Early Access unlocks, and verify Auto-Eat safety.
        </p>
      </div>

      {/* Upgrade ROI Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Upgrade ROI & Payback Calculator</h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Choose an example or enter your own numbers. Break-even = (GP cost + prep hours × baseline GP/hr) ÷ added GP/hr.
            The 24-hour and 7-day totals assume the added rate stays constant.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {ROI_PRESETS.map((pr) => (
              <button
                key={pr.name}
                onClick={() => setRoi(pr)}
                className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-slate-800 hover:border-amber-500/40 text-xs text-slate-300"
              >
                {pr.name}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <NumField label="GP Cost" value={roi.gpCost} onChange={(v) => setRoi({ ...roi, gpCost: v })} />
            <NumField label="Prep Time (hrs)" value={roi.prepHrs} step={0.25} onChange={(v) => setRoi({ ...roi, prepHrs: v })} />
            <NumField label="Baseline GP/hr" value={roi.baseGpHr} onChange={(v) => setRoi({ ...roi, baseGpHr: v })} />
            <NumField label="+GP/hr Gain" value={roi.gainGpHr} onChange={(v) => setRoi({ ...roi, gainGpHr: v })} />
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <KpiCard label="Break-Even" value={fmtTime(breakEvenHours)} accent="text-amber-400" compact />
            <KpiCard label="Net @ 24h" value={fmtNum(net24h)} accent={net24h >= 0 ? 'text-emerald-400' : 'text-rose-400'} compact />
            <KpiCard label="Net @ 7d" value={fmtNum(net7d)} accent={net7d >= 0 ? 'text-emerald-400' : 'text-rose-400'} compact />
          </div>
          <div className="bg-[#0b0f17] border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] text-slate-400 mb-1">Cumulative Net Profit Curve (0 → {chartMaxH}h)</div>
            <svg viewBox="0 0 300 100" className="w-full h-24 overflow-visible">
              <line x1="0" y1={zeroY} x2="300" y2={zeroY} stroke="#475569" strokeDasharray="4 4" strokeWidth="1" />
              <line x1="0" y1="90" x2="300" y2="10" stroke="#f59e0b" strokeWidth="2.5" />
              {Number.isFinite(breakEvenHours) && breakEvenHours <= chartMaxH && (
                <circle
                  cx={(breakEvenHours / chartMaxH) * 300}
                  cy={zeroY}
                  r="4"
                  fill="#10b981"
                />
              )}
            </svg>
          </div>
        </div>

        {/* Unlock Dependency Checklist */}
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-white">Melvor Idle 2 Unlock Checklist</h3>
          <div className="space-y-2">
            {unlocks.map((u) => (
              <div
                key={u.name}
                className="flex items-center justify-between p-2.5 rounded-xl bg-[#0b0f17] border border-slate-800/80 text-xs"
              >
                <div className="flex items-center gap-2.5">
                  {u.ok ? (
                    <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                  ) : (
                    <Lock size={16} className="text-slate-500 shrink-0" />
                  )}
                  <div>
                    <div className="font-semibold text-slate-200">{u.name}</div>
                    <div className="text-[11px] text-slate-400">{u.req}</div>
                  </div>
                </div>
                <span className={`font-semibold ${u.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {u.ok ? 'Unlocked' : 'Locked'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Auto-Eat Safety & Drop Math */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
          <h3 className="text-sm font-bold text-white">Can I Idle? (Auto-Eat Safety)</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            HP, auto-eat settings, gear, and available targets come from the live save. Select a task, then a target.
            Combat simulation uses one chosen bank food in the game’s food slot.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="mb-1 block text-slate-400">Task</span>
              <select
                value={activityGroup}
                onChange={(event) => {
                  setActivityGroup(event.target.value);
                  setTargetId('');
                  setSafetySimulation(null);
                  setSafetyError('');
                }}
                className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white"
              >
                <option value="combat">Combat / Slayer</option>
                <option value="thieving">Thieving</option>
                <option value="agility">Agility</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-slate-400">Enemy or activity</span>
              <select
                value={selectedTarget?.id || ''}
                onChange={(event) => {
                  setTargetId(event.target.value);
                  setSafetySimulation(null);
                  setSafetyError('');
                }}
                disabled={targets.length === 0}
                className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white disabled:opacity-60"
              >
                {targets.length === 0 ? <option value="">No unlocked targets in live save</option> : null}
                {targets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {activityGroup === 'combat' ? `${target.area} — ${target.name}` : `[Lv ${target.level}] ${target.name}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-slate-400">Food for the single food slot</span>
              <select
                value={foodChoice || selectedFood?.id || 'none'}
                onChange={(event) => {
                  setFoodChoice(event.target.value);
                  setSafetySimulation(null);
                  setSafetyError('');
                }}
                className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white"
              >
                <option value="none">No food</option>
                {foods.map((food) => (
                  <option key={food.id} value={food.id}>
                    {food.name} · {fmtExact(food.quantity)} owned · {food.heal} base HP
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:col-span-2">
              <div className="rounded-lg bg-[#0b0f17] border border-slate-800 px-3 py-2">
                <div className="text-slate-500">Max HP</div>
                <div className="font-mono font-semibold text-slate-100">
                  {liveSafety?.available ? fmtExact(maxHp) : `${fmtExact(maxHp)} est.`}
                </div>
                <div className="text-[10px] text-slate-500">
                  {liveSafety?.available && hpBonus > 0
                    ? `+${fmtExact(hpBonus)} from gear/bonuses`
                    : `Base: ${fmtExact(baseMaxHp)}`}
                </div>
              </div>
              <div className="rounded-lg bg-[#0b0f17] border border-slate-800 px-3 py-2">
                <div className="text-slate-500">Current damage modifier</div>
                <div className="font-mono font-semibold text-slate-100">{damageReductionLabel}</div>
              </div>
              <div className="rounded-lg bg-[#0b0f17] border border-slate-800 px-3 py-2">
                <div className="text-slate-500">Auto-eat threshold</div>
                <div className="font-mono font-semibold text-slate-100">
                  {autoEatPct === undefined ? 'Sync save' : `${autoEatPct}% · ${fmtExact(autoEatAtHp)} HP`}
                </div>
              </div>
            </div>
          </div>
          {selectedTarget ? (
            <div className="rounded-lg bg-[#0b0f17] border border-slate-800 p-3 text-xs space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Target max hit after current mitigation</span>
                <span className="font-mono font-semibold text-slate-100">{fmtExact(targetDamage)} HP</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">HP remaining after one max hit</span>
                <span className={`font-mono font-semibold ${oneHitSurvivable ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {oneHitSurvivable ? fmtExact(hpAfterHit) : 'Would be fatal'}
                </span>
              </div>
              {selectedFood && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-400">Selected food</span>
                  <span className="text-slate-200">{selectedFood.name} · {fmtExact(selectedFood.quantity)} owned · {selectedFood.heal} HP each</span>
                </div>
              )}
              {autoEatPct !== undefined && (
                <p className="pt-1 text-slate-400">
                  {foodTriggers ? 'This hit crosses the auto-eat threshold.' : 'This hit does not cross the auto-eat threshold.'}
                  {foodTriggers && !selectedFood ? ' No food is selected.' : ''}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              {liveSafety?.available
                ? 'No unlocked targets are available for this task.'
                : liveSafety?.reason || 'Connect to a live save to load unlocked targets and combat stats.'}
            </p>
          )}
          {activityGroup === 'combat' && selectedTarget && (
            <button
              type="button"
              onClick={runSafetySimulation}
              disabled={safetyLoading || !fetchSafety}
              className="rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:cursor-wait disabled:opacity-60"
            >
              {safetyLoading ? 'Simulating sampled fights…' : 'Run combat survival simulation'}
            </button>
          )}
          {safetyError && <p role="alert" className="text-xs text-rose-300">{safetyError}</p>}
          {activityGroup !== 'combat' && selectedTarget && (
            <p className="text-xs text-slate-400">
              This is a worst-failure-hit estimate. Continuous food use and survival simulation are currently available for combat targets only.
            </p>
          )}
          {simulationMatches && safetySimulation?.survival && (
            <div className={`rounded-lg border p-3 text-xs ${
              safetySimulation.survival.verdict === 'death' || safetySimulation.survival.verdict === 'runs_out'
                ? 'border-rose-500/40 bg-rose-950/30 text-rose-100'
                : 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
            }`}>
              <strong className="block text-sm">
                {safetySimulation.survival.verdict === 'death'
                  ? 'Deaths observed in the combat simulation'
                  : safetySimulation.survival.verdict === 'runs_out'
                    ? 'Food runs out before survival is assured'
                    : safetySimulation.survival.verdict === 'eats'
                      ? 'Food was used; no deaths observed in the sample'
                      : 'No food use or deaths observed in the sample'}
              </strong>
              <p className="mt-1">
                {safetySimulation.survival.food_per_hr > 0
                  ? `${safetySimulation.survival.food_per_hr.toFixed(1)} food/hr · `
                  : ''}
                {safetySimulation.survival.hours_food_lasts != null
                  ? `banked food lasts about ${safetySimulation.survival.hours_food_lasts.toFixed(1)} hours`
                  : 'food stock did not run out in the estimate'}
                {safetySimulation.survival.minutes_after_food != null
                  ? ` · death estimate ${fmtTime(safetySimulation.survival.minutes_after_food / 60)} after food runs out`
                  : ''}
              </p>
              <p className="mt-1 text-slate-300">
                Simulator sample: {fmtExact(safetySimulation.simulatedKills)} kills. Results are an estimate; see any model limits noted by the game-data simulator.
                {safetySimulation.note ? ` ${safetySimulation.note}` : ''}
              </p>
            </div>
          )}
          {liveSafety?.available && liveSafety.availableUpgrades?.length > 0 && (
            <div className="border-t border-slate-800 pt-3">
              <div className="mb-2 text-xs font-semibold text-slate-300">Owned, unlocked defensive upgrades in the bank</div>
              <ul className="space-y-1 text-xs text-slate-400">
                {liveSafety.availableUpgrades.slice(0, 6).map((upgrade) => (
                  <li key={upgrade.id}>{upgrade.name}: {upgrade.bonuses.join(', ')}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-slate-500">
            The hit check shows one worst-case hit. Combat simulation samples repeated fights with the selected food and saved combat setup; it does not guarantee future drops, conditional effects, or activity outside the sampled fight model.
          </p>
        </div>

        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
          <h3 className="text-sm font-bold text-white">Rare Drop Dry-Streak Calculator</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Enter a one-in-N drop chance and your steady kills or actions per hour. Expected (mean) is the long-run average;
            the median is the attempt count where half of runs have found one. “90% dry” means a 10% chance you still have no drop by then.
            Times assume the supplied rate stays constant.
          </p>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <NumField label="Drop Rate (1 in N)" value={dropDenom} onChange={(value) => setDropDenom(Math.max(1, value))} />
            <NumField label="Kills / Actions per Hr" value={killsPerHr} onChange={(value) => setKillsPerHr(Math.max(1, value))} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <KpiCard label="Expected (Mean)" value={fmtTime(meanKills / killsPerHr)} sub={`${fmtExact(meanKills)} kills`} accent="text-sky-400" compact />
            <KpiCard label="50% Median" value={fmtTime(p50 / killsPerHr)} sub={`${fmtExact(p50)} kills`} accent="text-emerald-400" compact />
            <KpiCard label="90% Dry" value={fmtTime(p90 / killsPerHr)} sub={`${fmtExact(p90)} kills`} accent="text-amber-400" compact />
            <KpiCard label="99% Worst" value={fmtTime(p99 / killsPerHr)} sub={`${fmtExact(p99)} kills`} accent="text-rose-400" compact />
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// WORKSPACE 5: CHARACTER PROFILE, BANK & DATA EDITOR
// ============================================================================

function ProfileBankWorkspace({ state, setState, items = DEFAULT_ITEMS, liveCatalog, showToast }) {
  const [bankSearch, setBankSearch] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(true);
  const [newRecipe, setNewRecipe] = useState({
    name: '',
    skill: 'Smithing',
    level: 1,
    xp: 25,
    interval: 2.5,
    directGp: 50,
  });

  const updateSkillLevel = (skillId, lvl) => {
    const clamped = Math.max(1, Math.min(MAX_LEVEL, Number(lvl) || 1));
    setState((prev) => ({
      ...prev,
      skills: { ...prev.skills, [skillId]: { level: clamped, xp: levelToXp(clamped) } },
    }));
  };

  const updateBankQty = (itemId, qty) => {
    setState((prev) => ({
      ...prev,
      bank: { ...prev.bank, [itemId]: Math.max(0, Math.floor(Number(qty) || 0)) },
    }));
  };

  const toggleKeep = (itemId) => {
    setState((prev) => ({
      ...prev,
      keepList: { ...prev.keepList, [itemId]: !prev.keepList[itemId] },
    }));
  };

  const addCustomAction = (e) => {
    e.preventDefault();
    if (!newRecipe.name.trim()) return;
    const action = {
      id: `custom_${Date.now()}`,
      skill: newRecipe.skill,
      name: newRecipe.name.trim(),
      level: Number(newRecipe.level) || 1,
      xp: Number(newRecipe.xp) || 10,
      interval: Number(newRecipe.interval) || 2.5,
      directGp: Number(newRecipe.directGp) || 0,
      inputs: [],
    };
    setState((prev) => ({
      ...prev,
      customActions: [...(prev.customActions || []), action],
    }));
    setNewRecipe({ ...newRecipe, name: '' });
    showToast(`Added custom action: ${action.name}`);
  };

  const filteredBankItems = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return Object.entries(items)
      .filter(([id, item]) => {
        const qty = state.bank[id] || 0;
        if (ownedOnly && qty <= 0) return false;
        if (!q) return true;
        return (item.name || id).toLowerCase().includes(q) || id.includes(q);
      })
      .sort((a, b) => (state.bank[b[0]] || 0) * (b[1].sell || 1) - (state.bank[a[0]] || 0) * (a[1].sell || 1));
  }, [items, state.bank, bankSearch, ownedOnly]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Character Profile, Bank & Data Editor</h2>
        <p className="text-xs text-slate-400">
          {liveCatalog?.actions
            ? 'Live Sync keeps your levels, GP, bank, and per-skill modifiers up to date from the selected save.'
            : "All edits auto-save to your browser's localStorage and immediately update every optimizer."}
        </p>
      </div>

      {/* Fallback Modifiers & Guild Rank */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2">
        {liveCatalog?.actions && (
          <div className="text-[11px] text-emerald-300/90 flex items-center gap-1.5">
            <Info size={13} />
            Live Sync is active: exact per-skill modifiers are read from your save automatically. The fields below only apply when Sync is paused.
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Mastery Guild</label>
            <select
              value={state.masteryRank}
              onChange={(e) => setState((prev) => ({ ...prev, masteryRank: e.target.value }))}
              className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {Object.keys(MASTERY_GUILD_RANKS).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <NumField label="Current GP" value={state.gp} onChange={(v) => setState((p) => ({ ...p, gp: v }))} />
          <NumField label="Astrology XP %" value={state.modifiers.astroXp} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, astroXp: v } }))} />
          <NumField label="Speed Reduc. %" value={state.modifiers.speedPct} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, speedPct: v } }))} />
          <NumField label="Preservation %" value={state.modifiers.presPct} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, presPct: v } }))} />
          <NumField label="Doubling %" value={state.modifiers.doublePct} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, doublePct: v } }))} />
        </div>
      </div>

      {/* 25-Skill Grid */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
        <h3 className="text-sm font-bold text-white">25 Early Access Skills</h3>
        {['Gathering', 'Artisan', 'Combat'].map((cat) => (
          <div key={cat} className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{cat}</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {SKILLS.filter((s) => s.category === cat).map((s) => (
                <div key={s.id} className="flex items-center justify-between bg-[#0b0f17] border border-slate-800 rounded-xl px-3 py-2">
                  <span className={`text-xs font-medium ${s.color}`}>{s.id}</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={state.skills[s.id]?.level || 1}
                    onChange={(e) => updateSkillLevel(s.id, e.target.value)}
                    className="w-14 bg-[#131a26] border border-slate-700 rounded-lg px-2 py-1 text-xs text-right text-white font-bold"
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Bank Inventory & Keep-List */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-white">
            Bank Inventory & Keep-List Guardrails{' '}
            <span className="text-xs font-normal text-slate-400">({filteredBankItems.length} shown)</span>
          </h3>
          <div className="flex items-center gap-3 text-xs">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
              <input
                type="text"
                placeholder="Search items..."
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
                className="bg-[#0b0f17] border border-slate-700 rounded-lg pl-8 pr-3 py-1 text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={ownedOnly}
                onChange={(e) => setOwnedOnly(e.target.checked)}
                className="accent-amber-500"
              />
              Owned Only
            </label>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-400">
          Protected items are excluded from bank liquidation recommendations. New profiles start with no protected items; each lock is controlled here.
        </p>
        {!state.keepListVersion && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-100">
            <span>Older versions may have preselected suggested items such as Feathers. Review those locks before using liquidation.</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setState((prev) => ({ ...prev, keepListVersion: 1 }))}
                className="rounded-md border border-slate-700 px-2 py-1 text-slate-200 hover:border-slate-500"
              >
                Keep current locks
              </button>
              <button
                type="button"
                onClick={() => setState((prev) => ({
                  ...prev,
                  keepList: {
                    ...prev.keepList,
                    ...Object.fromEntries(Object.entries(DEFAULT_ITEMS).filter(([, item]) => item.keepDefault).map(([id]) => [id, false])),
                  },
                  keepListVersion: 1,
                }))}
                className="rounded-md border border-amber-500/40 px-2 py-1 font-semibold text-amber-200 hover:bg-amber-500/10"
              >
                Clear old suggested locks
              </button>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-96 overflow-y-auto pr-1">
          {filteredBankItems.slice(0, 150).map(([id, item]) => (
            <div key={id} className="flex items-center justify-between gap-2 bg-[#0b0f17] border border-slate-800 rounded-xl px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-slate-200 truncate">{item.name}</div>
                <div className="text-[10px] text-slate-500">{item.sell || 0} GP</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="number"
                  min={0}
                  value={state.bank[id] || 0}
                  onChange={(e) => updateBankQty(id, e.target.value)}
                  className="w-20 bg-[#131a26] border border-slate-700 rounded-lg px-2 py-1 text-right text-white"
                />
                <button
                  onClick={() => toggleKeep(id)}
                  type="button"
                  title={state.keepList[id] ? `Remove ${item.name} protection` : `Protect ${item.name} from liquidation`}
                  aria-label={state.keepList[id] ? `Remove ${item.name} protection` : `Protect ${item.name} from liquidation`}
                  aria-pressed={Boolean(state.keepList[id])}
                  className={`p-1.5 rounded-lg border ${
                    state.keepList[id]
                      ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                      : 'bg-slate-800 text-slate-500 border-slate-700'
                  }`}
                >
                  {state.keepList[id] ? <Lock size={12} /> : <Unlock size={12} />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Custom Recipe / Hotfix Override Form */}
      <form onSubmit={addCustomAction} className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-white">Add Custom Action / Early Access Hotfix Override</h3>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <input
            type="text"
            placeholder="Action Name"
            value={newRecipe.name}
            onChange={(e) => setNewRecipe({ ...newRecipe, name: e.target.value })}
            className="col-span-2 bg-[#0b0f17] border border-slate-700 rounded-lg px-3 py-2 text-white"
          />
          <select
            value={newRecipe.skill}
            onChange={(e) => setNewRecipe({ ...newRecipe, skill: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          >
            {SKILLS.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
          </select>
          <input
            type="number"
            placeholder="Lv"
            value={newRecipe.level}
            onChange={(e) => setNewRecipe({ ...newRecipe, level: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          />
          <input
            type="number"
            placeholder="XP"
            value={newRecipe.xp}
            onChange={(e) => setNewRecipe({ ...newRecipe, xp: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          />
          <button
            type="submit"
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg px-3 py-2 flex items-center justify-center gap-1"
          >
            <Plus size={14} /> Add
          </button>
        </div>
      </form>
    </div>
  );
}

// ============================================================================
// SHARED UI HELPERS
// ============================================================================

function KpiCard({ label, value, sub, accent = 'text-white', compact = false }) {
  return (
    <div className={`surface-panel ${compact ? 'p-2.5' : 'p-3.5'}`}>
      <div className="text-[11px] text-slate-400 uppercase tracking-wider">{label}</div>
      <div className={`${compact ? 'text-base' : 'text-xl'} font-mono tabular-nums font-bold mt-0.5 ${accent}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

function NumField({ label, value, onChange, step = 1 }) {
  return (
    <div>
      <label className="block text-[11px] text-slate-400 mb-1">{label}</label>
      <input
        type="number"
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-amber-500"
      />
    </div>
  );
}
