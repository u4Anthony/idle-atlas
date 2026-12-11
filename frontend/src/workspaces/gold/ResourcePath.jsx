import { fmtExact, fmtTime } from '../../format';

const fmtQty = (value) => (Number.isInteger(value)
  ? fmtExact(value)
  : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));
const actionVerb = (skill) => ({
  Mining: 'Mine', Smithing: 'Smith', Crafting: 'Craft', Woodcutting: 'Chop', Fishing: 'Fish',
  Cooking: 'Cook', Firemaking: 'Burn', Fletching: 'Fletch', Herblore: 'Brew', Runecrafting: 'Craft',
}[skill] || 'Make');

const BONUS_LABELS = {
  SkipStepChance: 'skip step', DoublingChance: 'doubling', PreservationChance: 'preservation',
  PreservationChanceOnFail: 'preservation on fail', PercentInterval: 'interval', FlatInterval: 'interval',
  FlatSteps: 'steps', FlatProductQuantity: 'product quantity', PercentProductQuantity: 'product quantity',
  PercentIncreaseRockBreakChance: 'rock break', AdditionalProductQuantityChance: 'extra product',
  ShatterChance: 'shatter', FlatMinimumProspecting: 'minimum prospecting',
  FlatStealth: 'stealth', PercentStealth: 'stealth', FlatPerception: 'perception',
  PercentPerception: 'perception', FlatFortune: 'fortune', FlatDifficulty: 'difficulty',
};
const XP_STATS = new Set(['PercentXPGained', 'FlatXPGained', 'FlatProficiency']);
const isPercentBonus = (stat) => stat.startsWith('Percent') || stat.endsWith('Chance') ||
  ['JunkToGP', 'IncreasedFishChance', 'IncreasedSpecialProductChance'].includes(stat);
const bonusLabel = (stat) => BONUS_LABELS[stat] ||
  stat.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

function bonusSummary(bonuses) {
  const totals = {};
  const sources = {};
  (bonuses || []).forEach((bonus) => {
    if (!bonus?.value || XP_STATS.has(bonus.stat)) return;
    totals[bonus.stat] = (totals[bonus.stat] || 0) + bonus.value;
    sources[bonus.stat] = sources[bonus.stat] || new Set();
    if (bonus.source) sources[bonus.stat].add(bonus.source);
  });
  return Object.entries(totals).map(([stat, value]) => {
    const pct = isPercentBonus(stat);
    const amount = pct
      ? `${value > 0 ? '+' : ''}${(value * 100).toFixed(1).replace(/\.0$/, '')}%`
      : `${value > 0 ? '+' : ''}${value}${stat === 'FlatInterval' ? 'ms' : ''}`;
    return { text: `${amount} ${bonusLabel(stat)}`, title: [...sources[stat]].join(', ') };
  });
}

export default function ResourcePath({ row, plan, useBankItems, loadError }) {
  if (!row.action.actionKey) {
    return <p className="text-xs text-slate-400">This custom action has no engine ingredient chain.</p>;
  }
  if (loadError) {
    return <p className="text-xs text-rose-300">Could not load the ingredient path: {loadError}</p>;
  }
  if (plan === undefined) {
    return <p className="text-xs text-slate-400">Loading the full ingredient path…</p>;
  }
  if (plan === null) {
    return <p className="text-xs text-slate-400">No sourced ingredient path is available for this action.</p>;
  }
  const steps = plan.steps || [];
  const sustainedSeconds = plan.sustainedSeconds === undefined
    ? (plan.activeSeconds ?? plan.seconds)
    : plan.sustainedSeconds;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
        <span>
          {plan.item ? 'Sell' : 'Run'}{' '}
          <span className="font-bold text-amber-300">{fmtExact(plan.itemsToSell)}</span>{' '}
          {plan.item ? plan.itemName || row.action.name : `× ${row.action.name}`}
        </span>
        {plan.itemPerAction > 1 && (
          <span>{fmtExact(plan.actions)} crafts × {fmtQty(plan.itemPerAction)}</span>
        )}
        {useBankItems && plan.fromBank > 0 && (
          <span className="text-sky-300">
            {fmtExact(plan.fromBank)} already in bank · {fmtExact(plan.toCraft)} to make
          </span>
        )}
        <span className="text-emerald-400">
          Active: {plan.instant ? 'Instant' : fmtTime((plan.activeSeconds ?? plan.seconds) / 3600)}
        </span>
        <span className="text-teal-300">
          Sustained: {sustainedSeconds == null
            ? 'not sustainable'
            : plan.sustainedInstant
              ? 'Instant'
              : fmtTime(sustainedSeconds / 3600)}
        </span>
      </div>
      {steps.length === 0 ? (
        <p className="text-[11px] text-slate-400">
          {plan.itemsToSell > 0 && plan.toCraft === 0
            ? 'Everything needed is already in the unprotected bank.'
            : 'No resources are needed for this target.'}
        </p>
      ) : (
        <div className="border-l border-slate-700 pl-3 space-y-1.5">
          {steps.map((step, index) => (
            <div key={`${step.key}-${index}`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
              <span className="text-slate-400">{index + 1}.</span>
              <span className="font-medium text-slate-200">{step.name}</span>
              {step.skill && <span className="text-slate-400">({step.skill})</span>}
              <span className="text-slate-400">
                {step.kind === 'shop' ? 'Buy' : step.kind === 'passive' ? 'Gather' : actionVerb(step.skill)}{' '}
                {fmtExact(step.remaining)} {step.itemName || step.name}
                {step.bankUsed > 0 && ` (of ${fmtExact(step.required)} needed)`}
              </span>
              {step.bankUsed > 0 && (
                <span className="text-sky-300">{fmtExact(step.bankUsed)} from bank</span>
              )}
              <span className="text-slate-400">
                {step.kind === 'passive'
                  ? 'passive supply'
                  : step.seconds > 0
                    ? fmtTime(step.seconds / 3600)
                    : 'instant'}
              </span>
              {bonusSummary(step.bonuses).length > 0 && (
                <span className="basis-full text-[10px] text-violet-300/90">
                  Bonuses:{' '}
                  {bonusSummary(step.bonuses).map((bonus, i) => (
                    <span key={bonus.text} title={bonus.title}>
                      {i > 0 ? ', ' : ''}{bonus.text}
                    </span>
                  ))}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
