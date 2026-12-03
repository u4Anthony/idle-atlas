import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Sparkles,
  Coins,
  Clock,
  Shield,
  Database,
  AlertTriangle,
  CheckCircle2,
  Download,
  Upload,
  TrendingUp,
  Layers,
  Copy,
  Menu,
  X,
  RefreshCw
} from 'lucide-react';
import { useMelvorLiveSync } from './hooks/useMelvorLiveSync';
import { MAX_LEVEL, levelToXp, xpToLevel } from './legacyMath';
import { fmtNum } from './format';
import { MASTERY_GUILD_RANKS } from './data/masteryRanks';
import { SKILL_LOOKUP, DEFAULT_ITEMS, DEFAULT_ACTIONS, PRESETS } from './data/defaults';
import SkillLevelingWorkspace from './workspaces/SkillLeveling.jsx';
import GoldOptimizerWorkspace from './workspaces/GoldOptimizer.jsx';
import AfkPlannerWorkspace from './workspaces/AfkPlanner.jsx';
import RoiCombatWorkspace from './workspaces/RoiCombat.jsx';
import ProfileBankWorkspace from './workspaces/ProfileBank.jsx';

const STORAGE_KEY = 'mi2_optimizer_state_v1';

const buildInitialState = (presetKey = 'mid') => {
  const p = PRESETS[presetKey];
  return {
    presetKey,
    gp: p.gp,
    masteryRank: p.masteryRank,
    thugChestKey: p.thugChestKey,
    modifiers: { ...p.modifiers },
    skills: JSON.parse(JSON.stringify(p.skills)),
    bank: { ...p.bank },
    keepList: {},
    keepListVersion: 1,
    customActions: [],
  };
};


// ============================================================================
// 6. MAIN APPLICATION COMPONENT
// ============================================================================

