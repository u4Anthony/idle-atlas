import { Fragment, useEffect, useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { fmtNum, fmtSigned, fmtExact, fmtTime } from '../format';

// ============================================================================
// WORKSPACE 2: GOLD-MAKING OPTIMIZER
// ============================================================================

// Every rate here is the engine's (`action.rates`, from the profile or /api/melvor/rates): the tab only ranks,
// filters and adds them up. Target quantities and bank-adjusted resource paths come from /api/melvor/gold-plan.
const planRate = (plan, mode) => (mode === 'sustained'
  ? (plan?.sustainedInstant ? Infinity : plan?.sustainedGpHr ?? 0)
  : (plan?.instant ? Infinity : plan?.activeGpHr ?? plan?.gpPerHour ?? 0));
const fmtRate = (value) => (Number.isFinite(value) ? fmtNum(value) : 'Instant');
const fmtQty = (value) => (Number.isInteger(value)
  ? fmtExact(value)
  : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));
const actionVerb = (skill) => ({
  Mining: 'Mine', Smithing: 'Smith', Crafting: 'Craft', Woodcutting: 'Chop', Fishing: 'Fish',
  Cooking: 'Cook', Firemaking: 'Burn', Fletching: 'Fletch', Herblore: 'Brew', Runecrafting: 'Craft',
}[skill] || 'Make');

const BONUS_LABELS = {
  SkipStepChance: 'skip step', DoublingChance: 'doubling', PreservationChance: 'preservation',
  PreservationChanceOnFail: 'preservation on fail', PercentInterval: 'interval', FlatInterval: 'interval',
  FlatSteps: 'steps', FlatProductQuantity: 'product quantity', PercentProductQuantity: 'product quantity',
  PercentIncreaseRockBreakChance: 'rock break', AdditionalProductQuantityChance: 'extra product',
  ShatterChance: 'shatter', FlatMinimumProspecting: 'minimum prospecting',
  FlatStealth: 'stealth', PercentStealth: 'stealth', FlatPerception: 'perception',
  PercentPerception: 'perception', FlatFortune: 'fortune', FlatDifficulty: 'difficulty',
};
const XP_STATS = new Set(['PercentXPGained', 'FlatXPGained', 'FlatProficiency']);
const isPercentBonus = (stat) => stat.startsWith('Percent') || stat.endsWith('Chance') ||
  ['JunkToGP', 'IncreasedFishChance', 'IncreasedSpecialProductChance'].includes(stat);
const bonusLabel = (stat) => BONUS_LABELS[stat] ||
  stat.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

function bonusSummary(bonuses) {
  const totals = {};
  const sources = {};
  (bonuses || []).forEach((bonus) => {
    if (!bonus?.value || XP_STATS.has(bonus.stat)) return;
    totals[bonus.stat] = (totals[bonus.stat] || 0) + bonus.value;
    sources[bonus.stat] = sources[bonus.stat] || new Set();
    if (bonus.source) sources[bonus.stat].add(bonus.source);
  });
  return Object.entries(totals).map(([stat, value]) => {
    const pct = isPercentBonus(stat);
    const amount = pct
      ? `${value > 0 ? '+' : ''}${(value * 100).toFixed(1).replace(/\.0$/, '')}%`
      : `${value > 0 ? '+' : ''}${value}${stat === 'FlatInterval' ? 'ms' : ''}`;
    return { text: `${amount} ${bonusLabel(stat)}`, title: [...sources[stat]].join(', ') };
  });
}

