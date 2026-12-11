import { fmtNum } from '../../format';
import { fmtRate } from './shared';

export default function GoldLoopChart({
  top8,
  maxChartGp,
  rateTitle,
  useBankItems,
  rateMode,
  goalMode,
  currentGp,
  bankValueAvailable,
  remainingAfterBank,
}) {
  return (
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
  );
}
