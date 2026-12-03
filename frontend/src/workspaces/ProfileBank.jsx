import { useState, useMemo } from 'react';
import { Lock, Unlock, Plus, Info, Search } from 'lucide-react';
import { MAX_LEVEL, levelToXp } from '../legacyMath';
import { MASTERY_GUILD_RANKS } from '../data/masteryRanks';
import { SKILLS, DEFAULT_ITEMS } from '../data/defaults';
import NumField from '../ui/NumField.jsx';

// ============================================================================
// WORKSPACE 5: CHARACTER PROFILE, BANK & DATA EDITOR
// ============================================================================

function ProfileBankWorkspace({ state, setState, items = DEFAULT_ITEMS, liveCatalog, showToast }) {
  const [bankSearch, setBankSearch] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(true);
  const [newRecipe, setNewRecipe] = useState({
    name: '',
    skill: 'Smithing',
    level: 1,
    xp: 25,
    interval: 2.5,
    directGp: 50,
  });

  const updateSkillLevel = (skillId, lvl) => {
    const clamped = Math.max(1, Math.min(MAX_LEVEL, Number(lvl) || 1));
    setState((prev) => ({
      ...prev,
      skills: { ...prev.skills, [skillId]: { level: clamped, xp: levelToXp(clamped) } },
    }));
  };

  const updateBankQty = (itemId, qty) => {
    setState((prev) => ({
      ...prev,
      bank: { ...prev.bank, [itemId]: Math.max(0, Math.floor(Number(qty) || 0)) },
    }));
  };

  const toggleKeep = (itemId) => {
    setState((prev) => ({
      ...prev,
      keepList: { ...prev.keepList, [itemId]: !prev.keepList[itemId] },
    }));
  };

  const addCustomAction = (e) => {
    e.preventDefault();
    if (!newRecipe.name.trim()) return;
    const action = {
      id: `custom_${Date.now()}`,
      skill: newRecipe.skill,
      name: newRecipe.name.trim(),
      level: Number(newRecipe.level) || 1,
      xp: Number(newRecipe.xp) || 10,
      interval: Number(newRecipe.interval) || 2.5,
      directGp: Number(newRecipe.directGp) || 0,
      inputs: [],
    };
    setState((prev) => ({
      ...prev,
      customActions: [...(prev.customActions || []), action],
    }));
    setNewRecipe({ ...newRecipe, name: '' });
    showToast(`Added custom action: ${action.name}`);
  };

  const filteredBankItems = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return Object.entries(items)
      .filter(([id, item]) => {
        const qty = state.bank[id] || 0;
        if (ownedOnly && qty <= 0) return false;
        if (!q) return true;
        return (item.name || id).toLowerCase().includes(q) || id.includes(q);
      })
      .sort((a, b) => (state.bank[b[0]] || 0) * (b[1].sell || 1) - (state.bank[a[0]] || 0) * (a[1].sell || 1));
  }, [items, state.bank, bankSearch, ownedOnly]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Character Profile, Bank & Data Editor</h2>
        <p className="text-xs text-slate-400">
          {liveCatalog?.actions
            ? 'Live Sync keeps your levels, GP, bank, and per-skill modifiers up to date from the selected save.'
            : "All edits auto-save to your browser's localStorage and immediately update every optimizer."}
        </p>
      </div>

      {/* Fallback Modifiers & Guild Rank */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-2">
        {liveCatalog?.actions && (
          <div className="text-[11px] text-emerald-300/90 flex items-center gap-1.5">
            <Info size={13} />
            Live Sync is active: exact per-skill modifiers are read from your save automatically. The fields below only apply when Sync is paused.
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Mastery Guild</label>
            <select
              value={state.masteryRank}
              onChange={(e) => setState((prev) => ({ ...prev, masteryRank: e.target.value }))}
              className="w-full bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
            >
              {Object.keys(MASTERY_GUILD_RANKS).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <NumField label="Current GP" value={state.gp} onChange={(v) => setState((p) => ({ ...p, gp: v }))} />
          <NumField label="Astrology XP %" value={state.modifiers.astroXp} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, astroXp: v } }))} />
          <NumField label="Speed Reduc. %" value={state.modifiers.speedPct} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, speedPct: v } }))} />
          <NumField label="Preservation %" value={state.modifiers.presPct} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, presPct: v } }))} />
          <NumField label="Doubling %" value={state.modifiers.doublePct} onChange={(v) => setState((p) => ({ ...p, modifiers: { ...p.modifiers, doublePct: v } }))} />
        </div>
      </div>

      {/* 25-Skill Grid */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
        <h3 className="text-sm font-bold text-white">25 Early Access Skills</h3>
        {['Gathering', 'Artisan', 'Combat'].map((cat) => (
          <div key={cat} className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{cat}</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {SKILLS.filter((s) => s.category === cat).map((s) => (
                <div key={s.id} className="flex items-center justify-between bg-[#0b0f17] border border-slate-800 rounded-xl px-3 py-2">
                  <span className={`text-xs font-medium ${s.color}`}>{s.id}</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={state.skills[s.id]?.level || 1}
                    onChange={(e) => updateSkillLevel(s.id, e.target.value)}
                    className="w-14 bg-[#131a26] border border-slate-700 rounded-lg px-2 py-1 text-xs text-right text-white font-bold"
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Bank Inventory & Keep-List */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-white">
            Bank Inventory & Keep-List Guardrails{' '}
            <span className="text-xs font-normal text-slate-400">({filteredBankItems.length} shown)</span>
          </h3>
          <div className="flex items-center gap-3 text-xs">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
              <input
                type="text"
                placeholder="Search items..."
                value={bankSearch}
                onChange={(e) => setBankSearch(e.target.value)}
                className="bg-[#0b0f17] border border-slate-700 rounded-lg pl-8 pr-3 py-1 text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={ownedOnly}
                onChange={(e) => setOwnedOnly(e.target.checked)}
                className="accent-amber-500"
              />
              Owned Only
            </label>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-400">
          Protected items are excluded from bank liquidation recommendations. New profiles start with no protected items; each lock is controlled here.
        </p>
        {!state.keepListVersion && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-amber-100">
            <span>Older versions may have preselected suggested items such as Feathers. Review those locks before using liquidation.</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setState((prev) => ({ ...prev, keepListVersion: 1 }))}
                className="rounded-md border border-slate-700 px-2 py-1 text-slate-200 hover:border-slate-500"
              >
                Keep current locks
              </button>
              <button
                type="button"
                onClick={() => setState((prev) => ({
                  ...prev,
                  keepList: {
                    ...prev.keepList,
                    ...Object.fromEntries(Object.entries(DEFAULT_ITEMS).filter(([, item]) => item.keepDefault).map(([id]) => [id, false])),
                  },
                  keepListVersion: 1,
                }))}
                className="rounded-md border border-amber-500/40 px-2 py-1 font-semibold text-amber-200 hover:bg-amber-500/10"
              >
                Clear old suggested locks
              </button>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-96 overflow-y-auto pr-1">
          {filteredBankItems.slice(0, 150).map(([id, item]) => (
            <div key={id} className="flex items-center justify-between gap-2 bg-[#0b0f17] border border-slate-800 rounded-xl px-3 py-2 text-xs">
              <div className="min-w-0">
                <div className="font-medium text-slate-200 truncate">{item.name}</div>
                <div className="text-[10px] text-slate-500">{item.sell || 0} GP</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="number"
                  min={0}
                  value={state.bank[id] || 0}
                  onChange={(e) => updateBankQty(id, e.target.value)}
                  className="w-20 bg-[#131a26] border border-slate-700 rounded-lg px-2 py-1 text-right text-white"
                />
                <button
                  onClick={() => toggleKeep(id)}
                  type="button"
                  title={state.keepList[id] ? `Remove ${item.name} protection` : `Protect ${item.name} from liquidation`}
                  aria-label={state.keepList[id] ? `Remove ${item.name} protection` : `Protect ${item.name} from liquidation`}
                  aria-pressed={Boolean(state.keepList[id])}
                  className={`p-1.5 rounded-lg border ${
                    state.keepList[id]
                      ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                      : 'bg-slate-800 text-slate-500 border-slate-700'
                  }`}
                >
                  {state.keepList[id] ? <Lock size={12} /> : <Unlock size={12} />}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Custom Recipe / Hotfix Override Form */}
      <form onSubmit={addCustomAction} className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-white">Add Custom Action / Early Access Hotfix Override</h3>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <input
            type="text"
            placeholder="Action Name"
            value={newRecipe.name}
            onChange={(e) => setNewRecipe({ ...newRecipe, name: e.target.value })}
            className="col-span-2 bg-[#0b0f17] border border-slate-700 rounded-lg px-3 py-2 text-white"
          />
          <select
            value={newRecipe.skill}
            onChange={(e) => setNewRecipe({ ...newRecipe, skill: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          >
            {SKILLS.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
          </select>
          <input
            type="number"
            placeholder="Lv"
            value={newRecipe.level}
            onChange={(e) => setNewRecipe({ ...newRecipe, level: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          />
          <input
            type="number"
            placeholder="XP"
            value={newRecipe.xp}
            onChange={(e) => setNewRecipe({ ...newRecipe, xp: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          />
          <button
            type="submit"
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg px-3 py-2 flex items-center justify-center gap-1"
          >
            <Plus size={14} /> Add
          </button>
        </div>
      </form>
    </div>
  );
}

export default ProfileBankWorkspace;
