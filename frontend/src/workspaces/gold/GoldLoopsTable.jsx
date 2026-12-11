import { Fragment } from 'react';
import { fmtNum, fmtExact, fmtTime } from '../../format';
import ResourcePath from './ResourcePath';
import { fmtRate } from './shared';

export default function GoldLoopsTable({
  displayLoops,
  rateTitle,
  goalMode,
  remainingGp,
  items,
  useBankItems,
  rateMode,
  expanded,
  setExpanded,
  rowPlanErrors,
}) {
  return (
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
  );
}
