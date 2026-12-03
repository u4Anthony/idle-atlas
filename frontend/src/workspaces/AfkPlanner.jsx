import { useState, useMemo } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { xpToLevel, calcPetChance, getEffectiveModifiers, getActionInterval, getActionDirectGp, resolveItemProduction } from '../legacyMath';
import { fmtNum, fmtExact, fmtTime } from '../format';
import { DEFAULT_ITEMS } from '../data/defaults';
import KpiCard from '../ui/KpiCard.jsx';

// ============================================================================
// WORKSPACE 3: OFFLINE / AFK PLANNER
// ============================================================================

function AfkPlannerWorkspace({ state, allActions, items = DEFAULT_ITEMS }) {
  const [hours, setHours] = useState(8);
  const [selectedActionId, setSelectedActionId] = useState('auto');
  const mods = useMemo(() => getEffectiveModifiers(state), [state]);

  const unlockedActions = useMemo(
    () =>
      allActions
        .filter((a) => {
          const meetsLvl = (state.skills[a.skill]?.level || 1) >= a.level;
          return a.rawId ? a.unlocked === true && meetsLvl : meetsLvl;
        })
        .sort((a, b) => a.skill.localeCompare(b.skill) || a.level - b.level || a.name.localeCompare(b.name)),
    [allActions, state.skills]
  );
  const actionSkills = [...new Set(unlockedActions.map((action) => action.skill))];

  // Auto-recommend best uninterrupted AFK action for the window
  const chosenAction = useMemo(() => {
    if (selectedActionId !== 'auto') {
      return allActions.find((a) => a.id === selectedActionId) || unlockedActions[0];
    }
    const evaluated = unlockedActions.map((a) => {
      const interval = getActionInterval(a, mods.speedPct);
      const maxActs = Math.floor((hours * 3600) / interval);
      let canSurvive = true;
      if (a.inputs && a.inputs.length > 0) {
        for (const inp of a.inputs) {
          const needed = maxActs * inp.qty * (1 - mods.pres);
          if ((state.bank[inp.item] || 0) < needed) canSurvive = false;
        }
      }
      const xpPerAct = a.rawId ? a.xp : a.xp * mods.xpMult;
      const xpHr = typeof a.liveXpHr === 'number' ? a.liveXpHr : (xpPerAct / interval) * 3600;
      return { action: a, canSurvive, xpHr };
    });
    const survivors = evaluated.filter((e) => e.canSurvive).sort((a, b) => b.xpHr - a.xpHr);
    return (survivors[0] || evaluated[0])?.action;
  }, [selectedActionId, allActions, unlockedActions, hours, mods, state.bank]);

  const sim = useMemo(() => {
    if (!chosenAction) return null;
    const isLive = Boolean(chosenAction.rawId);
    const interval = getActionInterval(chosenAction, mods.speedPct);
    const windowActions = Math.floor((hours * 3600) / interval);
    let actualActions = windowActions;
    let bottleneck = null;

    const inputDetails = (chosenAction.inputs || []).map((inp) => {
      const owned = state.bank[inp.item] || 0;
      const perAct = inp.qty * (1 - mods.pres);
      const neededForWindow = Math.ceil(windowActions * perAct);
      const sustainableActions = perAct > 0 ? Math.floor(owned / perAct) : windowActions;
      const depletionHrs = (sustainableActions * interval) / 3600;
      if (sustainableActions < actualActions) {
        actualActions = sustainableActions;
        bottleneck = {
          itemId: inp.item,
          itemName: items[inp.item]?.name || inp.item,
          missing: Math.max(0, neededForWindow - owned),
          depletionHrs,
        };
      }
      return { itemId: inp.item, name: items[inp.item]?.name || inp.item, owned, neededForWindow, depletionHrs };
    });

    let prepGatherHours = 0;
    if (bottleneck && bottleneck.missing > 0) {
      const res = resolveItemProduction(bottleneck.itemId, bottleneck.missing, allActions, items, mods);
      prepGatherHours = res.timeSec / 3600;
    }

    const actualHours = (actualActions * interval) / 3600;
    const xpPerAct = isLive ? chosenAction.xp : chosenAction.xp * mods.xpMult;
    const totalXp = actualActions * xpPerAct;
    const startXp = state.skills[chosenAction.skill]?.xp || 0;
    const endLvl = xpToLevel(startXp + totalXp);
    const startLvl = state.skills[chosenAction.skill]?.level || 1;
    const gpPerAct =
      getActionDirectGp(chosenAction, items, state.thugChestKey) *
      (chosenAction.directGp || isLive ? 1 : 1 + mods.dbl);
    const totalGp =
      typeof chosenAction.liveGpHr === 'number'
        ? chosenAction.liveGpHr * actualHours
        : actualActions * gpPerAct;

    return {
      interval,
      windowActions,
      actualActions,
      actualHours,
      bottleneck,
      prepGatherHours,
      inputDetails,
      totalXp,
      levelsGained: Math.max(0, endLvl - startLvl),
      endLvl,
      totalGp,
      petChance: calcPetChance(totalXp),
    };
  }, [chosenAction, hours, mods, state.bank, state.skills, state.thugChestKey, allActions, items]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Offline / AFK Session Planner</h2>
        <p className="text-xs text-slate-400">
          Calculate exact bank depletion times up to Melvor Idle 2's 24-hour offline cap.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-[#131a26] border border-slate-800 rounded-2xl p-4">
        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-slate-400 uppercase tracking-wider">AFK Window</span>
            <span className="font-bold text-amber-300">{hours} Hours</span>
          </div>
          <input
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
          <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1.5">Activity</label>
          <select
            value={selectedActionId}
            onChange={(e) => setSelectedActionId(e.target.value)}
            className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
          >
            <option value="auto">Auto-Recommend Best Uninterrupted AFK Action</option>
            {actionSkills.map((skill) => (
              <optgroup key={skill} label={skill}>
                {unlockedActions.filter((action) => action.skill === skill).map((action) => (
                  <option key={action.id} value={action.id}>
                    [Lv {action.level}] {action.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {unlockedActions.length === 0 && (
            <p className="mt-2 text-xs text-slate-400">No unlocked actions were found in the current save.</p>
          )}
        </div>
      </div>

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
                <span className="font-bold">{chosenAction.name}</span> will run cleanly for the entire <span className="font-bold">{hours}h</span> window without stalling!
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard label="Expected XP" value={fmtNum(sim.totalXp)} sub={`+${sim.levelsGained} lvls (→ Lv ${sim.endLvl})`} accent="text-sky-400" />
            <KpiCard label="Actions Completed" value={fmtExact(sim.actualActions)} sub={`${sim.interval.toFixed(2)}s / act`} accent="text-slate-200" />
            <KpiCard label="Gross GP Value" value={fmtNum(sim.totalGp)} sub="Outputs / drops" accent="text-amber-400" />
            <KpiCard label="Pet Drop Chance" value={`${sim.petChance.toFixed(2)}%`} sub="During session" accent="text-purple-400" />
          </div>
        </>
      )}
    </div>
  );
}

export default AfkPlannerWorkspace;
