import { MASTERY_GUILD_RANKS } from './data/masteryRanks';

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

export { MAX_LEVEL, PET_DENOMINATOR, XP_TABLE, levelToXp, xpToLevel, quantizeInterval, calcPetChance, getEffectiveModifiers, getActionInterval, getActionDirectGp, resolveItemProduction, evaluateAction };
