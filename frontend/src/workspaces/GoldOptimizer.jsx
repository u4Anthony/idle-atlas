import { useEffect, useMemo, useState } from 'react';
import BankLiquidationTable from './gold/BankLiquidationTable';
import GoldControls from './gold/GoldControls';
import GoldLoopChart from './gold/GoldLoopChart';
import GoldLoopsTable from './gold/GoldLoopsTable';

// ============================================================================
// WORKSPACE 2: GOLD-MAKING OPTIMIZER
// ============================================================================

// Every rate here is the engine's (`action.rates`, from the profile or /api/melvor/rates): the tab only ranks,
// filters and adds them up. Target quantities and bank-adjusted resource paths come from /api/melvor/gold-plan.
const planRate = (plan, mode) => (mode === 'sustained'
  ? (plan?.sustainedInstant ? Infinity : plan?.sustainedGpHr ?? 0)
  : (plan?.instant ? Infinity : plan?.activeGpHr ?? plan?.gpPerHour ?? 0));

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

      <GoldControls
        targetGp={targetGp}
        setTargetGp={setTargetGp}
        onlyUnlocked={onlyUnlocked}
        setOnlyUnlocked={setOnlyUnlocked}
        useBankItems={useBankItems}
        setUseBankItems={setUseBankItems}
        plansError={plansError}
        goalMode={goalMode}
        setGoalMode={setGoalMode}
        rateMode={rateMode}
        setRateMode={setRateMode}
        currentGp={currentGp}
      />

      {subTab === 'loops' ? (
        <>
          <GoldLoopChart
            top8={top8}
            maxChartGp={maxChartGp}
            rateTitle={rateTitle}
            useBankItems={useBankItems}
            rateMode={rateMode}
            goalMode={goalMode}
            currentGp={currentGp}
            bankValueAvailable={bankValueAvailable}
            remainingAfterBank={remainingAfterBank}
          />
          <GoldLoopsTable
            displayLoops={displayLoops}
            rateTitle={rateTitle}
            goalMode={goalMode}
            remainingGp={remainingGp}
            items={items}
            useBankItems={useBankItems}
            rateMode={rateMode}
            expanded={expanded}
            setExpanded={setExpanded}
            rowPlanErrors={rowPlanErrors}
          />
        </>
      ) : (
        <BankLiquidationTable
          liquidationPlan={liquidationPlan}
          bestLoopGpHr={bestLoopGpHr}
          goalMode={goalMode}
          remainingGp={remainingGp}
        />
      )}
    </div>
  );
}

export default GoldOptimizerWorkspace;