function ResourcePath({ row, plan, useBankItems, loadError }) {
  if (!row.action.actionKey) {
    return <p className="text-xs text-slate-400">This custom action has no engine ingredient chain.</p>;
  }
  if (loadError) {
    return <p className="text-xs text-rose-300">Could not load the ingredient path: {loadError}</p>;
  }
  if (plan === undefined) {
    return <p className="text-xs text-slate-400">Loading the full ingredient path…</p>;
  }
  if (plan === null) {
    return <p className="text-xs text-slate-400">No sourced ingredient path is available for this action.</p>;
  }
  const steps = plan.steps || [];
  const sustainedSeconds = plan.sustainedSeconds === undefined
    ? (plan.activeSeconds ?? plan.seconds)
    : plan.sustainedSeconds;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
        <span>
          {plan.item ? 'Sell' : 'Run'}{' '}
          <span className="font-bold text-amber-300">{fmtExact(plan.itemsToSell)}</span>{' '}
          {plan.item ? plan.itemName || row.action.name : `× ${row.action.name}`}
        </span>
        {plan.itemPerAction > 1 && (
          <span>{fmtExact(plan.actions)} crafts × {fmtQty(plan.itemPerAction)}</span>
        )}
        {useBankItems && plan.fromBank > 0 && (
          <span className="text-sky-300">
            {fmtExact(plan.fromBank)} already in bank · {fmtExact(plan.toCraft)} to make
          </span>
        )}
        <span className="text-emerald-400">
          Active: {plan.instant ? 'Instant' : fmtTime((plan.activeSeconds ?? plan.seconds) / 3600)}
        </span>
        <span className="text-teal-300">
          Sustained: {sustainedSeconds == null
            ? 'not sustainable'
            : plan.sustainedInstant
              ? 'Instant'
              : fmtTime(sustainedSeconds / 3600)}
        </span>
      </div>
      {steps.length === 0 ? (
        <p className="text-[11px] text-slate-400">
          {plan.itemsToSell > 0 && plan.toCraft === 0
            ? 'Everything needed is already in the unprotected bank.'
            : 'No resources are needed for this target.'}
        </p>
      ) : (
        <div className="border-l border-slate-700 pl-3 space-y-1.5">
          {steps.map((step, index) => (
            <div key={`${step.key}-${index}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
              <span className="text-slate-400">{index + 1}.</span>
              <span className="font-medium text-slate-200">{step.name}</span>
              {step.skill && <span className="text-slate-400">({step.skill})</span>}
              <span className="text-slate-400">
                {step.kind === 'shop' ? 'Buy' : step.kind === 'passive' ? 'Gather' : actionVerb(step.skill)}{' '}
                {fmtExact(step.remaining)} {step.itemName || step.name}
                {step.bankUsed > 0 && ` (of ${fmtExact(step.required)} needed)`}
              </span>
              {step.bankUsed > 0 && (
                <span className="text-sky-300">{fmtExact(step.bankUsed)} from bank</span>
              )}
              <span className="text-slate-400">
                {step.kind === 'passive'
                  ? 'passive supply'
                  : step.seconds > 0
                    ? fmtTime(step.seconds / 3600)
                    : 'instant'}
              </span>
              {bonusSummary(step.bonuses).length > 0 && (
                <span className="basis-full text-[10px] text-violet-300/90">
                  Bonuses:{' '}
                  {bonusSummary(step.bonuses).map((bonus, i) => (
                    <span key={bonus.text} title={bonus.title}>
                      {i > 0 ? ', ' : ''}{bonus.text}
                    </span>
                  ))}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function GoldOptimizerWorkspace({ state, allActions, items, fetchGoldPlan, saveSkills }) {
  const [targetGp, setTargetGp] = useState(500000);
  // Availability comes from the loaded save, not from Profile & Bank's what-if edits.
  const availabilitySkills = saveSkills && Object.keys(saveSkills).length > 0 ? saveSkills : state.skills;
  // 'total' = current GP counts toward the target | 'earn' = the target is the amount to earn
  const [goalMode, setGoalMode] = useState('total');
  const [onlyUnlocked, setOnlyUnlocked] = useState(true);
  const [useBankItems, setUseBankItems] = useState(false);
  const [rateMode, setRateMode] = useState('active'); // 'active' | 'sustained'
  const [subTab, setSubTab] = useState('loops'); // 'loops' | 'bank'
  const [plans, setPlans] = useState({});
  const [plansError, setPlansError] = useState('');
  const [rowPlanErrors, setRowPlanErrors] = useState({});
  const [expanded, setExpanded] = useState(null);

  const rankedLoops = useMemo(() => {
    return allActions
      .map((action) => {
        if (!action.rates) return null;
        const meetsLevel = (availabilitySkills[action.skill]?.level || 1) >= action.level;
        const availableNow = meetsLevel && (!action.rawId || action.unlocked === true);
        if (onlyUnlocked && !availableNow) return null;

        const futureRate = Number.isFinite(action.futureGpHr)
          ? action.futureGpHr
          : action.futureGoldRates?.activeGpHr;
        const useFutureRate = !onlyUnlocked && !availableNow &&
          (Number.isFinite(action.futureGpHr) || Number.isFinite(action.futureGoldRates?.activeGpHr));
        const gold = useFutureRate ? action.futureGoldRates : action.goldRates;
        const fallback = useFutureRate ? futureRate : action.rates.netGpHr;
        const active = gold ? gold.activeGpHr : fallback;
        const sustained = gold ? gold.sustainedGpHr : fallback;
        const goldCycle = gold ? gold.activeCycleSec : null;
        return {
          action,
          ...action.rates,
          netGpHr: fallback,
          activeGpHr: Number.isFinite(active) ? active : 0,
          sustainedGpHr: Number.isFinite(sustained) ? sustained : 0,
          goldCycleSec: Number.isFinite(goldCycle) ? goldCycle : null,
          futureMethod: useFutureRate,
          unlockRequirements: action.unlockRequirements || [],
        };
      })
      .filter((row) => row && (row.activeGpHr > 0 || row.sustainedGpHr > 0))
      .sort((a, b) => b.activeGpHr - a.activeGpHr);
  }, [allActions, onlyUnlocked, availabilitySkills]);

  const bestLoopGpHr = rankedLoops[0]?.activeGpHr || 0;
  const currentGp = state.gp || 0;
  const remainingGp = goalMode === 'total'
    ? Math.max(0, targetGp - currentGp)
    : Math.max(0, targetGp);

  // Only unprotected bank stacks are available as free ingredients for the bank-assisted plan.
  const bankStock = useMemo(() => {
    if (!useBankItems) return {};
    const stock = {};
    Object.entries(state.bank).forEach(([itemId, qty]) => {
      if (!(qty > 0) || state.keepList[itemId]) return;
      const rawId = items[itemId]?.rawId;
      if (rawId) stock[rawId] = (stock[rawId] || 0) + qty;
    });
    return stock;
  }, [useBankItems, state.bank, state.keepList, items]);

  const planRequests = useMemo(() => {
    const requests = new Map();
    const add = (rows) => rows.forEach((row) => {
      if (row.action.actionKey && !requests.has(row.action.actionKey)) {
        requests.set(row.action.actionKey, { key: row.action.actionKey, future: row.futureMethod });
      }
    });
    add(rankedLoops.slice(0, 60));
    add([...rankedLoops].sort((a, b) => b.sustainedGpHr - a.sustainedGpHr).slice(0, 60));
    return [...requests.values()];
  }, [rankedLoops]);

  useEffect(() => {
    if (!fetchGoldPlan || planRequests.length === 0) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetchGoldPlan({ actions: planRequests, targetGp: remainingGp, bank: bankStock })
        .then((next) => {
          if (!cancelled) {
            const incoming = next || {};
            setPlans((prev) => ({ ...prev, ...incoming }));
            setRowPlanErrors((prev) => {
              const nextErrors = { ...prev };
              Object.keys(incoming).forEach((key) => delete nextErrors[key]);
              return nextErrors;
            });
            setPlansError('');
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setPlansError(err.message || 'the gold-plan request failed');
          }
        });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fetchGoldPlan, planRequests, remainingGp, bankStock]);

  // Fetch a single expanded row on demand. Its failure stays scoped to that row, even if the row was
  // outside the prefetched top methods.
  useEffect(() => {
    if (!fetchGoldPlan || !expanded) return undefined;
    const row = rankedLoops.find((candidate) => candidate.action.id === expanded);
    const key = row?.action.actionKey;
    if (!key) return undefined;
    let cancelled = false;
    fetchGoldPlan({
      actions: [{ key, future: Boolean(row.futureMethod) }],
      targetGp: remainingGp,
      bank: bankStock,
    })
      .then((next) => {
        if (cancelled) return;
        const plan = next && Object.prototype.hasOwnProperty.call(next, key) ? next[key] : null;
        setPlans((prev) => ({ ...prev, [key]: plan }));
        setRowPlanErrors((prev) => {
          if (!(key in prev)) return prev;
          const nextErrors = { ...prev };
          delete nextErrors[key];
          return nextErrors;
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setRowPlanErrors((prev) => ({
            ...prev,
            [key]: err.message || 'the gold-plan request failed',
          }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [expanded, rankedLoops, fetchGoldPlan, remainingGp, bankStock]);

  const activePlans = useMemo(
    () => (fetchGoldPlan && planRequests.length > 0 ? plans : {}),
    [fetchGoldPlan, planRequests, plans]
  );
  const displayLoops = useMemo(() => {
    const rows = rankedLoops
      .map((row) => {
        const plan = row.action.actionKey ? activePlans[row.action.actionKey] : null;
        const baseRate = rateMode === 'active' ? row.activeGpHr : row.sustainedGpHr;
        return {
          ...row,
          plan,
          displayGpHr: useBankItems && plan ? planRate(plan, rateMode) : baseRate,
        };
      })
      .filter((row) => row.displayGpHr > 0);
    if (useBankItems || rateMode === 'sustained') rows.sort((a, b) => b.displayGpHr - a.displayGpHr);
    return rows;
  }, [rankedLoops, activePlans, useBankItems, rateMode]);

  // Bank liquidation analysis
  const liquidationRows = useMemo(() => {
    const rows = [];
    Object.entries(state.bank).forEach(([itemId, qty]) => {
      if (!qty || qty <= 0) return;
      const item = items[itemId];
      if (!item || !item.sell) return;
      const protectedItem = !!state.keepList[itemId];
      const rawValue = item.sell * qty;

      // Per-completion input use (after the save's preservation), net GP and full-cycle time are the engine's.
      // An action with an input the save has no source for (`missingInput`) can't be run, so it isn't offered.
      const consumers = allActions.filter(
        (a) =>
          (availabilitySkills[a.skill]?.level || 1) >= a.level &&
          (!a.rawId || a.unlocked === true) &&
          !a.rates?.missingInput &&
          a.rates?.inputsPerAction?.[itemId] > 0
      );

      let bestProc = null;
      consumers.forEach((c) => {
        const { inputsPerAction, grossGpPerAction, netGpPerAction, interval, totalCycleSec } = c.rates;
        const actions = Math.floor(qty / inputsPerAction[itemId]);
        const netPerAction = Number.isFinite(netGpPerAction) ? netGpPerAction : grossGpPerAction;
        if (actions <= 0 || !(netPerAction > 0)) return;

        // The engine's net GP and total cycle already include the whole chain from raw resources to the
        // final item (mining, smelting/cutting, then crafting) with this save's bonuses. Compare that with
        // selling this bank stack raw, so processing is not made to look better by hiding its upstream time.
        const cycleSec = Number.isFinite(totalCycleSec) && totalCycleSec > 0 ? totalCycleSec : interval;
        const procVal = actions * netPerAction;
        const hrs = (actions * cycleSec) / 3600;
        const processingHrs = (actions * interval) / 3600;
        const extraProfit = procVal - rawValue;
        const marginalGpHr = hrs > 0 ? extraProfit / hrs : 0;
        if (!bestProc || marginalGpHr > bestProc.marginalGpHr) {
          bestProc = { recipeName: c.name, procVal, extraProfit, hrs, processingHrs, marginalGpHr };
        }
      });

      rows.push({
        itemId,
        name: item.name,
        qty,
        protectedItem,
        keepReason: state.keepReasons?.[itemId] || '',
        rawValue,
        bestProc,
      });
    });
    return rows.sort((a, b) => Number(a.protectedItem) - Number(b.protectedItem) || b.rawValue - a.rawValue);
  }, [state.bank, state.keepList, state.keepReasons, availabilitySkills, allActions, items]);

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

  const top8 = displayLoops.slice(0, 8);
  const maxChartGp = top8.find((row) => Number.isFinite(row.displayGpHr))?.displayGpHr || 1;
  const rateTitle = rateMode === 'active'
    ? (useBankItems ? 'Bank-assisted Active GP/hr' : 'Net GP/hr')
    : (useBankItems ? 'Bank-assisted Sustained GP/hr' : 'Sustained GP/hr');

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
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center flex-wrap gap-2">
            <label htmlFor="gold-target" className="text-xs text-slate-400 font-medium">
              Target GP:
            </label>
            <input
              id="gold-target"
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

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={onlyUnlocked}
                onChange={(e) => setOnlyUnlocked(e.target.checked)}
                className="accent-amber-500"
              />
              Unlocked Only
            </label>
            <button
              type="button"
              aria-pressed={useBankItems}
              onClick={() => setUseBankItems((prev) => !prev)}
              title="Use unprotected bank items as ingredients for gold methods"
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                useBankItems
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-[#0b0f17] text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              Use Bank Items
            </button>
            {plansError && (
              <span className="text-[11px] text-rose-300" title={plansError}>
                Plan update failed
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
          <span className="text-xs text-slate-400 font-medium">Goal basis:</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Goal basis">
            <button
              type="button"
              aria-pressed={goalMode === 'total'}
              onClick={() => setGoalMode('total')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                goalMode === 'total'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-[#0b0f17] text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              Target total gold
            </button>
            <button
              type="button"
              aria-pressed={goalMode === 'earn'}
              onClick={() => setGoalMode('earn')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                goalMode === 'earn'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-[#0b0f17] text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              Gold to earn
            </button>
          </div>
          <span className="text-[11px] text-slate-400">
            {goalMode === 'total'
              ? `Current GP (${fmtNum(currentGp)}) counts toward the target.`
              : `Current GP (${fmtNum(currentGp)}) is ignored; earn the full target amount.`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
          <span className="text-xs text-slate-400 font-medium">Rate basis:</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rate basis">
            <button
              type="button"
              aria-pressed={rateMode === 'active'}
              onClick={() => setRateMode('active')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                rateMode === 'active'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-[#0b0f17] text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              Active Skill Time
            </button>
            <button
              type="button"
              aria-pressed={rateMode === 'sustained'}
              onClick={() => setRateMode('sustained')}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                rateMode === 'sustained'
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : 'bg-[#0b0f17] text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              Sustained (24/7)
            </button>
          </div>
          <span className="text-[11px] text-slate-400">
            {rateMode === 'active'
              ? 'Counts only active gathering and crafting; passive crops, animals and the Grain Mill are treated as already supplied.'
              : 'Limits GP/hr to one plot or animal per passive ingredient for a continuous 24/7 loop.'}
          </span>
        </div>
      </div>

      {subTab === 'loops' ? (
        <>
          {/* Horizontal Bar Chart */}
          <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-white">
              Top Sustainable Methods ({rateTitle})
            </h3>
            <p className="text-[11px] text-slate-400">
              {useBankItems
                ? 'Bank-assisted rates use unprotected bank items as free ingredients; protected stacks are excluded.'
                : rateMode === 'active'
                  ? 'Active GP/hr uses the full active ingredient chain with this save’s bonuses; passive produce is free.'
                  : 'Sustained GP/hr limits that chain to one plot or animal per passive ingredient.'}{' '}
              Full Cycle is the time per finished item; the goal only changes the time estimate.{' '}
              {goalMode === 'total' ? 'Current' : 'Current (ignored)'} GP: {fmtNum(currentGp)} ·
              {' '}unprotected bank value: {fmtNum(bankValueAvailable)} · remaining after selling it: {fmtNum(remainingAfterBank)}.
            </p>
            <div className="space-y-2.5">
              {top8.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No sellable methods are available for these filters. Check live save sync and item sale values.
                </p>
              ) : top8.map((row) => {
                const pct = row.displayGpHr === Infinity
                  ? 100
                  : Math.max(4, (row.displayGpHr / maxChartGp) * 100);
                return (
                  <div key={row.action.id} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-200 font-medium">
                        {row.action.name}{' '}
                        <span className="text-slate-400">({row.action.skill} Lv {row.action.level})</span>
                        {row.futureMethod && (
                          <span className="ml-2 rounded border border-violet-400/30 bg-violet-400/10 px-1.5 py-0.5 text-[10px] text-violet-200">
                            Future unlock
                          </span>
                        )}
                      </span>
                      <span className="text-amber-300 font-bold">{fmtRate(row.displayGpHr)} GP/hr</span>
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
                  <th scope="col" className="py-2 pr-3">Method</th>
                  <th scope="col" className="py-2 pr-3">Skill / Lv</th>
                  <th scope="col" className="py-2 pr-3 text-right">{rateTitle}</th>
                  <th scope="col" className="py-2 pr-3 text-right">To Sell</th>
                  <th scope="col" className="py-2 pr-3 text-right" title="Raw materials, every intermediate step, then one final item">
                    Full Cycle
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">
                    {goalMode === 'total' ? 'Time for' : 'Time to earn'} {fmtNum(remainingGp)} GP
                  </th>
                  <th scope="col" className="py-2 pr-3 text-right">XP/hr</th>
                  <th scope="col" className="py-2 text-right">Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {displayLoops.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-4 text-center text-slate-400">
                      No sustainable methods match the current filters.
                    </td>
                  </tr>
                )}
                {displayLoops.slice(0, 20).map((r) => {
                  const fallbackUnit = r.action.outputItem
                    ? items[r.action.outputItem]?.sell || (r.grossGpPerAction || 0) / (r.action.outputQty || 1)
                    : r.grossGpPerAction || r.netGpPerAction;
                  const fallbackQty = fallbackUnit > 0 ? Math.ceil(remainingGp / fallbackUnit) : null;
                  const qty = r.plan ? r.plan.itemsToSell : fallbackQty;
                  const isItem = r.plan ? Boolean(r.plan.item) : Boolean(r.action.outputItem);
                  return (
                    <Fragment key={r.action.id}>
                      <tr className="hover:bg-slate-800/30">
                        <td className="py-2.5 pr-3 font-semibold text-white">
                          {r.action.name}
                          {r.futureMethod && (
                            <div className="mt-0.5 text-[10px] font-normal text-violet-200">
                              Future unlock: {r.unlockRequirements.join(', ') || 'skill levels / other requirements'}
                            </div>
                          )}
                          <button
                            type="button"
                            aria-expanded={expanded === r.action.id}
                            onClick={() => setExpanded(expanded === r.action.id ? null : r.action.id)}
                            className="mt-1 block text-[10px] font-normal text-amber-300/80 hover:text-amber-200 underline decoration-dotted"
                          >
                            {expanded === r.action.id ? 'Hide resources & path' : 'Resources & path'}
                          </button>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-400">
                          {r.action.skill} {r.action.level}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-bold text-amber-300">
                          {fmtRate(r.displayGpHr)}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-slate-200">
                          {qty == null ? '—' : (
                            <div>
                              <span>{fmtExact(qty)}</span>
                              <span className="ml-1 text-[10px] text-slate-400">{isItem ? 'items' : 'runs'}</span>
                              {useBankItems && r.plan?.fromBank > 0 && (
                                  <div className="text-[10px] text-sky-300">
                                    {fmtExact(r.plan.fromBank)} bank · {fmtExact(r.plan.toCraft)} craft
                                  </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-slate-300">
                          {r.futureMethod || (r.goldCycleSec ?? r.totalCycleSec) == null ? '—' : (
                            <span
                              title={`Inputs: ${fmtTime((r.upstreamTimePerAction || 0) / 3600)} + final action: ${fmtTime((r.interval || 0) / 3600)}`}
                            >
                              {fmtTime((r.goldCycleSec ?? r.totalCycleSec) / 3600)}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-emerald-400">
                          {useBankItems && r.plan
                            ? (rateMode === 'sustained'
                                ? (r.plan.sustainedSeconds == null
                                    ? '—'
                                    : r.plan.sustainedInstant
                                      ? 'Instant'
                                      : fmtTime(r.plan.sustainedSeconds / 3600))
                                : (r.plan.instant ? 'Instant' : fmtTime(r.plan.activeSeconds / 3600)))
                            : r.displayGpHr === Infinity
                              ? 'Instant'
                              : r.displayGpHr > 0
                                ? fmtTime(remainingGp / r.displayGpHr)
                                : '—'}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-sky-300">
                          {r.selfSufficientXpHr == null ? '—' : fmtNum(r.selfSufficientXpHr)}
                        </td>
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
                      {expanded === r.action.id && (
                        <tr className="bg-[#0b0f17]/60">
                          <td colSpan={8} className="px-3 py-3">
                            <ResourcePath
                              row={r}
                              plan={r.plan}
                              useBankItems={useBankItems}
                              loadError={r.plan === undefined ? rowPlanErrors[r.action.actionKey] : null}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        /* Bank Liquidation Tab */
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>
              Goal shortfall: {fmtNum(remainingGp)} GP{goalMode === 'earn' ? ' to earn (current GP ignored)' : ''}.
              {' '}The sell plan uses unprotected stacks first; protected items are excluded. Best Processing values the
              full ingredient chain with this save&apos;s bonuses.
              {bestLoopGpHr > 0 && ` Best sustainable method: ${fmtNum(bestLoopGpHr)} GP/hr.`}
            </span>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th scope="col" className="py-2 pr-3">Item (Qty)</th>
                <th scope="col" className="py-2 pr-3 text-right">Raw Value</th>
                <th scope="col" className="py-2 pr-3 text-right">Sell Toward Goal</th>
                <th scope="col" className="py-2 pr-3 text-right">GP Toward Goal</th>
                <th scope="col" className="py-2 pr-3">Best Processing</th>
                <th scope="col" className="py-2 pr-3 text-right">Extra Profit</th>
                <th scope="col" className="py-2 pr-3 text-right" title="Extra profit over a raw sale, divided by the full production time">
                   Full-Chain GP/hr
                 </th>
                <th scope="col" className="py-2 text-right">Recommendation</th>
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
                      {row.protectedItem && row.keepReason && (
                        <div className="mt-1 max-w-xs text-[10px] font-normal text-sky-200/80">
                          Keep reason: {row.keepReason}
                        </div>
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
                      {row.bestProc ? (
                        <span title={`Full chain: ${fmtTime(row.bestProc.hrs)}; processing only: ${fmtTime(row.bestProc.processingHrs)}`}>
                          {row.bestProc.recipeName} ({fmtTime(row.bestProc.hrs)})
                        </span>
                      ) : '—'}
                    </td>
                    <td className={`py-2.5 pr-3 text-right ${row.bestProc?.extraProfit < 0 ? 'text-rose-300' : 'text-emerald-400'}`}>
                      {row.bestProc ? fmtSigned(row.bestProc.extraProfit) : '—'}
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

export default GoldOptimizerWorkspace;
