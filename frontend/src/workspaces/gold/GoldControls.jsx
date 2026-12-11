import { fmtNum } from '../../format';

export default function GoldControls({
  targetGp,
  setTargetGp,
  onlyUnlocked,
  setOnlyUnlocked,
  useBankItems,
  setUseBankItems,
  plansError,
  goalMode,
  setGoalMode,
  rateMode,
  setRateMode,
  currentGp,
}) {
  return (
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
  );
}
