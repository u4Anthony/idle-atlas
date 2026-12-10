import { useMemo, useState } from 'react';
import { CheckCircle2, HelpCircle, Lock } from 'lucide-react';
import { fmtNum, fmtSigned, fmtExact, fmtTime } from '../format';
import { roiChart, roiMetrics } from '../roi';
import KpiCard from '../ui/KpiCard.jsx';
import NumField from '../ui/NumField.jsx';

// ============================================================================
// WORKSPACE 4: UPGRADE ROI, UNLOCK ROADMAP & COMBAT/DROP TOOLS
// ============================================================================

function RoiCombatWorkspace({ state, liveCatalog, fetchSafety }) {
  const [roi, setRoi] = useState({ gpCost: 0, prepHrs: 0, baseGpHr: 0, targetGpHr: 0 });
  const [baseActionId, setBaseActionId] = useState('');
  const [targetActionId, setTargetActionId] = useState('');
  const [roiHover, setRoiHover] = useState(null);
  const { totalCapitalCost, gainGpHr, breakEvenHours, net24h, net7d } = roiMetrics(roi);
  const chart = roiChart({ totalCapitalCost, gainGpHr, breakEvenHours });
  // Availability/safety use the save's levels, not Profile & Bank's what-if edits.
  const saveSkills = liveCatalog?.saveSkills;
  const availabilitySkills = saveSkills && Object.keys(saveSkills).length > 0 ? saveSkills : state.skills;
  const liveRateOptions = useMemo(() => (liveCatalog?.actions || [])
    .map((action) => ({
      id: action.id,
      name: action.name,
      skill: action.skill,
      rate: Number(action.liveGpHr),
    }))
    .filter((option) => option.id && Number.isFinite(option.rate) && option.rate > 0)
    .sort((a, b) => b.rate - a.rate),
  [liveCatalog?.actions]);
  const selectBaseAction = (id) => {
    setBaseActionId(id);
    const option = liveRateOptions.find((candidate) => candidate.id === id);
    if (option) setRoi((current) => ({ ...current, baseGpHr: Math.round(option.rate) }));
  };
  const selectTargetAction = (id) => {
    setTargetActionId(id);
    const option = liveRateOptions.find((candidate) => candidate.id === id);
    if (option) setRoi((current) => ({ ...current, targetGpHr: Math.round(option.rate) }));
  };
  const moveRoiHover = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const svgX = ((event.clientX - rect.left) / rect.width) * 320;
    const ratio = Math.max(0, Math.min(1,
      (svgX - chart.plot.left) / (chart.plot.right - chart.plot.left)));
    const hour = ratio * chart.chartMaxH;
    const value = chart.netAtHour(hour);
    setRoiHover({ hour, value, x: chart.xFor(hour), y: chart.yFor(value) });
  };
  const liveSafety = liveCatalog?.safety;
  const [activityGroup, setActivityGroup] = useState('combat');
  const [targetId, setTargetId] = useState('');
  const [foodChoice, setFoodChoice] = useState('');
  const [safetySimulation, setSafetySimulation] = useState(null);
  const [safetyError, setSafetyError] = useState('');
  const [safetyLoading, setSafetyLoading] = useState(false);
  const targets = liveSafety?.activities?.[activityGroup] || [];
  const selectedTarget = targets.find((target) => target.id === targetId) || targets[0];
  const foods = liveSafety?.foods || [];
  const defaultFood = foods.find((food) => food.id === liveSafety?.currentFoodId)
    || foods.find((food) => food.equipped)
    || foods[0];
  const selectedFood = foodChoice === 'none' ? null : foods.find((food) => food.id === foodChoice) || defaultFood;
  const selectedFoodId = selectedFood?.id || '';
  const simulationMatches = safetySimulation?.targetId === selectedTarget?.id
    && safetySimulation?.foodId === (selectedFoodId || null);
  const simulatedStats = simulationMatches ? safetySimulation?.loadoutStats : null;
  const measuredTarget = simulatedStats?.target || selectedTarget;
  const maxHp = measuredTarget?.playerMaxHp
    || simulatedStats?.maxHp
    || liveSafety?.maxHp
    || 10 * (availabilitySkills.Hitpoints?.level || 1);
  const baseMaxHp = simulatedStats?.baseMaxHp || liveSafety?.baseMaxHp || maxHp;
  const hpBonus = simulatedStats?.hpBonus ?? (maxHp - baseMaxHp);
  const autoEatPct = measuredTarget?.autoEatThresholdPct ?? simulatedStats?.autoEatThresholdPct ?? liveSafety?.autoEatThresholdPct;
  const autoEatAtHp = measuredTarget?.autoEatAtHp ?? simulatedStats?.autoEatAtHp ?? liveSafety?.autoEatAtHp;
  const damageReductionPct = measuredTarget?.damageReductionPct ?? simulatedStats?.damageReductionPct ?? liveSafety?.damageReductionPct;
  const damageReductionLabel = typeof damageReductionPct === 'number'
    ? damageReductionPct >= 0
      ? `${damageReductionPct.toFixed(1)}% less damage taken`
      : `${Math.abs(damageReductionPct).toFixed(1)}% more damage taken`
    : 'Sync save';
  const targetDamage = Number(measuredTarget?.damageAfterMitigation ?? selectedTarget?.maxHit ?? 0);
  const hpAfterHit = Math.max(0, maxHp - targetDamage);
  const oneHitSurvivable = targetDamage < maxHp;
  const foodTriggers = autoEatAtHp !== undefined && hpAfterHit <= autoEatAtHp;
  const runSafetySimulation = async () => {
    if (activityGroup !== 'combat' || !selectedTarget || !fetchSafety) return;
    setSafetyLoading(true);
    setSafetyError('');
    setSafetySimulation(null);
    try {
      const result = await fetchSafety({ activityId: selectedTarget.id, foodId: selectedFoodId });
      setSafetySimulation(result);
    } catch (error) {
      setSafetyError(error.message || 'The combat simulation could not run.');
    } finally {
      setSafetyLoading(false);
    }
  };

  const [dropDenom, setDropDenom] = useState(250);
  const [killsPerHr, setKillsPerHr] = useState(180);
  const p = 1 / Math.max(1, dropDenom);
  const meanKills = dropDenom;
  const p50 = dropDenom === 1 ? 1 : Math.ceil(Math.log(0.5) / Math.log(1 - p));
  const p90 = dropDenom === 1 ? 1 : Math.ceil(Math.log(0.1) / Math.log(1 - p));
  const p99 = dropDenom === 1 ? 1 : Math.ceil(Math.log(0.01) / Math.log(1 - p));

  const unlocks = Array.isArray(liveCatalog?.unlocks) ? liveCatalog.unlocks : [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Upgrade ROI, Unlocks & Combat Tools</h2>
        <p className="text-xs text-slate-400">
          Calculate upgrade payback curves, track Early Access unlocks, and verify Auto-Eat safety.
        </p>
      </div>

      {/* Upgrade ROI Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Upgrade ROI & Payback Calculator</h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Compare two GP/hr values from the live profile or enter your own. Break-even = (GP cost + prep hours × current GP/hr)
            ÷ (upgraded GP/hr − current GP/hr). The 24-hour and 7-day totals assume the new rate stays constant.
          </p>
          {liveRateOptions.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="mb-1 block text-slate-400">Current rate from live action</span>
                <select
                  value={baseActionId}
                  onChange={(event) => selectBaseAction(event.target.value)}
                  className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white"
                >
                  <option value="">Manual entry</option>
                  {liveRateOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name} · {option.skill} · {fmtNum(option.rate)} GP/hr
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-slate-400">Upgraded rate from live action</span>
                <select
                  value={targetActionId}
                  onChange={(event) => selectTargetAction(event.target.value)}
                  className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white"
                >
                  <option value="">Manual entry</option>
                  {liveRateOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name} · {option.skill} · {fmtNum(option.rate)} GP/hr
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 text-xs">
            <NumField label="GP Cost" value={roi.gpCost} onChange={(v) => setRoi({ ...roi, gpCost: v })} />
            <NumField label="Prep Time (hrs)" value={roi.prepHrs} step={0.25} onChange={(v) => setRoi({ ...roi, prepHrs: v })} />
            <NumField
              label="Current GP/hr"
              value={roi.baseGpHr}
              onChange={(v) => {
                setBaseActionId('');
                setRoi({ ...roi, baseGpHr: v });
              }}
            />
            <NumField
              label="Upgraded GP/hr"
              value={roi.targetGpHr}
              onChange={(v) => {
                setTargetActionId('');
                setRoi({ ...roi, targetGpHr: v });
              }}
            />
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Added rate:{' '}
              <strong className={gainGpHr > 0 ? 'text-emerald-400' : gainGpHr < 0 ? 'text-rose-400' : 'text-slate-300'}>
                {fmtSigned(gainGpHr)} GP/hr
              </strong>
            </span>
            <span>Prep opportunity cost: {fmtNum(roi.prepHrs * roi.baseGpHr)} GP</span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <KpiCard label="Break-Even" value={fmtTime(breakEvenHours)} accent="text-amber-400" compact />
            <KpiCard label="Net @ 24h" value={fmtNum(net24h)} accent={net24h >= 0 ? 'text-emerald-400' : 'text-rose-400'} compact />
            <KpiCard label="Net @ 7d" value={fmtNum(net7d)} accent={net7d >= 0 ? 'text-emerald-400' : 'text-rose-400'} compact />
          </div>
          <div className="bg-[#0b0f17] border border-slate-800 rounded-xl p-3">
            <div className="text-[11px] text-slate-400 mb-1">
              Cumulative Net Profit Curve (0 → {fmtTime(chart.chartMaxH)})
            </div>
            <div className="relative">
              <svg
                viewBox="0 0 320 140"
                className="w-full h-40 overflow-visible"
                role="img"
                aria-label={`Cumulative net profit curve. Break-even: ${fmtTime(breakEvenHours)}.`}
                onPointerMove={moveRoiHover}
                onPointerLeave={() => setRoiHover(null)}
              >
                <defs>
                  <linearGradient id="roiArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <line x1={chart.plot.left} y1={chart.plot.top} x2={chart.plot.left} y2={chart.plot.bottom} stroke="#475569" strokeWidth="1" />
                <line x1={chart.plot.left} y1={chart.plot.bottom} x2={chart.plot.right} y2={chart.plot.bottom} stroke="#475569" strokeWidth="1" />
                <line x1={chart.plot.left} y1={chart.zeroY} x2={chart.plot.right} y2={chart.zeroY} stroke="#475569" strokeDasharray="4 4" strokeWidth="1" />
                <path d={chart.areaPath} fill="url(#roiArea)" />
                <path d={chart.linePath} fill="none" stroke="#f59e0b" strokeWidth="2.5" />
                <text x={chart.plot.left - 4} y={chart.yFor(chart.yMax) + 3} textAnchor="end" fontSize="8" fill="#94a3b8">
                  {fmtNum(chart.yMax)}
                </text>
                <text x={chart.plot.left - 4} y={chart.zeroY + 3} textAnchor="end" fontSize="8" fill="#94a3b8">0</text>
                <text x={chart.plot.left - 4} y={chart.yFor(chart.yMin) - 2} textAnchor="end" fontSize="8" fill="#94a3b8">
                  {fmtNum(chart.yMin)}
                </text>
                <text x={chart.plot.left} y={chart.plot.bottom + 14} textAnchor="start" fontSize="8" fill="#94a3b8">0h</text>
                <text x={(chart.plot.left + chart.plot.right) / 2} y={chart.plot.bottom + 14} textAnchor="middle" fontSize="8" fill="#94a3b8">
                  {fmtTime(chart.chartMaxH / 2)}
                </text>
                <text x={chart.plot.right} y={chart.plot.bottom + 14} textAnchor="end" fontSize="8" fill="#94a3b8">
                  {fmtTime(chart.chartMaxH)}
                </text>
                <text x={(chart.plot.left + chart.plot.right) / 2} y={137} textAnchor="middle" fontSize="8" fill="#64748b">
                  Elapsed time
                </text>
                {Number.isFinite(breakEvenHours) && (
                  <g>
                    <line
                      x1={chart.xFor(breakEvenHours)}
                      y1={chart.plot.top}
                      x2={chart.xFor(breakEvenHours)}
                      y2={chart.plot.bottom}
                      stroke="#10b981"
                      strokeDasharray="3 3"
                      strokeWidth="1"
                    />
                    <circle cx={chart.xFor(breakEvenHours)} cy={chart.zeroY} r="4" fill="#10b981" />
                    <text
                      x={Math.min(chart.xFor(breakEvenHours) + 6, 250)}
                      y={chart.plot.top + 8}
                      textAnchor="start"
                      fontSize="8"
                      fill="#6ee7b7"
                    >
                      Break-even
                    </text>
                  </g>
                )}
                {roiHover && (
                  <g pointerEvents="none">
                    <line x1={roiHover.x} y1={chart.plot.top} x2={roiHover.x} y2={chart.plot.bottom} stroke="#cbd5e1" strokeOpacity="0.35" />
                    <circle cx={roiHover.x} cy={roiHover.y} r="3.5" fill={roiHover.value >= 0 ? '#10b981' : '#f43f5e'} />
                  </g>
                )}
              </svg>
              {roiHover && (
                <div
                  className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-slate-700 bg-[#202b35] px-2 py-1 text-[10px] text-slate-100 shadow-lg"
                  style={{ left: `${(roiHover.x / 320) * 100}%` }}
                >
                  {fmtTime(roiHover.hour)} · {fmtSigned(roiHover.value)} GP
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Unlock Dependency Checklist */}
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-bold text-white">Melvor Idle 2 Unlock Checklist</h3>
          <p className="text-[11px] leading-relaxed text-slate-400">
            Requirements and progress come from the game tables and this save. Unknown means the save or game data cannot verify it.
          </p>
          <div className="space-y-2">
            {unlocks.length === 0 && (
              <p className="rounded-xl border border-slate-800/80 bg-[#0b0f17] p-3 text-xs text-slate-400">
                Sync a save with the game tables loaded to read unlock requirements.
              </p>
            )}
            {unlocks.map((u) => {
              const status = u.state || (u.ok ? 'unlocked' : 'locked');
              const StatusIcon = status === 'unlocked' ? CheckCircle2 : status === 'unknown' ? HelpCircle : Lock;
              const statusLabel = status === 'unlocked' ? 'Unlocked' : status === 'unknown' ? 'Unknown' : 'Locked';
              return (
                <div
                  key={u.id || u.name}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#0b0f17] border border-slate-800/80 text-xs"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <StatusIcon
                      size={16}
                      className={`mt-0.5 shrink-0 ${
                        status === 'unlocked' ? 'text-emerald-400' : status === 'unknown' ? 'text-slate-400' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-200">{u.name}</div>
                      <div className="space-y-0.5 text-[11px]">
                        {(u.requirements?.length ? u.requirements : [{ label: u.req, state: status }]).map((requirement, index) => (
                          <div
                            key={`${requirement.label}-${index}`}
                            className={requirement.state === 'unlocked'
                              ? 'text-emerald-300/80'
                              : requirement.state === 'unknown'
                                ? 'text-slate-400'
                                : 'text-slate-400'}
                          >
                            {requirement.label}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                  <span className={`shrink-0 font-semibold ${
                    status === 'unlocked'
                      ? 'text-emerald-400'
                      : status === 'unknown'
                        ? 'text-slate-400'
                        : 'text-amber-400'
                  }`}>
                    {statusLabel}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Auto-Eat Safety & Drop Math */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
          <h3 className="text-sm font-bold text-white">Can I Idle? (Auto-Eat Safety)</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            HP, auto-eat settings, gear, and available targets come from the live save. Select a task, then a target.
            Combat simulation uses one chosen bank food in the game’s food slot.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="mb-1 block text-slate-400">Task</span>
              <select
                value={activityGroup}
                onChange={(event) => {
                  setActivityGroup(event.target.value);
                  setTargetId('');
                  setSafetySimulation(null);
                  setSafetyError('');
                }}
                className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white"
              >
                <option value="combat">Combat / Slayer</option>
                <option value="thieving">Thieving</option>
                <option value="agility">Agility</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-slate-400">Enemy or activity</span>
              <select
                value={selectedTarget?.id || ''}
                onChange={(event) => {
                  setTargetId(event.target.value);
                  setSafetySimulation(null);
                  setSafetyError('');
                }}
                disabled={targets.length === 0}
                className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white disabled:opacity-60"
              >
                {targets.length === 0 ? <option value="">No unlocked targets in live save</option> : null}
                {targets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {activityGroup === 'combat' ? `${target.area} — ${target.name}` : `[Lv ${target.level}] ${target.name}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-slate-400">Food for the single food slot</span>
              <select
                value={foodChoice || selectedFood?.id || 'none'}
                onChange={(event) => {
                  setFoodChoice(event.target.value);
                  setSafetySimulation(null);
                  setSafetyError('');
                }}
                className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-2 text-white"
              >
                <option value="none">No food</option>
                {foods.map((food) => (
                  <option key={food.id} value={food.id}>
                    {food.name} · {fmtExact(food.quantity)} owned · {food.heal} base HP
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:col-span-2">
              <div className="rounded-lg bg-[#0b0f17] border border-slate-800 px-3 py-2">
                <div className="text-slate-400">Max HP</div>
                <div className="font-mono font-semibold text-slate-100">
                  {liveSafety?.available ? fmtExact(maxHp) : `${fmtExact(maxHp)} est.`}
                </div>
                <div className="text-[10px] text-slate-400">
                  {liveSafety?.available && hpBonus > 0
                    ? `+${fmtExact(hpBonus)} from gear/bonuses`
                    : `Base: ${fmtExact(baseMaxHp)}`}
                </div>
              </div>
              <div className="rounded-lg bg-[#0b0f17] border border-slate-800 px-3 py-2">
                <div className="text-slate-400">Current damage modifier</div>
                <div className="font-mono font-semibold text-slate-100">{damageReductionLabel}</div>
              </div>
              <div className="rounded-lg bg-[#0b0f17] border border-slate-800 px-3 py-2">
                <div className="text-slate-400">Auto-eat threshold</div>
                <div className="font-mono font-semibold text-slate-100">
                  {autoEatPct === undefined ? 'Sync save' : `${autoEatPct}% · ${fmtExact(autoEatAtHp)} HP`}
                </div>
              </div>
            </div>
          </div>
          {selectedTarget ? (
            <div className="rounded-lg bg-[#0b0f17] border border-slate-800 p-3 text-xs space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">Target max hit after current mitigation</span>
                <span className="font-mono font-semibold text-slate-100">{fmtExact(targetDamage)} HP</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">HP remaining after one max hit</span>
                <span className={`font-mono font-semibold ${oneHitSurvivable ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {oneHitSurvivable ? fmtExact(hpAfterHit) : 'Would be fatal'}
                </span>
              </div>
              {selectedFood && (
                <div className="flex justify-between gap-3">
                  <span className="text-slate-400">Selected food</span>
                  <span className="text-slate-200">{selectedFood.name} · {fmtExact(selectedFood.quantity)} owned · {selectedFood.heal} HP each</span>
                </div>
              )}
              {autoEatPct !== undefined && (
                <p className="pt-1 text-slate-400">
                  {foodTriggers ? 'This hit crosses the auto-eat threshold.' : 'This hit does not cross the auto-eat threshold.'}
                  {foodTriggers && !selectedFood ? ' No food is selected.' : ''}
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              {liveSafety?.available
                ? 'No unlocked targets are available for this task.'
                : liveSafety?.reason || 'Connect to a live save to load unlocked targets and combat stats.'}
            </p>
          )}
          {activityGroup === 'combat' && selectedTarget && (
            <button
              type="button"
              onClick={runSafetySimulation}
              disabled={safetyLoading || !fetchSafety}
              className="rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:cursor-wait disabled:opacity-60"
            >
              {safetyLoading ? 'Simulating sampled fights…' : 'Run combat survival simulation'}
            </button>
          )}
          {safetyError && <p role="alert" className="text-xs text-rose-300">{safetyError}</p>}
          {activityGroup !== 'combat' && selectedTarget && (
            <p className="text-xs text-slate-400">
              This is a worst-failure-hit estimate. Continuous food use and survival simulation are currently available for combat targets only.
            </p>
          )}
          {simulationMatches && safetySimulation?.survival && (
            <div className={`rounded-lg border p-3 text-xs ${
              safetySimulation.survival.verdict === 'death' || safetySimulation.survival.verdict === 'runs_out'
                ? 'border-rose-500/40 bg-rose-950/30 text-rose-100'
                : 'border-emerald-500/35 bg-emerald-950/25 text-emerald-100'
            }`}>
              <strong className="block text-sm">
                {safetySimulation.survival.verdict === 'death'
                  ? 'Deaths observed in the combat simulation'
                  : safetySimulation.survival.verdict === 'runs_out'
                    ? 'Food runs out before survival is assured'
                    : safetySimulation.survival.verdict === 'eats'
                      ? 'Food was used; no deaths observed in the sample'
                      : 'No food use or deaths observed in the sample'}
              </strong>
              <p className="mt-1">
                {safetySimulation.survival.food_per_hr > 0
                  ? `${safetySimulation.survival.food_per_hr.toFixed(1)} food/hr · `
                  : ''}
                {safetySimulation.survival.hours_food_lasts != null
                  ? `banked food lasts about ${safetySimulation.survival.hours_food_lasts.toFixed(1)} hours`
                  : 'food stock did not run out in the estimate'}
                {safetySimulation.survival.minutes_after_food != null
                  ? ` · death estimate ${fmtTime(safetySimulation.survival.minutes_after_food / 60)} after food runs out`
                  : ''}
              </p>
              <p className="mt-1 text-slate-300">
                Simulator sample: {fmtExact(safetySimulation.simulatedKills)} kills. Results are an estimate; see any model limits noted by the game-data simulator.
                {safetySimulation.note ? ` ${safetySimulation.note}` : ''}
              </p>
            </div>
          )}
          {liveSafety?.available && liveSafety.availableUpgrades?.length > 0 && (
            <div className="border-t border-slate-800 pt-3">
              <div className="mb-2 text-xs font-semibold text-slate-300">Owned, unlocked defensive upgrades in the bank</div>
              <ul className="space-y-1 text-xs text-slate-400">
                {liveSafety.availableUpgrades.slice(0, 6).map((upgrade) => (
                  <li key={upgrade.id}>{upgrade.name}: {upgrade.bonuses.join(', ')}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-slate-400">
            The hit check shows one worst-case hit. Combat simulation samples repeated fights with the selected food and saved combat setup; it does not guarantee future drops, conditional effects, or activity outside the sampled fight model.
          </p>
        </div>

        <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
          <h3 className="text-sm font-bold text-white">Rare Drop Dry-Streak Calculator</h3>
          <p className="text-xs leading-relaxed text-slate-400">
            Enter a one-in-N drop chance and your steady kills or actions per hour. Expected (mean) is the long-run average;
            the median is the attempt count where half of runs have found one. “90% dry” means a 10% chance you still have no drop by then.
            Times assume the supplied rate stays constant.
          </p>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <NumField label="Drop Rate (1 in N)" value={dropDenom} onChange={(value) => setDropDenom(Math.max(1, value))} />
            <NumField label="Kills / Actions per Hr" value={killsPerHr} onChange={(value) => setKillsPerHr(Math.max(1, value))} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <KpiCard label="Expected (Mean)" value={fmtTime(meanKills / killsPerHr)} sub={`${fmtExact(meanKills)} kills`} accent="text-sky-400" compact />
            <KpiCard label="50% Median" value={fmtTime(p50 / killsPerHr)} sub={`${fmtExact(p50)} kills`} accent="text-emerald-400" compact />
            <KpiCard label="90% Dry" value={fmtTime(p90 / killsPerHr)} sub={`${fmtExact(p90)} kills`} accent="text-amber-400" compact />
            <KpiCard label="99% Worst" value={fmtTime(p99 / killsPerHr)} sub={`${fmtExact(p99)} kills`} accent="text-rose-400" compact />
          </div>
        </div>
      </div>
    </div>
  );
}

export default RoiCombatWorkspace;
