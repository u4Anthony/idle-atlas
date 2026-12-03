import { useState, useEffect, useMemo, useCallback } from 'react';
import { Layers, Zap, Package, Loader2 } from 'lucide-react';
import { MAX_LEVEL, levelToXp, xpToLevel, calcPetChance, getEffectiveModifiers, evaluateAction } from '../legacyMath';
import { fmtNum, fmtExact, fmtTime } from '../format';
import { SKILLS, DEFAULT_ITEMS } from '../data/defaults';
import StageAllocationCard from '../ui/StageAllocationCard.jsx';
import KpiCard from '../ui/KpiCard.jsx';

// ============================================================================
// WORKSPACE 1: SKILL LEVELING OPTIMIZER
// ============================================================================

function SkillLevelingWorkspace({
  state,
  setState,
  allActions,
  items = DEFAULT_ITEMS,
  liveCatalog,
  liveSync,
  liveSyncEnabled,
}) {
  const [selectedSkill, setSelectedSkill] = useState('Woodcutting');
  const [targetLevel, setTargetLevel] = useState(80);
  const [mode, setMode] = useState('bank_first');
  const [livePlan, setLivePlan] = useState(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState(null);

  const currentSkill = useMemo(
    () => state.skills[selectedSkill] || { level: 1, xp: 0 },
    [state.skills, selectedSkill]
  );
  const {
    status: liveSyncStatus,
    selectedSaveId,
    lastSyncedAt,
    fetchPlan: fetchLivePlan,
  } = liveSync;
  const mods = useMemo(() => getEffectiveModifiers(state), [state]);

  useEffect(() => {
    if (!liveSyncEnabled || liveSyncStatus !== 'connected' || !fetchLivePlan) {
      return;
    }
    if (targetLevel <= (currentSkill.level || 1)) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setPlanLoading(true);
      setPlanError(null);
      try {
        const res = await fetchLivePlan({
          skill: selectedSkill,
          target: targetLevel,
          mode,
        });
        if (res?.availablePlan && !res.availablePlan.ok) {
          throw new Error(res.availablePlan.error || 'The live planner could not build this route.');
        }
        if (!cancelled) setLivePlan(res);
      } catch (err) {
        if (!cancelled) {
          setPlanError(err.message);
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
    liveSyncEnabled,
    liveSyncStatus,
    selectedSaveId,
    lastSyncedAt,
    fetchLivePlan,
    selectedSkill,
    targetLevel,
    mode,
    currentSkill.level,
  ]);

  const hasLivePlan = Boolean(
    livePlan
    && livePlan.availablePlan
    && livePlan.availablePlan.ok
    && livePlan.skill === selectedSkill
    && livePlan.targetLevel === targetLevel
    && targetLevel > (currentSkill.level || 1)
    && liveSyncEnabled
    && liveSync.status === 'connected'
  );

  const updateCurrentLevel = (lvl) => {
    const clamped = Math.max(1, Math.min(MAX_LEVEL, Number(lvl) || 1));
    setState((prev) => ({
      ...prev,
      skills: {
        ...prev.skills,
        [selectedSkill]: { level: clamped, xp: levelToXp(clamped) },
      },
    }));
  };

  // Actions applicable to the selected skill (fallback planner)
  const skillActions = useMemo(() => {
    return allActions.filter(
      (a) => a.skill === selectedSkill || (a.combatSkills && a.combatSkills.includes(selectedSkill))
    );
  }, [allActions, selectedSkill]);

  const meetsSecondaryReq = useCallback(
    (action) => {
      if (action.secondaryAnyOf?.length > 0 && !action.secondaryAnyOf.some(
        (req) => (state.skills[req.skill]?.level || 1) >= req.level
      )) return false;
      if (action.rawId) {
        const otherRequirements = (action.unlockRequirements || []).filter(
          (req) => req !== `${action.skill} ${action.level}`
        );
        return otherRequirements.length === 0;
      }
      return true;
    },
    [state.skills]
  );

  // Fallback piecewise pathfinding across level unlocks
  const fallbackPlan = useMemo(() => {
    const startXp = currentSkill.xp;
    const endXp = levelToXp(targetLevel);
    if (endXp <= startXp || skillActions.length === 0) {
      return { remainingXp: 0, stages: [], totalHours: 0, totalActions: 0, materials: {} };
    }

    const evaluated = skillActions.map((a) => evaluateAction(a, allActions, items, mods, state.thugChestKey));
    const breakpoints = Array.from(
      new Set([
        currentSkill.level,
        targetLevel,
        ...evaluated
          .filter((e) => meetsSecondaryReq(e.action))
          .map((e) => e.action.level)
          .filter((l) => l > currentSkill.level && l < targetLevel),
      ])
    ).sort((a, b) => a - b);

    const stages = [];
    const totalMaterials = {};
    let totalHours = 0;
    let totalActions = 0;
    const tempBank = { ...state.bank };
    const summarizeResources = (quantities) => Object.entries(quantities)
      .filter(([, required]) => required > 0)
      .map(([itemId, required]) => ({
        name: items[itemId]?.name || itemId,
        required,
        inBank: state.bank[itemId] || 0,
        shortfall: Math.max(0, required - (state.bank[itemId] || 0)),
      }))
      .sort((a, b) => b.required - a.required);

    for (let i = 0; i < breakpoints.length - 1; i++) {
      const segStartLvl = breakpoints[i];
      const segEndLvl = breakpoints[i + 1];
      const segStartXp = Math.max(startXp, levelToXp(segStartLvl));
      const segEndXp = levelToXp(segEndLvl);
      let segXpRemaining = segEndXp - segStartXp;
      if (segXpRemaining <= 0) continue;

      const unlocked = evaluated.filter(
        (e) => e.action.level <= segStartLvl && meetsSecondaryReq(e.action)
      );
      if (unlocked.length === 0) continue;

      if (mode === 'bank_first') {
        const sortedPure = [...unlocked].sort((a, b) => b.pureXpHr - a.pureXpHr);
        for (const cand of sortedPure) {
          if (segXpRemaining <= 0) break;
          if (!cand.action.inputs || cand.action.inputs.length === 0) continue;
          let maxActions = Infinity;
          for (const inp of cand.action.inputs) {
            const avail = tempBank[inp.item] || 0;
            const perAct = inp.qty * (1 - mods.pres);
            maxActions = Math.min(maxActions, perAct > 0 ? Math.floor(avail / perAct) : Infinity);
          }
          if (maxActions > 0 && Number.isFinite(maxActions)) {
            const stageMaterials = {};
            const needed = Math.ceil(segXpRemaining / cand.xpPerAction);
            const doActs = Math.min(maxActions, needed);
            const xpDone = Math.min(segXpRemaining, doActs * cand.xpPerAction);
            const hrs = (doActs * cand.interval) / 3600;
            cand.action.inputs.forEach((inp) => {
              const used = Math.ceil(doActs * inp.qty * (1 - mods.pres));
              tempBank[inp.item] = Math.max(0, (tempBank[inp.item] || 0) - used);
              totalMaterials[inp.item] = (totalMaterials[inp.item] || 0) + used;
              stageMaterials[inp.item] = (stageMaterials[inp.item] || 0) + used;
            });
            stages.push({
              fromLvl: segStartLvl,
              toLvl: xpToLevel(segStartXp + xpDone),
              actionName: `${cand.action.name} (From Bank)`,
              xp: xpDone,
              actions: doActs,
              hours: hrs,
              xpHr: cand.pureXpHr,
              resources: summarizeResources(stageMaterials),
            });
            totalHours += hrs;
            totalActions += doActs;
            segXpRemaining -= xpDone;
          }
        }
      }

      if (segXpRemaining > 0) {
        const best = [...unlocked].sort((a, b) =>
          mode === 'pure' ? b.pureXpHr - a.pureXpHr : b.selfSufficientXpHr - a.selfSufficientXpHr
        )[0];

        const actionsNeeded = Math.ceil(segXpRemaining / best.xpPerAction);
        const cycleSec = mode === 'pure' ? best.interval : best.totalCycleSec;
        const hrs = (actionsNeeded * cycleSec) / 3600;
        const xpHr = mode === 'pure' ? best.pureXpHr : best.selfSufficientXpHr;
        const stageMaterials = {};

        Object.entries(best.rawPerAction).forEach(([itemId, qtyPerAct]) => {
          const required = Math.ceil(qtyPerAct * actionsNeeded);
          totalMaterials[itemId] = (totalMaterials[itemId] || 0) + required;
          stageMaterials[itemId] = (stageMaterials[itemId] || 0) + required;
        });

        stages.push({
          fromLvl: segStartLvl,
          toLvl: segEndLvl,
          actionName: best.action.name,
          xp: segXpRemaining,
          actions: actionsNeeded,
          hours: hrs,
          xpHr,
          resources: summarizeResources(stageMaterials),
        });
        totalHours += hrs;
        totalActions += actionsNeeded;
      }
    }

    return {
      remainingXp: endXp - startXp,
      stages,
      totalHours,
      totalActions,
      materials: totalMaterials,
    };
  }, [currentSkill, targetLevel, skillActions, allActions, items, mods, mode, state.bank, state.thugChestKey, meetsSecondaryReq]);

  const activePlan = hasLivePlan ? livePlan.availablePlan : fallbackPlan;
  const futurePlan = hasLivePlan ? livePlan.futurePlan : null;
  const stages = activePlan.stages || [];
  const remainingXp = activePlan.remainingXp || 0;
  const totalHours = activePlan.totalHours || 0;
  const totalActions = activePlan.totalActions || 0;
  const effectiveXpHr =
    typeof activePlan.effectiveXpHr === 'number' && activePlan.effectiveXpHr > 0
      ? activePlan.effectiveXpHr
      : totalHours > 0
      ? remainingXp / totalHours
      : 0;
  const petChance = calcPetChance(remainingXp);
  const materials = activePlan.materials || {};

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
          </h2>
          <p className="text-xs text-slate-400">
            Plans use your other skill levels, unlocked Astrology bonuses, available actions and bank resources.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'bank_first', label: 'Available Now · Use Bank' },
            { id: 'self_sufficient', label: 'Available Now · Gather/Buy' },
            { id: 'no_shop', label: 'Available Now · No Shop' },
          ].map((m) => (
            <button
              key={m.id}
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
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Target Skill</label>
          <select
            value={selectedSkill}
            onChange={(e) => setSelectedSkill(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          >
            {SKILLS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} (Lv {state.skills[s.id]?.level || 1})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Current Level</label>
          <input
            type="number"
            min={1}
            max={119}
            value={currentSkill.level}
            onChange={(e) => updateCurrentLevel(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          />
          <div className="text-[11px] text-slate-500 mt-1">{fmtExact(currentSkill.xp)} XP</div>
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Target Level</label>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="number"
              min={2}
              max={120}
              value={targetLevel}
              onChange={(e) => setTargetLevel(Math.max(2, Math.min(120, Number(e.target.value) || 2)))}
              className="w-24 bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
            />
            {[
              { lvl: 50, label: '50' },
              { lvl: 70, label: '70 (Act 2)' },
              { lvl: 80, label: '80' },
              { lvl: 92, label: '92 (50%)' },
              { lvl: 99, label: '99 (EA Cap)' },
              { lvl: 120, label: '120' },
            ].map((chip) => (
              <button
                key={chip.lvl}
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

      {planError && (
        <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
          Dynamic planner note: {planError} (showing local fallback calculation)
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard label="Remaining XP" value={fmtNum(remainingXp, 2)} sub={fmtExact(remainingXp)} accent="text-sky-400" />
        <KpiCard label="Total Time" value={fmtTime(totalHours)} sub={`${totalHours.toFixed(1)} hrs`} accent="text-amber-400" />
        <KpiCard label="Effective XP/hr" value={fmtNum(effectiveXpHr, 1)} sub="Weighted avg" accent="text-emerald-400" />
        <KpiCard label="Total Actions" value={fmtNum(totalActions, 1)} sub={fmtExact(totalActions)} accent="text-slate-200" />
        <KpiCard label="Pet Drop Chance" value={`${petChance.toFixed(1)}%`} sub="1 / 13.03M XP" accent="text-purple-400" />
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

      {/* Material Requirements & Bank Deficit Table (Fallback Mode) */}
      {Object.keys(materials).length > 0 && (
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Package size={16} className="text-amber-400" />
            Upstream Material Requirements & Bank Deficit
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Material</th>
                  <th className="py-2 pr-3 text-right">Required (w/ Pres)</th>
                  <th className="py-2 pr-3 text-right">In Bank</th>
                  <th className="py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {Object.entries(materials).map(([itemId, req]) => {
                  const owned = state.bank[itemId] || 0;
                  const diff = owned - req;
                  const item = items[itemId];
                  return (
                    <tr key={itemId}>
                      <td className="py-2 pr-3 font-medium text-slate-200">{item?.name || itemId}</td>
                      <td className="py-2 pr-3 text-right text-slate-300">{fmtExact(req)}</td>
                      <td className="py-2 pr-3 text-right text-slate-300">{fmtExact(owned)}</td>
                      <td className="py-2 text-right font-semibold">
                        {diff >= 0 ? (
                          <span className="text-emerald-400">+{fmtExact(diff)} Surplus</span>
                        ) : (
                          <span className="text-rose-400">{fmtExact(diff)} Deficit</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default SkillLevelingWorkspace;
