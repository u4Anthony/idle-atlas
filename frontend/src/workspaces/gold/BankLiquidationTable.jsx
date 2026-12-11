import { Lock } from 'lucide-react';
import { fmtNum, fmtSigned, fmtExact, fmtTime } from '../../format';

export default function BankLiquidationTable({ liquidationPlan, bestLoopGpHr, goalMode, remainingGp }) {
  return (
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
  );
}
