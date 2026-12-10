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
  RefreshCw,
  Lock
} from 'lucide-react';
import { useMelvorLiveSync } from './hooks/useMelvorLiveSync';
import { useModalFocus } from './hooks/useModalFocus';
import { useSkillOverrides } from './hooks/useSkillOverrides';
import { clampLevel, levelToXp, resolveXpTable, xpToLevel } from './xpTable';
import { fmtNum } from './format';
import { SKILL_LOOKUP } from './data/defaults';
import { EMPTY_STATE, normalizeState } from './stateSchema';
import NoSaveScreen from './ui/NoSaveScreen.jsx';
import DataQuality from './ui/DataQuality.jsx';
import SkillLevelingWorkspace from './workspaces/SkillLeveling.jsx';
import GoldOptimizerWorkspace from './workspaces/GoldOptimizer.jsx';
import AfkPlannerWorkspace from './workspaces/AfkPlanner.jsx';
import RoiCombatWorkspace from './workspaces/RoiCombat.jsx';
import ProfileBankWorkspace from './workspaces/ProfileBank.jsx';

const STORAGE_KEY = 'mi2_optimizer_state_v1';

// The save's own skill levels and XP, keyed by skill id, from a profile's `levels`.
function skillsFromLevels(levels, xpTable) {
  const skills = {};
  Object.entries(levels).forEach(([rawKey, val]) => {
    const matchedId = SKILL_LOOKUP[rawKey.toLowerCase()];
    if (!matchedId) return;

    if (typeof val === 'number' && !Number.isNaN(val)) {
      const clamped = clampLevel(xpTable, val);
      skills[matchedId] = { level: clamped, xp: levelToXp(xpTable, clamped) };
    } else if (val && typeof val === 'object') {
      const rawXp = typeof val.xp === 'number' && !Number.isNaN(val.xp)
        ? Math.max(0, Math.floor(val.xp))
        : null;
      const rawLvl = typeof val.level === 'number' && !Number.isNaN(val.level)
        ? clampLevel(xpTable, val.level)
        : rawXp !== null
        ? xpToLevel(xpTable, rawXp)
        : null;

      if (rawLvl !== null) {
        skills[matchedId] = {
          level: rawLvl,
          xp: rawXp !== null ? rawXp : levelToXp(xpTable, rawLvl),
        };
      }
    }
  });
  return skills;
}

function loadState(raw, base = EMPTY_STATE) {
  return normalizeState(raw, { base, strict: false }).state;
}


// ============================================================================
// 6. MAIN APPLICATION COMPONENT
// ============================================================================

