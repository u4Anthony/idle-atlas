import { useState, useEffect, useMemo } from 'react';
import { Layers, Zap, Package, Loader2, RefreshCw, AlertTriangle, RotateCcw } from 'lucide-react';
import { maxLevel } from '../xpTable';
import { fmtNum, fmtExact, fmtTime } from '../format';
import PetKpi from '../ui/PetKpi.jsx';
import StageAllocationCard from '../ui/StageAllocationCard.jsx';
import KpiCard from '../ui/KpiCard.jsx';

// ============================================================================
// WORKSPACE 1: SKILL LEVELING OPTIMIZER
// ============================================================================

// Every number on this tab is the engine's plan (GET /api/melvor/plan). While it loads, fails or sync is paused,
// the tab says so; it never shows an estimate of its own.
function SkillLevelingWorkspace({
  state,
  skills = [],
  liveCatalog,
  liveSync,
  liveSyncEnabled,
  onUpdateSkillLevel,
  onResetSkillLevel,
  onResetEphemeralSkill,
}) {
  const [skillChoice, setSkillChoice] = useState('');
  const [targetLevel, setTargetLevel] = useState(80);
  const selectedSkill = skills.some((skill) => skill.id === skillChoice)
    ? skillChoice
    : skills[0]?.id || 'Woodcutting';
  const [mode, setMode] = useState('bank_first');
  const [livePlan, setLivePlan] = useState(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const xpTable = liveCatalog?.xpTable;
  // The highest target the engine's planner accepts (the profile's plannerMaxLevel); the XP table goes further.
  const plannerMax = liveCatalog?.plannerMaxLevel || maxLevel(xpTable);

  // The tab shows the player's current (possibly what-if) level. Profile & Bank edits are explicit
  // overrides, and a plan uses those overrides; non-edited skills still follow the live save.
  const saveSkills = liveCatalog?.saveSkills;
  const levelOf = (id) => state.skills[id]?.level || saveSkills?.[id]?.level || 1;
  const selectSkill = (skillId) => {
    if (skillId !== selectedSkill) onResetEphemeralSkill(selectedSkill);
    setSkillChoice(skillId);
  };
  const currentSkill = useMemo(
    () => state.skills[selectedSkill] || saveSkills?.[selectedSkill] || { level: 1, xp: 0 },
    [state.skills, saveSkills, selectedSkill]
  );
  const saveLevel = saveSkills?.[selectedSkill]?.level;
  const overrideSource = state.skillOverrides?.[selectedSkill];
  const minTarget = Math.min(currentSkill.level + 1, plannerMax);
  const planLevels = useMemo(() => Object.fromEntries(
    Object.keys(state.skillOverrides || {})
      .map((skillId) => [skillId, state.skills[skillId]?.level])
      .filter(([, level]) => Number.isFinite(level))
  ), [state.skills, state.skillOverrides]);
  const planLevelsKey = JSON.stringify(planLevels);
  const {
    selectedSaveId,
    lastSyncedAt,
    fetchPlan: fetchLivePlan,
  } = liveSync;
  useEffect(() => {
    if (!fetchLivePlan) return;
    if (targetLevel <= (currentSkill.level || 1)) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setPlanLoading(true);
      setPlanError(null);
      try {
        const res = await fetchLivePlan({
          skill: selectedSkill,
          target: targetLevel,
          mode,
          levels: planLevels,
        });
        if (res?.availablePlan && !res.availablePlan.ok) {
          throw new Error(res.availablePlan.error || 'The live planner could not build this route.');
        }
        if (!cancelled) setLivePlan({ ...res, mode, levelsKey: planLevelsKey });
      } catch (err) {
        if (!cancelled) {
          setPlanError({ message: err.message, validRange: err.validRange || null });
          setLivePlan(null);
        }
      } finally {
        if (!cancelled) setPlanLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    selectedSaveId,
    lastSyncedAt,
    fetchLivePlan,
    selectedSkill,
    targetLevel,
    mode,
    currentSkill.level,
    planLevels,
    planLevelsKey,
    attempt,
  ]);

  const nothingToPlan = targetLevel <= (currentSkill.level || 1);
  // The last plan received for exactly this skill, target and mode.
  const matchingPlan = Boolean(
    livePlan
    && livePlan.availablePlan?.ok
    && livePlan.skill === selectedSkill
    && livePlan.targetLevel === targetLevel
    && livePlan.mode === mode
    && livePlan.levelsKey === planLevelsKey
    && !nothingToPlan
  );
  const hasLivePlan = matchingPlan && liveSyncEnabled && !planError;
  const showPausedPlan = matchingPlan && !liveSyncEnabled && !planError;
  const planState = nothingToPlan
    ? 'nothing'
    : hasLivePlan || showPausedPlan
    ? 'plan'
    : planError?.validRange
    ? 'range'
    : planError
    ? 'error'
    : 'loading';

  const activePlan = planState === 'plan' ? livePlan.availablePlan : null;
  const futurePlan = planState === 'plan' ? livePlan.futurePlan : null;
  const stages = activePlan?.stages || [];
  const remainingXp = activePlan?.remainingXp || 0;
  const totalHours = activePlan?.totalHours || 0;
  const totalActions = activePlan?.totalActions || 0;
  const effectiveXpHr = activePlan?.effectiveXpHr || 0;

  const skillBonuses = liveCatalog?.bonusesBySkill?.[selectedSkill];
  const globalBonuses = liveCatalog?.bonusesBySkill?.Global;
  const skillMasteryRank = liveCatalog?.masteryRanks?.[selectedSkill];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            Skill Leveling Optimizer
            {hasLivePlan && (
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Live Save Engine
              </span>
            )}
            {showPausedPlan && (
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-500/15 text-slate-300 border border-slate-500/30">
                Last Plan · Sync Paused
              </span>
            )}
          </h2>
          <p className="text-xs text-slate-400">
            Plans use your other skill levels, unlocked Astrology bonuses, available actions and bank resources.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Plan mode">
          {[
            { id: 'bank_first', label: 'Available Now · Use Bank' },
            { id: 'self_sufficient', label: 'Available Now · Gather/Buy' },
            { id: 'no_shop', label: 'Available Now · No Shop' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition border ${
                mode === m.id
                  ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                  : 'bg-[#131a26] text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Controls Card */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-[#131a26] border border-slate-800 rounded-2xl p-4">
        <div>
          <label htmlFor="skill-leveling-target-skill" className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Target Skill</label>
          <select
            id="skill-leveling-target-skill"
            value={selectedSkill}
            onChange={(e) => selectSkill(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          >
            {skills.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} (Lv {levelOf(s.id)})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="skill-leveling-current-level" className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Current Level</label>
          <div className="flex items-center gap-2">
            <input
              id="skill-leveling-current-level"
              type="number"
              min={1}
              max={plannerMax}
              value={currentSkill.level}
              onChange={(e) => onUpdateSkillLevel(selectedSkill, e.target.value, 'leveling')}
              aria-describedby="skill-leveling-current-xp skill-leveling-override-note"
              className={`min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm text-white focus:outline-none ${
                overrideSource
                  ? 'border-amber-500/50 bg-amber-500/10 focus:border-amber-400'
                  : 'border-slate-700 bg-[#0b0f17] focus:border-amber-500'
              }`}
            />
            {overrideSource && (
              <button
                type="button"
                onClick={() => onResetSkillLevel(selectedSkill)}
                aria-label={`Reset ${selectedSkill} to save level${saveLevel !== undefined ? ` ${saveLevel}` : ''}`}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-2 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20"
              >
                <RotateCcw size={12} aria-hidden="true" />
                Reset
              </button>
            )}
          </div>
          <div id="skill-leveling-current-xp" className="text-[11px] text-slate-400 mt-1">
            {fmtExact(currentSkill.xp)} XP
            {saveLevel !== undefined && saveLevel !== currentSkill.level
              ? ` · Save level ${saveLevel}; this what-if level is used for plans.`
              : ''}
          </div>
          {overrideSource && (
            <div id="skill-leveling-override-note" className="mt-1 text-[10px] text-amber-200">
              {overrideSource === 'leveling'
                ? 'Edited here · resets when you change skill or tab.'
                : 'Edited in Profile & Bank · stays until you reset it.'}
            </div>
          )}
        </div>

        <div className="md:col-span-2">
          <label htmlFor="skill-leveling-target-level" className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Target Level</label>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              id="skill-leveling-target-level"
              type="number"
              min={minTarget}
              max={plannerMax}
              value={targetLevel}
              onChange={(e) => setTargetLevel(Math.max(minTarget, Math.min(plannerMax, Number(e.target.value) || minTarget)))}
              className="w-24 bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
            />
            {[
              { lvl: 50, label: '50' },
              { lvl: 70, label: '70 (Act 2)' },
              { lvl: 80, label: '80' },
              { lvl: 92, label: '92 (50%)' },
              { lvl: 99, label: '99 (EA Cap)' },
            ].filter((chip) => chip.lvl >= minTarget && chip.lvl <= plannerMax).map((chip) => (
              <button
                key={chip.lvl}
                type="button"
                aria-pressed={targetLevel === chip.lvl}
                onClick={() => setTargetLevel(chip.lvl)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                  targetLevel === chip.lvl
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-[#0b0f17] text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Per-Skill Character Modifiers from Save */}
      {(skillBonuses?.totals?.length > 0 || globalBonuses?.totals?.length > 0 || skillMasteryRank || planLoading) && (
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-white flex items-center gap-2">
              <Zap size={14} className="text-amber-400" />
              Active {selectedSkill} Bonuses (From Live Save)
              {skillMasteryRank && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
                  Mastery: {skillMasteryRank}
                </span>
              )}
            </div>
            {planLoading && (
              <span className="text-[11px] text-sky-400 flex items-center gap-1">
                <Loader2 size={12} className="animate-spin" /> Calculating live route…
              </span>
            )}
          </div>
          {skillBonuses?.totals?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {skillBonuses.totals.map((b) => (
                <span
                  key={b.stat}
                  className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-slate-800 text-[11px] text-slate-200"
                >
                  <span className="text-emerald-400 font-bold">
                    {b.value > 0 ? `+${b.value}` : b.value}
                  </span>{' '}
                  {b.label}
                </span>
              ))}
            </div>
          )}
          {skillBonuses?.sources?.length > 0 && (
            <details className="text-[11px] text-slate-400">
              <summary className="cursor-pointer hover:text-slate-200 select-none">
                Inspect {skillBonuses.sources.length} active {selectedSkill} sources (Astrology, Shop, Toolbelt, Gear)
              </summary>
              <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {skillBonuses.sources.map((s, idx) => (
                  <div key={idx} className="px-2 py-1 rounded bg-[#0b0f17] border border-slate-800/70">
                    <span className="text-slate-200 font-medium">{s.source}</span>:{' '}
                    <span className="text-emerald-400">{s.value > 0 ? `+${s.value}` : s.value}</span> {s.label}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {planState === 'range' && (
        <div role="alert" className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/40 text-xs text-amber-100 flex items-start gap-2">
          <AlertTriangle size={14} className="text-amber-400 shrink-0 mt-0.5" />
          <span>{planError.message}</span>
        </div>
      )}
      {planState === 'error' && (
        <div role="alert" className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span>Live planner error: {planError.message}. No plan is shown until the engine can build one.</span>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="flex items-center gap-1.5 rounded-md border border-rose-400/40 px-2 py-1 font-semibold text-rose-100 hover:bg-rose-500/10"
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      )}
      {planState === 'loading' && (
        <div role="status" className="p-4 rounded-2xl bg-[#131a26] border border-slate-800 text-xs text-sky-300 flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Calculating the engine’s route to Lv {targetLevel}…
        </div>
      )}
      {planState === 'nothing' && (
        <div role="status" className="p-4 rounded-2xl bg-[#131a26] border border-slate-800 text-xs text-slate-300">
          The target is at or below the current level, so there is nothing to plan. Pick a higher target.
        </div>
      )}

      {activePlan && (
        <>
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <KpiCard label="Remaining XP" value={fmtNum(remainingXp, 2)} sub={fmtExact(remainingXp)} accent="text-sky-400" />
            <KpiCard label="Total Time" value={fmtTime(totalHours)} sub={`${totalHours.toFixed(1)} hrs`} accent="text-amber-400" />
            <KpiCard label="Effective XP/hr" value={fmtNum(effectiveXpHr, 1)} sub="Weighted avg" accent="text-emerald-400" />
            <KpiCard label="Total Actions" value={fmtNum(totalActions, 1)} sub={fmtExact(totalActions)} accent="text-slate-200" />
            <PetKpi pet={activePlan.pet} chance={activePlan.petChance} decimals={1} />
          </div>

          <StageAllocationCard
            title="Time Allocation by Stage · Available Now"
            stages={stages}
            totalHours={totalHours}
            warning={activePlan.stuck}
            note={mode === 'bank_first'
              ? 'Uses bank stock first, then gathering or shop sources. “Buy” marks shop purchases; “uses” marks stock allocated from your bank.'
              : mode === 'no_shop'
              ? 'Uses unlocked action chains without drawing down bank stock or buying from the shop. Chips compare save bank with each stage’s resource need.'
              : 'Uses unlocked actions and gathers or buys ingredients without drawing down bank stock. “Buy” marks shop purchases; chips compare your bank with each stage’s need.'}
          />
          {!stages.length && activePlan.stuck && (
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-amber-100">
              No complete available route was found. {activePlan.stuck}
            </div>
          )}
          {futurePlan?.ok && (
            <StageAllocationCard
              title="Best Path with Further Unlocks"
              stages={futurePlan.stages}
              totalHours={futurePlan.totalHours || 0}
              note={futurePlan.assumptions}
              warning={futurePlan.stuck}
              future
            />
          )}
          {futurePlan?.ok && !futurePlan.stages?.length && futurePlan.stuck && (
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 text-xs text-amber-100">
              No future route was found. {futurePlan.stuck}
            </div>
          )}
          {futurePlan && !futurePlan.ok && (
            <div className="rounded-lg border border-slate-700 bg-[#131a26] p-3 text-xs text-slate-400">
              Future unlock estimate unavailable: {futurePlan.error}
            </div>
          )}

          {/* Secondary Skills & Outputs from Live Planner */}
          {(activePlan.otherSkills?.length > 0 || activePlan.products?.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {activePlan.otherSkills?.length > 0 && (
                <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Layers size={15} className="text-sky-400" />
                    Secondary Skills Trained Along the Way
                  </h3>
                  <div className="space-y-1.5 text-xs">
                    {activePlan.otherSkills.map((sk, idx) => (
                      <div key={idx} className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-slate-800/80">
                        <span className="font-medium text-slate-200">{sk.skill}</span>
                        <span className="text-sky-300">
                          +{fmtNum(sk.xp)} XP
                          {sk.fromLvl && sk.toLvl ? ` (Lv ${sk.fromLvl} → ${sk.toLvl})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activePlan.products?.length > 0 && (
                <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2.5">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Package size={15} className="text-amber-400" />
                    Items Produced Along the Route
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs max-h-48 overflow-y-auto pr-1">
                    {activePlan.products.map((prod, idx) => (
                      <div key={idx} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0b0f17] border border-slate-800/80">
                        <span className="text-slate-200 truncate pr-2">{prod.name}</span>
                        <span className="text-emerald-400 font-semibold shrink-0">×{fmtExact(prod.qty)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

        </>
      )}
    </div>
  );
}

export default SkillLevelingWorkspace;
