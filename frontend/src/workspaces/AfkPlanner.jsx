import { useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { fmtNum, fmtExact, fmtTime } from '../format';
import KpiCard from '../ui/KpiCard.jsx';
import PetKpi from '../ui/PetKpi.jsx';

// ============================================================================
// WORKSPACE 3: OFFLINE / AFK PLANNER
// ============================================================================

// The session comes from the engine (GET /api/melvor/afk): the save's bank and levels, the engine's rates.
function AfkPlannerWorkspace({ liveSync }) {
  const [hours, setHours] = useState(8);
  const [selectedActionId, setSelectedActionId] = useState('auto');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const { fetchAfk, selectedSaveId, lastSyncedAt } = liveSync;

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchAfk({ hours, action: selectedActionId });
        if (!cancelled) setResult(res);
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fetchAfk, hours, selectedActionId, selectedSaveId, lastSyncedAt, attempt]);

  const options = result?.options || [];
  const actionSkills = [...new Set(options.map((action) => action.skill))];
  const sim = result?.session || null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Offline / AFK Session Planner</h2>
        <p className="text-xs text-slate-400">
          Calculate exact bank depletion times up to Melvor Idle 2's 24-hour offline cap. Uses the save’s bank,
          levels and bonuses; what-if edits in Profile &amp; Bank don’t apply here.
          {loading && result && (
            <span className="ml-2 inline-flex items-center gap-1 text-sky-400">
              <Loader2 size={11} className="animate-spin" /> Updating…
            </span>
          )}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#131a26] border border-slate-800 rounded-2xl p-4">
        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <label htmlFor="afk-window-hours" className="text-slate-400 uppercase tracking-wider">AFK Window</label>
            <span className="font-bold text-amber-300">{hours} Hours</span>
          </div>
          <input
            id="afk-window-hours"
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
                type="button"
                aria-pressed={hours === h}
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
          <label htmlFor="afk-activity" className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Activity</label>
          <select
            id="afk-activity"
            value={selectedActionId}
            onChange={(e) => setSelectedActionId(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          >
            <option value="auto">Auto-Recommend Best Uninterrupted AFK Action</option>
            {actionSkills.map((skill) => (
              <optgroup key={skill} label={skill}>
                {options.filter((action) => action.skill === skill).map((action) => (
                  <option key={action.id} value={action.id}>
                    [Lv {action.level}] {action.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {result && options.length === 0 && (
            <p className="mt-2 text-xs text-slate-400">No unlocked actions were found in the current save.</p>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span>AFK session unavailable: {error}</span>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="flex items-center gap-1.5 rounded-md border border-rose-400/40 px-2 py-1 font-semibold text-rose-100 hover:bg-rose-500/10"
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      )}
      {!result && !error && (
        <div role="status" className="p-4 rounded-2xl bg-[#131a26] border border-slate-800 text-xs text-sky-300 flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Simulating the session from your save…
        </div>
      )}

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
                <span className="font-bold">{sim.actionName}</span> will run cleanly for the entire <span className="font-bold">{hours}h</span> window without stalling!
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard label="Expected XP" value={fmtNum(sim.totalXp)} sub={`+${sim.levelsGained} lvls (→ Lv ${sim.endLevel})`} accent="text-sky-400" />
            <KpiCard label="Actions Completed" value={fmtExact(sim.actualActions)} sub={`${sim.interval.toFixed(2)}s / act`} accent="text-slate-200" />
            <KpiCard label="Gross GP Value" value={fmtNum(sim.totalGp)} sub="Outputs / drops" accent="text-amber-400" />
            <PetKpi pet={sim.pet} chance={sim.petChance} decimals={2} />
          </div>
        </>
      )}
    </div>
  );
}

export default AfkPlannerWorkspace;
