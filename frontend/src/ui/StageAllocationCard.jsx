import { useState } from 'react';
import { fmtNum, fmtExact, fmtTime } from '../format';

function StageAllocationCard({ title, stages, totalHours, note, warning, future = false }) {
  const [activeStage, setActiveStage] = useState(null);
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
      <div className="relative pt-7">
        <div className="absolute left-0 top-0 text-[10px] text-slate-400" role="status" aria-live="polite">
          {activeStage != null && stages[activeStage] ? (
            <>
              <strong className="text-slate-200">{stages[activeStage].actionName}</strong>
              {' '}· Lv {stages[activeStage].fromLvl} → {stages[activeStage].toLvl}
              {' '}· {fmtTime(stages[activeStage].hours)}
              {' '}({(totalHours > 0 ? (stages[activeStage].hours / totalHours) * 100 : 100 / stages.length).toFixed(1)}%)
              {' '}· {fmtNum(stages[activeStage].xpHr)} XP/hr
            </>
          ) : (
            <span className="text-slate-400">Hover or focus a stage for its time and rate.</span>
          )}
        </div>
        <div
          className="w-full h-4 rounded-full overflow-hidden bg-[#0b0f17] flex"
          aria-label="Stage time allocation"
          onMouseLeave={() => setActiveStage(null)}
        >
          {stages.map((stage, index) => {
            const pct = totalHours > 0 ? (stage.hours / totalHours) * 100 : 100 / stages.length;
            return (
              <button
                key={`${stage.fromLvl}-${stage.toLvl}-${index}`}
                type="button"
                style={{ width: `${pct}%` }}
                className={`${colors[index % colors.length]} h-full transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  activeStage != null && activeStage !== index ? 'opacity-45' : 'opacity-100'
                }`}
                aria-label={`${stage.actionName}: ${fmtTime(stage.hours)}, ${fmtNum(stage.xpHr)} XP per hour`}
                onMouseEnter={() => setActiveStage(index)}
                onFocus={() => setActiveStage(index)}
                onBlur={() => setActiveStage(null)}
              />
            );
          })}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="text-slate-400 border-b border-slate-800">
            <tr>
              <th scope="col" className="py-2 pr-3">Stage</th>
              <th scope="col" className="py-2 pr-3">Optimal Action & Resources</th>
              <th scope="col" className="py-2 pr-3 text-right">XP</th>
              <th scope="col" className="py-2 pr-3 text-right">Actions</th>
              <th scope="col" className="py-2 pr-3 text-right">XP/hr</th>
              <th scope="col" className="py-2 text-right">Time</th>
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
                  <th scope="col" className="py-1.5 pr-3">Material</th>
                  <th scope="col" className="py-1.5 px-3 text-right">Required total</th>
                  <th scope="col" className="py-1.5 px-3 text-right">In bank</th>
                  <th scope="col" className="py-1.5 px-3 text-right">Passive</th>
                  <th scope="col" className="py-1.5 pl-3 text-right">Shop bought</th>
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

export default StageAllocationCard;