export default function App() {
  const [state, setState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      const parsed = saved && JSON.parse(saved);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return loadState(parsed);
    } catch {
      // ignore storage errors
    }
    return EMPTY_STATE;
  });

  const [activeTab, setActiveTab] = useState('leveling');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [liveSyncEnabled, setLiveSyncEnabled] = useState(true);
  const closeJsonModal = useCallback(() => setShowJsonModal(false), []);
  const jsonDialogRef = useModalFocus(showJsonModal, closeJsonModal);

  const [liveCatalog, setLiveCatalog] = useState({
    character: '',
    items: null,
    actions: null,
    bonusesBySkill: {},
    masteryRanks: {},
    safety: null,
    unlocks: [],
    warnings: [],
    xpTable: [],
    plannerMaxLevel: null,
    saveSkills: {},
  });
  const [customRates, setCustomRates] = useState({});

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore quota errors
    }
  }, [state]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const showToast = useCallback((msg, type = 'success') => {
    setToast({ msg, type });
  }, []);

  const copyJsonToClipboard = useCallback(async () => {
    try {
      if (typeof navigator.clipboard?.writeText !== 'function') {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(jsonInput);
      showToast('Copied JSON to clipboard!');
    } catch {
      showToast('Could not copy automatically. Select the JSON and copy it manually.', 'error');
    }
  }, [jsonInput, showToast]);

  // Apply full live save snapshots without wiping targets or keep-list settings.
  const handleLiveProfile = useCallback((incoming) => {
    if (!incoming) return;

    if (incoming.items || incoming.actions || incoming.bonusesBySkill || incoming.unlocks) {
      setLiveCatalog((prev) => {
        const xpTable = resolveXpTable(incoming.xpTable, prev.xpTable);
        return {
          character: incoming.character || prev.character,
          items: incoming.items || prev.items,
          actions: incoming.actions || prev.actions,
          bonusesBySkill: incoming.bonusesBySkill || prev.bonusesBySkill,
          masteryRanks: incoming.masteryRanks || prev.masteryRanks,
          safety: incoming.safety || prev.safety,
          unlocks: Array.isArray(incoming.unlocks) ? incoming.unlocks : prev.unlocks,
          warnings: incoming.warnings || [],
          xpTable,
          plannerMaxLevel: incoming.plannerMaxLevel || prev.plannerMaxLevel,
          saveSkills: incoming.levels
            ? skillsFromLevels(incoming.levels, xpTable)
            : prev.saveSkills,
        };
      });
    }

    setState((prev) => {
      const xpTable = resolveXpTable(incoming.xpTable, prev.xpTable);
      let changed = false;
      const next = { ...prev };

      if (typeof incoming.gp === 'number' && !Number.isNaN(incoming.gp)) {
        next.gp = incoming.gp;
        changed = true;
      }

      if (incoming.levels && typeof incoming.levels === 'object') {
        const saveSkills = skillsFromLevels(incoming.levels, xpTable);
        const overrides = prev.skillOverrides || {};
        const nextSkills = { ...prev.skills };
        let skillsChanged = false;
        for (const [skillId, saveSkill] of Object.entries(saveSkills)) {
          if (overrides[skillId]) continue;
          const current = nextSkills[skillId];
          if (!current || current.level !== saveSkill.level || current.xp !== saveSkill.xp) {
            nextSkills[skillId] = saveSkill;
            skillsChanged = true;
          }
        }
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

  const { updateSkillLevel, resetSkillLevel, resetEphemeralSkill, resetEphemeralSkills } = useSkillOverrides(
    setState,
    liveCatalog.xpTable,
    liveCatalog.saveSkills
  );

  const liveSync = useMelvorLiveSync({
    onProfileUpdate: handleLiveProfile,
    enabled: liveSyncEnabled,
  });

  const ready = liveSync.saveStatus.state === 'ready';

  const activeItems = useMemo(() => liveCatalog.items || {}, [liveCatalog.items]);

  // Custom actions get their rates from the engine too, with the save's bonuses for their skill.
  const { fetchRates, lastSyncedAt } = liveSync;
  const customActions = state.customActions;
  useEffect(() => {
    if (!ready || !customActions?.length) return;
    let cancelled = false;
    fetchRates(customActions)
      .then((rates) => {
        if (!cancelled) setCustomRates(rates);
      })
      .catch(() => {
        if (!cancelled) setCustomRates({});
      });
    return () => {
      cancelled = true;
    };
  }, [ready, customActions, fetchRates, lastSyncedAt]);

  const allActions = useMemo(
    () => [
      ...(liveCatalog.actions || []),
      ...(customActions || []).map((action) => ({ ...action, rates: customRates[action.id] || null })),
    ],
    [liveCatalog.actions, customActions, customRates]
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

  const handleExportJson = () => {
    const str = JSON.stringify(state, null, 2);
    setJsonInput(str);
    setShowJsonModal(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonInput);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        showToast('Invalid JSON: expected an object.', 'error');
        return;
      }
      const result = normalizeState(parsed, { base: EMPTY_STATE, strict: true });
      if (!result.recognized) {
        showToast('Nothing to import: no Idle Atlas settings (keepList, customActions, gp, …) in this JSON.', 'error');
        return;
      }
      if (!result.ok) {
        showToast(result.error || 'Invalid Idle Atlas settings.', 'error');
        return;
      }
      setState((prev) => ({ ...prev, ...result.values }));
      setShowJsonModal(false);
      showToast('Profile & data imported successfully!');
    } catch {
      showToast('Failed to parse JSON. Check syntax.', 'error');
    }
  };

  // Every tab renders numbers from the save (levels, bank, actions, unlocks), so all of them wait for `ready`.
  const navItems = [
    { id: 'leveling', label: 'Skill Leveling', icon: TrendingUp },
    { id: 'gold', label: 'Gold Optimizer', icon: Coins },
    { id: 'afk', label: 'Offline / AFK', icon: Clock },
    { id: 'roi', label: 'ROI & Combat', icon: Shield },
    { id: 'profile', label: 'Profile & Bank', icon: Database },
  ];

  const syncState = liveSync.saveStatus.state;
  const syncTooltip = !ready
    ? 'No save loaded'
    : liveSync.decoderMode
    ? `Live sync active (${liveSync.decoderMode})`
    : 'Toggle live save sync';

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
              aria-expanded={mobileMenuOpen}
              aria-controls="primary-navigation"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
              <Sparkles size={19} className="text-slate-950" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-white flex items-center gap-2">
                <span className="font-serif">Idle Atlas</span>
                {ready && liveCatalog.character ? (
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
                {ready && liveCatalog.actions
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
                aria-pressed={!liveSyncEnabled}
                className="flex items-center gap-1.5 text-slate-200 hover:text-white transition"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    !liveSyncEnabled
                      ? 'bg-slate-500'
                      : ready
                      ? 'bg-emerald-400 animate-pulse'
                      : syncState === 'checking'
                      ? 'bg-amber-400'
                      : 'bg-rose-400'
                  }`}
                />
                <span className="font-medium">
                  {!liveSyncEnabled
                    ? 'Sync Paused'
                    : ready
                    ? 'Live Sync'
                    : syncState === 'checking'
                    ? 'Connecting'
                    : 'No Save Loaded'}
                </span>
              </button>

              {liveSyncEnabled && liveSync.saves.length > 0 && (
                <select
                  value={liveSync.selectedSaveId}
                  onChange={(e) => liveSync.setSelectedSaveId(e.target.value)}
                  aria-label="Select save file"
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
                  aria-label="Force refresh save file now"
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

            {ready && (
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
            )}

            <button
              onClick={handleExportJson}
              aria-label="Save / Load JSON"
              aria-haspopup="dialog"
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
          id="primary-navigation"
          className={`${
            mobileMenuOpen ? 'block' : 'hidden'
          } lg:block w-full lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-[#0e141f] p-3`}
        >
          <nav className="flex flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const locked = !ready;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-disabled={locked || undefined}
                  aria-describedby={locked ? 'nav-needs-save' : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    if (locked) return;
                    if (item.id !== activeTab) resetEphemeralSkills();
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition text-left ${
                    locked
                      ? 'text-slate-400 border border-transparent cursor-not-allowed'
                      : active
                      ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30 shadow-sm'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <Icon size={17} className={locked ? 'text-slate-400' : active ? 'text-amber-400' : 'text-slate-400'} />
                  <span className="flex-1">{item.label}</span>
                  {locked && <Lock size={13} className="text-slate-400" aria-hidden="true" />}
                </button>
              );
            })}
          </nav>
          {!ready && (
            <p id="nav-needs-save" className="mt-2 px-1 text-[11px] leading-relaxed text-slate-400 flex gap-1.5">
              <Lock size={12} className="shrink-0 mt-0.5" aria-hidden="true" />
              Needs a save: these tabs open once a save loads.
            </p>
          )}

          {ready && liveCatalog.actions && (
            <div className="mt-6 p-3.5 rounded-xl bg-[#131a26] border border-slate-800/90 text-xs space-y-2">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                Dynamic Live Engine
              </div>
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
              <p className="text-[10px] text-slate-400 pt-1 leading-relaxed">
                Reading Astrology nodes, Shop gear, Toolbelts & Mastery from the selected save.
              </p>
            </div>
          )}
          {ready && <DataQuality warnings={liveCatalog.warnings} />}
        </aside>

        {/* Active Workspace */}
        <main className="flex-1 p-4 sm:p-6 overflow-x-hidden">
          {!ready ? (
            <NoSaveScreen saveStatus={liveSync.saveStatus} onRetry={liveSync.retry} syncPaused={!liveSyncEnabled} />
          ) : (
            <>
              {activeTab === 'leveling' && (
                <SkillLevelingWorkspace
                  state={state}
                  liveCatalog={liveCatalog}
                  liveSync={liveSync}
                  liveSyncEnabled={liveSyncEnabled}
                  onUpdateSkillLevel={updateSkillLevel}
                  onResetSkillLevel={resetSkillLevel}
                  onResetEphemeralSkill={resetEphemeralSkill}
                />
              )}
              {activeTab === 'gold' && (
                <GoldOptimizerWorkspace
                  state={state}
                  allActions={allActions}
                  items={activeItems}
                  fetchGoldPlan={liveSync.fetchGoldPlan}
                  saveSkills={liveCatalog.saveSkills}
                />
              )}
              {activeTab === 'afk' && (
                <AfkPlannerWorkspace liveSync={liveSync} liveSyncEnabled={liveSyncEnabled} />
              )}
              {activeTab === 'roi' && (
                <RoiCombatWorkspace state={state} liveCatalog={liveCatalog} fetchSafety={liveSync.fetchSafety} />
              )}
              {activeTab === 'profile' && (
                <ProfileBankWorkspace
                  state={state}
                  setState={setState}
                  items={activeItems}
                  xpTable={liveCatalog.xpTable}
                  saveSkills={liveCatalog.saveSkills}
                  onUpdateSkillLevel={updateSkillLevel}
                  onResetSkillLevel={resetSkillLevel}
                  showToast={showToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
          aria-atomic="true"
          className={`fixed bottom-5 right-5 z-[60] px-4 py-2.5 rounded-xl shadow-xl border text-sm font-medium flex items-center gap-2 ${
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
          <div
            ref={jsonDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="json-modal-title"
            aria-describedby="json-modal-description"
            className="bg-[#131a26] border border-slate-700 rounded-2xl max-w-2xl w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 id="json-modal-title" className="text-base font-bold text-white flex items-center gap-2">
                <Database size={18} className="text-amber-400" aria-hidden="true" />
                Save / Load Optimizer State (JSON)
              </h3>
              <button
                type="button"
                onClick={closeJsonModal}
                aria-label="Close Save / Load JSON dialog"
                className="text-slate-400 hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <p id="json-modal-description" className="text-xs text-slate-400">
              Copy this JSON to back up your profile, bank, and custom recipes, or paste a saved JSON below to restore it.
            </p>
            <label htmlFor="json-state-input" className="sr-only">Optimizer state JSON</label>
            <textarea
              id="json-state-input"
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              rows={12}
              className="w-full bg-[#0b0f17] border border-slate-700 rounded-xl p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={copyJsonToClipboard}
                className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <Copy size={14} aria-hidden="true" /> Copy
              </button>
              <button
                type="button"
                onClick={handleImportJson}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 flex items-center gap-1.5"
              >
                <Upload size={14} aria-hidden="true" /> Import & Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