export default function App() {
  const [state, setState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage errors
    }
    return buildInitialState('mid');
  });

  const [activeTab, setActiveTab] = useState('leveling');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [liveSyncEnabled, setLiveSyncEnabled] = useState(true);

  const [liveCatalog, setLiveCatalog] = useState({
    character: '',
    items: null,
    actions: null,
    bonusesBySkill: {},
    masteryRanks: {},
    safety: null,
    warnings: [],
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  const showToast = useCallback((msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  }, []);

  // Apply full live save snapshots without wiping targets or keep-list settings.
  const handleLiveProfile = useCallback((incoming) => {
    if (!incoming) return;

    if (incoming.items || incoming.actions || incoming.bonusesBySkill) {
      setLiveCatalog((prev) => ({
        character: incoming.character || prev.character,
        items: incoming.items || prev.items,
        actions: incoming.actions || prev.actions,
        bonusesBySkill: incoming.bonusesBySkill || prev.bonusesBySkill,
        masteryRanks: incoming.masteryRanks || prev.masteryRanks,
        safety: incoming.safety || prev.safety,
        warnings: incoming.warnings || [],
      }));
    }

    setState((prev) => {
      let changed = false;
      const next = { ...prev };

      if (typeof incoming.gp === 'number' && !Number.isNaN(incoming.gp)) {
        next.gp = incoming.gp;
        changed = true;
      }

      if (incoming.levels && typeof incoming.levels === 'object') {
        let skillsChanged = false;
        const nextSkills = { ...prev.skills };

        Object.entries(incoming.levels).forEach(([rawKey, val]) => {
          const matchedId = SKILL_LOOKUP[rawKey.toLowerCase()];
          if (!matchedId) return;

          if (typeof val === 'number' && !Number.isNaN(val)) {
            const clamped = Math.max(1, Math.min(MAX_LEVEL, Math.floor(val)));
            nextSkills[matchedId] = { level: clamped, xp: levelToXp(clamped) };
            skillsChanged = true;
          } else if (val && typeof val === 'object') {
            const rawXp = typeof val.xp === 'number' && !Number.isNaN(val.xp)
              ? Math.max(0, Math.floor(val.xp))
              : null;
            const rawLvl = typeof val.level === 'number' && !Number.isNaN(val.level)
              ? Math.max(1, Math.min(MAX_LEVEL, Math.floor(val.level)))
              : rawXp !== null
              ? xpToLevel(rawXp)
              : null;

            if (rawLvl !== null) {
              nextSkills[matchedId] = {
                level: rawLvl,
                xp: rawXp !== null ? rawXp : levelToXp(rawLvl),
              };
              skillsChanged = true;
            }
          }
        });

        if (skillsChanged) {
          next.skills = nextSkills;
          changed = true;
        }
      }

      if (incoming.bank && typeof incoming.bank === 'object') {
        const nextBank = Object.fromEntries(
          Object.entries(incoming.bank)
            .filter(([, qty]) => typeof qty === 'number' && Number.isFinite(qty))
            .map(([itemId, qty]) => [itemId, Math.max(0, Math.floor(qty))])
        );
        const bankChanged = Object.keys(prev.bank).length !== Object.keys(nextBank).length
          || Object.entries(nextBank).some(([itemId, qty]) => prev.bank[itemId] !== qty);

        if (bankChanged) {
          next.bank = nextBank;
          changed = true;
        }
      }

      return changed ? next : prev;
    });
  }, []);

  const liveSync = useMelvorLiveSync({
    onProfileUpdate: handleLiveProfile,
    enabled: liveSyncEnabled,
  });

  const activeItems = useMemo(
    () => (liveCatalog.items ? { ...DEFAULT_ITEMS, ...liveCatalog.items } : DEFAULT_ITEMS),
    [liveCatalog.items]
  );

  const allActions = useMemo(
    () => [...(liveCatalog.actions || DEFAULT_ACTIONS), ...(state.customActions || [])],
    [liveCatalog.actions, state.customActions]
  );

  const totalLevel = useMemo(
    () => Object.values(state.skills).reduce((acc, s) => acc + (s.level || 1), 0),
    [state.skills]
  );

  const activeBonusCount = useMemo(
    () =>
      Object.values(liveCatalog.bonusesBySkill || {}).reduce(
        (acc, entry) => acc + (entry?.sources?.length || 0),
        0
      ),
    [liveCatalog.bonusesBySkill]
  );

  const applyPreset = (key) => {
    setState(buildInitialState(key));
    showToast(`Loaded preset: ${PRESETS[key].name}`);
  };

  const handleExportJson = () => {
    const str = JSON.stringify(state, null, 2);
    setJsonInput(str);
    setShowJsonModal(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonInput);
      if (!parsed.skills || !parsed.bank) {
        showToast('Invalid JSON: missing skills or bank object.', 'error');
        return;
      }
      setState(parsed);
      setShowJsonModal(false);
      showToast('Profile & data imported successfully!');
    } catch {
      showToast('Failed to parse JSON. Check syntax.', 'error');
    }
  };

  const navItems = [
    { id: 'leveling', label: 'Skill Leveling', icon: TrendingUp },
    { id: 'gold', label: 'Gold Optimizer', icon: Coins },
    { id: 'afk', label: 'Offline / AFK', icon: Clock },
    { id: 'roi', label: 'ROI & Combat', icon: Shield },
    { id: 'profile', label: 'Profile & Bank', icon: Database },
  ];

  const syncTooltip = liveSync.error
    ? `Sync error: ${liveSync.error}`
    : liveSync.decoderMode === 'builtin-inspector'
    ? 'Watching saves with the built-in profile reader'
    : liveSync.decoderMode
    ? `Live sync active (${liveSync.decoderMode})`
    : 'Toggle live save sync';

  const isDynamicLive = liveSyncEnabled && liveSync.status === 'connected' && Boolean(liveCatalog.actions);

  return (
    <div className="app-shell min-h-screen bg-[#0b0f17] text-slate-100 flex flex-col font-sans selection:bg-amber-500/30">
      {/* Persistent Top Status Bar */}
      <header className="sticky top-0 z-30 bg-[#131a26]/95 backdrop-blur border-b border-slate-800/80 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-lg bg-slate-800/80 text-slate-300 hover:text-white"
              aria-label="Toggle navigation"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <Sparkles size={19} className="text-slate-950" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white flex items-center gap-2">
                <span className="font-serif">Idle Atlas</span>
                {liveCatalog.character ? (
                  <span className="hidden sm:inline-block text-[10px] tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {liveCatalog.character}
                  </span>
                ) : (
                  <span className="hidden sm:inline-block text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    EA v0.2
                  </span>
                )}
              </h1>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                {isDynamicLive
                  ? `Dynamic Engine • ${liveCatalog.actions.length.toLocaleString()} Unpacked Actions • ${activeBonusCount} Active Bonuses`
                  : 'Melvor Idle 2 companion • progression, bank & combat planning'}
              </p>
            </div>
          </div>

          <div className="flex items-center flex-wrap gap-2 sm:gap-3">
            {/* Live Save Sync Pill */}
            <div
              title={syncTooltip}
              className="flex items-center gap-2 text-xs bg-[#0b0f17] border border-slate-700/90 px-2.5 py-1.5 rounded-lg"
            >
              <button
                type="button"
                onClick={() => setLiveSyncEnabled((prev) => !prev)}
                className="flex items-center gap-1.5 text-slate-200 hover:text-white transition"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    !liveSyncEnabled
                      ? 'bg-slate-500'
                      : liveSync.status === 'connected'
                      ? 'bg-emerald-400 animate-pulse'
                      : liveSync.status === 'error'
                      ? 'bg-rose-400'
                      : 'bg-amber-400'
                  }`}
                />
                <span className="font-medium">
                  {!liveSyncEnabled
                    ? 'Sync Paused'
                    : liveSync.status === 'connected'
                    ? 'Live Sync'
                    : liveSync.status === 'error'
                    ? 'Sync Error'
                    : 'Connecting'}
                </span>
              </button>

              {liveSyncEnabled && liveSync.saves.length > 0 && (
                <select
                  value={liveSync.selectedSaveId}
                  onChange={(e) => liveSync.setSelectedSaveId(e.target.value)}
                  className="bg-[#131a26] text-slate-200 rounded px-1.5 py-0.5 border border-slate-700 focus:outline-none focus:border-amber-500 max-w-[160px] truncate"
                >
                  {liveSync.saves.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fileName}
                    </option>
                  ))}
                </select>
              )}

              {liveSyncEnabled && (
                <button
                  type="button"
                  onClick={liveSync.syncNow}
                  className="text-amber-400 hover:text-amber-300 flex items-center gap-1"
                  title="Force refresh save file now"
                >
                  <RefreshCw size={12} />
                </button>
              )}

              {liveSyncEnabled && liveSync.lastSyncedAt && (
                <span className="hidden md:inline text-[11px] text-slate-400">
                  {liveSync.lastSyncedAt.toLocaleTimeString()}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-[#0b0f17] border border-slate-800 text-xs">
              <div className="flex items-center gap-1.5">
                <Layers size={14} className="text-sky-400" />
                <span className="text-slate-400">Total:</span>
                <span className="font-bold text-white">{totalLevel}</span>
              </div>
              <span className="text-slate-700">|</span>
              <div className="flex items-center gap-1.5">
                <Coins size={14} className="text-amber-400" />
                <span className="font-bold text-amber-300">{fmtNum(state.gp)} GP</span>
              </div>
            </div>

            <select
              value={state.presetKey}
              onChange={(e) => applyPreset(e.target.value)}
              className="bg-[#0b0f17] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              title="Switch starter preset"
            >
              {Object.entries(PRESETS).map(([k, p]) => (
                <option key={k} value={k}>{p.name}</option>
              ))}
            </select>

            <button
              onClick={handleExportJson}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 border border-slate-700 transition"
            >
              <Download size={14} />
              <span className="hidden sm:inline">Save / Load JSON</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex-1 max-w-7xl w-full mx-auto flex flex-col lg:flex-row">
        {/* Sidebar Navigation */}
        <aside
          className={`${
            mobileMenuOpen ? 'block' : 'hidden'
          } lg:block w-full lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-[#0e141f] p-3`}
        >
          <nav className="flex flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition text-left ${
                    active
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <Icon size={17} className={active ? 'text-amber-400' : 'text-slate-500'} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Engine / Modifiers Summary */}
          <div className="mt-6 p-3.5 rounded-xl bg-[#131a26] border border-slate-800/90 text-xs space-y-2">
            <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              {isDynamicLive ? 'Dynamic Live Engine' : 'Fallback Modifiers'}
            </div>
            {isDynamicLive ? (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-400">Unpacked Actions</span>
                  <span className="text-emerald-300 font-semibold">{liveCatalog.actions.length.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Catalog Items</span>
                  <span className="text-sky-300 font-semibold">{Object.keys(activeItems).length.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Active Bonuses</span>
                  <span className="text-amber-300 font-semibold">{activeBonusCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Bank Stacks</span>
                  <span className="text-purple-300 font-semibold">
                    {Object.values(state.bank).filter((q) => q > 0).length}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 pt-1 leading-relaxed">
                  Reading Astrology nodes, Shop gear, Toolbelts & Mastery from the selected save.
                </p>
              </>
            ) : (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-400">Mastery Guild</span>
                  <span className="text-amber-300 font-semibold">{state.masteryRank}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Astrology XP</span>
                  <span className="text-sky-300 font-semibold">+{state.modifiers.astroXp}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Speed Reduction</span>
                  <span className="text-emerald-300 font-semibold">-{state.modifiers.speedPct}%</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Preservation</span>
                  <span className="text-purple-300 font-semibold">
                    {Math.min(80, state.modifiers.presPct + MASTERY_GUILD_RANKS[state.masteryRank].presBonus)}%
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Doubling</span>
                  <span className="text-cyan-300 font-semibold">
                    {state.modifiers.doublePct + MASTERY_GUILD_RANKS[state.masteryRank].doubleBonus}%
                  </span>
                </div>
              </>
            )}
          </div>
        </aside>

        {/* Active Workspace */}
        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
          {activeTab === 'leveling' && (
            <SkillLevelingWorkspace
              state={state}
              setState={setState}
              allActions={allActions}
              items={activeItems}
              liveCatalog={liveCatalog}
              liveSync={liveSync}
              liveSyncEnabled={liveSyncEnabled}
            />
          )}
          {activeTab === 'gold' && (
            <GoldOptimizerWorkspace
              state={state}
              setState={setState}
              allActions={allActions}
              items={activeItems}
            />
          )}
          {activeTab === 'afk' && (
            <AfkPlannerWorkspace
              state={state}
              allActions={allActions}
              items={activeItems}
            />
          )}
          {activeTab === 'roi' && (
            <RoiCombatWorkspace state={state} liveCatalog={liveCatalog} fetchSafety={liveSync.fetchSafety} />
          )}
          {activeTab === 'profile' && (
            <ProfileBankWorkspace
              state={state}
              setState={setState}
              allActions={allActions}
              items={activeItems}
              liveCatalog={liveCatalog}
              showToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl shadow-xl border text-sm font-medium flex items-center gap-2 ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
              : 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
          }`}
        >
          {toast.type === 'error' ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          {toast.msg}
        </div>
      )}

      {/* Save / Load JSON Modal */}
      {showJsonModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#131a26] border border-slate-700 rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Database size={18} className="text-amber-400" />
                Save / Load Optimizer State (JSON)
              </h3>
              <button onClick={() => setShowJsonModal(false)} className="text-slate-400 hover:text-white">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Copy this JSON to back up your profile, bank, and custom recipes, or paste a saved JSON below to restore it.
            </p>
            <textarea
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              rows={12}
              className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(jsonInput);
                  showToast('Copied JSON to clipboard!');
                }}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <Copy size={14} /> Copy
              </button>
              <button
                onClick={handleImportJson}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 flex items-center gap-1.5"
              >
                <Upload size={14} /> Import & Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
