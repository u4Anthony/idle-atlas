import { useState, useMemo } from 'react';
import { Lock, Unlock, Plus, Search, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { maxLevel } from '../xpTable';
import { CATEGORY_ORDER as SKILL_CATEGORY_ORDER } from '../data/defaults';
import NumField from '../ui/NumField.jsx';

// ============================================================================
// WORKSPACE 5: CHARACTER PROFILE, BANK & DATA EDITOR
// ============================================================================

// Items that keep lists from before keepListVersion 1 locked by default; "Clear old suggested locks" unlocks them.
const OLD_SUGGESTED_LOCKS = ['normal_logs', 'oak_logs', 'feathers', 'glow_spores'];
const BANK_PAGE_SIZE = 60;
const CATEGORY_ORDER = ['Equipment', 'Weapon', 'Food', 'Toolbelt', 'Openable', 'HuntingTrap', 'Bury', 'Compost', 'FishingBait'];
const CATEGORY_LABELS = {
  Equipment: 'Equipment',
  Weapon: 'Weapons',
  Food: 'Food',
  Toolbelt: 'Toolbelt',
  Openable: 'Openable',
  HuntingTrap: 'Hunting traps',
  Bury: 'Bury',
  Compost: 'Compost',
  FishingBait: 'Fishing bait',
};

function itemCategories(item) {
  return Array.isArray(item?.capabilities)
    ? item.capabilities.filter((capability) => typeof capability === 'string' && capability)
    : [];
}

function categoryLabel(capability) {
  return CATEGORY_LABELS[capability]
    || capability.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
}

function ProfileBankWorkspace({
  state,
  setState,
  items,
  skills = [],
  xpTable,
  saveSkills,
  onUpdateSkillLevel,
  onResetSkillLevel,
  showToast,
}) {
  const [bankSearch, setBankSearch] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [bankPage, setBankPage] = useState(1);
  const [newRecipe, setNewRecipe] = useState({
    name: '',
    skill: 'Smithing',
    level: 1,
    xp: 25,
    interval: 2.5,
    directGp: 50,
  });
  const customSkill = skills.some((skill) => skill.id === newRecipe.skill)
    ? newRecipe.skill
    : skills[0]?.id || newRecipe.skill;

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

  const updateKeepReason = (itemId, reason) => {
    setState((prev) => {
      const keepReasons = { ...(prev.keepReasons || {}) };
      if (reason.trim()) keepReasons[itemId] = reason;
      else delete keepReasons[itemId];
      return { ...prev, keepReasons };
    });
  };

  const setKeepForItems = (itemIds, protectedFlag) => {
    if (itemIds.length === 0) return;
    setState((prev) => {
      const keepList = { ...prev.keepList };
      for (const itemId of itemIds) keepList[itemId] = protectedFlag;
      return { ...prev, keepList };
    });
    showToast(`${protectedFlag ? 'Protected' : 'Unprotected'} ${itemIds.length} filtered item${itemIds.length === 1 ? '' : 's'}.`);
  };

  const addCustomAction = (e) => {
    e.preventDefault();
    if (!newRecipe.name.trim()) return;
    const action = {
      id: `custom_${Date.now()}`,
      skill: customSkill,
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

  const categoryOptions = useMemo(() => {
    const capabilities = new Set();
    for (const item of Object.values(items)) {
      const itemCaps = itemCategories(item);
      for (const capability of itemCaps) capabilities.add(capability);
    }
    const extraCapabilities = [...capabilities]
      .filter((capability) => !CATEGORY_ORDER.includes(capability))
      .sort();
    return [
      { id: 'all', label: 'All categories' },
      ...CATEGORY_ORDER.map((capability) => ({ id: capability, label: categoryLabel(capability) })),
      ...extraCapabilities.map((capability) => ({ id: capability, label: categoryLabel(capability) })),
      { id: 'Other', label: 'Other' },
    ];
  }, [items]);

  const skillCategories = useMemo(() => {
    const present = new Set(skills.map((skill) => skill.category));
    return [
      ...SKILL_CATEGORY_ORDER.filter((category) => present.has(category)),
      ...[...present].filter((category) => !SKILL_CATEGORY_ORDER.includes(category)).sort(),
    ];
  }, [skills]);

  const filteredBankItems = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    return Object.entries(items)
      .filter(([id, item]) => {
        const qty = state.bank[id] || 0;
        if (ownedOnly && qty <= 0) return false;
        const capabilities = itemCategories(item);
        if (categoryFilter === 'Other' && capabilities.length > 0) return false;
        if (categoryFilter !== 'all' && categoryFilter !== 'Other' && !capabilities.includes(categoryFilter)) {
          return false;
        }
        if (!q) return true;
        return (item.name || id).toLowerCase().includes(q) || id.includes(q);
      })
      .sort((a, b) => (state.bank[b[0]] || 0) * (b[1].sell || 1) - (state.bank[a[0]] || 0) * (a[1].sell || 1));
  }, [items, state.bank, bankSearch, ownedOnly, categoryFilter]);

  const pageCount = Math.max(1, Math.ceil(filteredBankItems.length / BANK_PAGE_SIZE));
  const currentPage = Math.min(bankPage, pageCount);
  const pageStart = (currentPage - 1) * BANK_PAGE_SIZE;
  const visibleBankItems = filteredBankItems.slice(pageStart, pageStart + BANK_PAGE_SIZE);
  const rangeStart = filteredBankItems.length === 0 ? 0 : pageStart + 1;
  const rangeEnd = Math.min(pageStart + BANK_PAGE_SIZE, filteredBankItems.length);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Character Profile, Bank & Data Editor</h2>
          <p className="text-xs text-slate-400">
            Live Sync keeps your levels, GP and bank up to date from the selected save. Every rate uses the save’s own bonuses.
          </p>
        </div>
        {/* What-if GP, next to the heading like the other tabs' controls */}
        <div className="w-full sm:w-44 shrink-0 text-xs">
          <NumField label="Current GP" value={state.gp} onChange={(v) => setState((p) => ({ ...p, gp: v }))} />
        </div>
      </div>

      {/* 25-Skill Grid */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-4">
        <h3 className="text-sm font-bold text-white">Skills</h3>
        {skillCategories.map((cat) => (
          <div key={cat} className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">{cat}</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {skills.filter((s) => s.category === cat).map((s) => {
                const overridden = Boolean(state.skillOverrides?.[s.id]);
                const saveLevel = saveSkills?.[s.id]?.level;
                return (
                  <div
                    key={s.id}
                    className={`rounded-xl border px-3 py-2 ${
                      overridden
                        ? 'border-amber-500/40 bg-amber-500/5'
                        : 'border-slate-800 bg-[#0b0f17]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-medium ${s.color}`}>{s.id}</span>
                      <input
                        type="number"
                        min={1}
                        max={maxLevel(xpTable)}
                        aria-label={`${s.id} level`}
                        value={state.skills[s.id]?.level || 1}
                        onChange={(e) => onUpdateSkillLevel(s.id, e.target.value)}
                        className={`w-14 rounded-lg border px-2 py-1 text-right text-xs font-bold text-white ${
                          overridden ? 'border-amber-500/50 bg-amber-500/10' : 'border-slate-700 bg-[#131a26]'
                        }`}
                      />
                    </div>
                    {overridden && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-amber-500/20 pt-1.5">
                        <span className="text-[10px] font-medium text-amber-200">
                          Edited{saveLevel !== undefined ? ` · Save Lv ${saveLevel}` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => onResetSkillLevel(s.id)}
                          aria-label={`Reset ${s.id} to save level${saveLevel !== undefined ? ` ${saveLevel}` : ''}`}
                          className="flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20"
                        >
                          <RotateCcw size={10} aria-hidden="true" />
                          Reset
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Bank Inventory & Keep-List */}
      <div className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-white">
            Bank Inventory & Keep-List Guardrails{' '}
            <span className="text-xs font-normal text-slate-400">
              ({rangeStart}–{rangeEnd} of {filteredBankItems.length} shown)
            </span>
          </h3>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2 text-slate-400" />
              <input
                type="text"
                placeholder="Search items..."
                aria-label="Search bank items"
                value={bankSearch}
                onChange={(e) => {
                  setBankSearch(e.target.value);
                  setBankPage(1);
                }}
                className="bg-[#0b0f17] border border-slate-700 rounded-lg pl-8 pr-3 py-1 text-white focus:outline-none focus:border-amber-500"
              />
            </div>
            <select
              aria-label="Filter bank by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setBankPage(1);
              }}
              className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-1 text-white focus:outline-none focus:border-amber-500"
            >
              {categoryOptions.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={ownedOnly}
                onChange={(e) => {
                  setOwnedOnly(e.target.checked);
                  setBankPage(1);
                }}
                className="accent-amber-500"
              />
              Owned Only
            </label>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-400">
          Protected items are excluded from bank liquidation recommendations. New profiles start with no protected items; each lock is controlled here.
          Use the category filter, then bulk protect/unprotect every item matching the current filters.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0b0f17]/60 px-3 py-2 text-xs">
          <span className="text-slate-400">
            Bulk actions apply to all {filteredBankItems.length} filtered item{filteredBankItems.length === 1 ? '' : 's'}.
          </span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={filteredBankItems.length === 0}
              onClick={() => setKeepForItems(filteredBankItems.map(([id]) => id), true)}
              className="rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Protect filtered
            </button>
            <button
              type="button"
              disabled={filteredBankItems.length === 0}
              onClick={() => setKeepForItems(filteredBankItems.map(([id]) => id), false)}
              className="rounded-md border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Unprotect filtered
            </button>
          </div>
        </div>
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
                    ...Object.fromEntries(OLD_SUGGESTED_LOCKS.map((id) => [id, false])),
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
          {visibleBankItems.map(([id, item]) => {
            const categories = itemCategories(item);
            const keepReason = state.keepReasons?.[id] || '';
            return (
              <div key={id} className="space-y-1.5 bg-[#0b0f17] border border-slate-800 rounded-xl px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-200 truncate">{item.name}</div>
                    <div className="text-[10px] text-slate-400">
                      {item.sell || 0} GP · {categories.length > 0 ? categories.map(categoryLabel).join(', ') : 'Other'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      min={0}
                      aria-label={`Quantity of ${item.name}`}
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
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      {state.keepList[id] ? <Lock size={12} /> : <Unlock size={12} />}
                    </button>
                  </div>
                </div>
                {state.keepList[id] && (
                  <input
                    type="text"
                    maxLength={200}
                    value={keepReason}
                    onChange={(e) => updateKeepReason(id, e.target.value)}
                    placeholder="Reason protected (optional)"
                    aria-label={`Protection reason for ${item.name}`}
                    className="w-full rounded-lg border border-slate-800 bg-[#131a26] px-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-400 focus:border-sky-500/60 focus:outline-none"
                  />
                )}
              </div>
            );
          })}
        </div>
        {filteredBankItems.length === 0 && (
          <p className="rounded-xl border border-slate-800 bg-[#0b0f17] px-3 py-4 text-center text-xs text-slate-400">
            No bank items match the current search, category, and ownership filters.
          </p>
        )}
        {filteredBankItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs">
            <span className="text-slate-400">Page {currentPage} of {pageCount}</span>
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Previous bank page"
                disabled={currentPage === 1}
                onClick={() => setBankPage(Math.max(1, currentPage - 1))}
                className="flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ChevronLeft size={13} /> Previous
              </button>
              <button
                type="button"
                aria-label="Next bank page"
                disabled={currentPage === pageCount}
                onClick={() => setBankPage(Math.min(pageCount, currentPage + 1))}
                className="flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-slate-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next <ChevronRight size={13} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Custom Recipe / Hotfix Override Form */}
      <form onSubmit={addCustomAction} className="bg-[#131a26] border border-slate-800 rounded-2xl p-4 space-y-3">
        <h3 className="text-sm font-bold text-white">Add Custom Action / Early Access Hotfix Override</h3>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
          <input
            type="text"
            placeholder="Action Name"
            aria-label="Custom action name"
            value={newRecipe.name}
            onChange={(e) => setNewRecipe({ ...newRecipe, name: e.target.value })}
            className="col-span-2 bg-[#0b0f17] border border-slate-700 rounded-lg px-3 py-2 text-white"
          />
          <select
            value={customSkill}
            aria-label="Custom action skill"
            onChange={(e) => setNewRecipe({ ...newRecipe, skill: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          >
            {skills.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
          </select>
          <input
            type="number"
            placeholder="Lv"
            aria-label="Custom action level"
            value={newRecipe.level}
            onChange={(e) => setNewRecipe({ ...newRecipe, level: e.target.value })}
            className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2 py-2 text-white"
          />
          <input
            type="number"
            placeholder="XP"
            aria-label="Custom action XP"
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
