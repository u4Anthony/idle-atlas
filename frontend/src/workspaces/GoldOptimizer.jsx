import { useState, useMemo } from 'react';
import { Lock } from 'lucide-react';
import { getEffectiveModifiers, getActionInterval, evaluateAction } from '../legacyMath';
import { fmtNum, fmtExact, fmtTime } from '../format';
import { DEFAULT_ITEMS } from '../data/defaults';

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

export default GoldOptimizerWorkspace;
