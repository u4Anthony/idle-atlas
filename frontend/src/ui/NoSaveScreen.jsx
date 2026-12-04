import { useEffect, useState } from 'react';
import { AlertTriangle, FolderSearch, HelpCircle, Loader2, RefreshCw, Table2, WifiOff } from 'lucide-react';

// The one place that maps a non-ready save status to what the page shows. `saveStatus` comes from
// useMelvorLiveSync. `checking` is a spinner; any state not listed here gets UNKNOWN, with Retry.
const COPY = {
  no_saves_found: {
    icon: FolderSearch,
    heading: 'No Melvor Idle 2 save found',
    body: 'Idle Atlas reads your progress from the game’s save files and found none in this folder.',
    pathLabel: 'Folder searched',
    path: (s) => s.saveRoot,
    fix: (
      <>
        Play the game once so it writes a save, then Retry. Or point <code>MELVOR_SAVES_ROOT</code> at the folder
        that holds your <code>&lt;steamId&gt;/saves/save_*.sav</code> files and restart the backend.
      </>
    ),
  },
  engine_data_missing: {
    icon: Table2,
    heading: 'Game tables not built yet',
    body: 'A save was found, but the engine needs tables built from your installed copy of the game to turn it into numbers.',
    pathLabel: 'Tables expected in',
    path: (s) => s.tablesDir,
    fix: (s) => (
      <>
        Run these once, with the engine installed:
        <pre className="mt-1.5 rounded border border-slate-700 bg-[#0b0f17] px-3 py-2 font-mono text-[11px] text-slate-200 whitespace-pre-wrap break-all">
          {(s.build || []).join('\n')}
        </pre>
        <span className="block mt-1.5">
          To keep the tables elsewhere, set <code>MELVOR2SIM_DATA</code> (now <code>{s.dataDir}</code>) and restart the
          backend. Steps: <code>{s.docs}</code>.
        </span>
      </>
    ),
  },
  decode_failed: {
    icon: AlertTriangle,
    heading: 'Could not read this save',
    body: 'This save was found, but decoding it failed. The game may still be writing it, or the save format may have changed.',
    pathLabel: 'Save',
    path: (s) => s.save?.fullPath,
    error: (s) => s.error,
    fix: (
      <>
        Retry after the game finishes saving. If it keeps failing, update Idle Atlas, or pick another save in the
        header.
      </>
    ),
  },
  load_failed: {
    icon: AlertTriangle,
    heading: 'Could not load the save',
    body: 'The backend answered, but loading the save failed.',
    pathLabel: 'Save',
    path: (s) => s.save?.fullPath,
    error: (s) => s.error,
    fix: 'Retry. If it keeps failing, pick another save in the header, or update Idle Atlas.',
  },
  unreachable: {
    icon: WifiOff,
    heading: 'Idle Atlas backend not reachable',
    body: 'The page could not reach the save API.',
    error: (s) => s.error,
    fix: (
      <>
        Start the app with <code>npm --prefix frontend run dev</code>, or the backend with{' '}
        <code>python -m backend</code>.
      </>
    ),
  },
};

const UNKNOWN = {
  icon: HelpCircle,
  heading: 'Unexpected save status',
  body: 'The backend answered with a save status this page does not know.',
  error: (s) => s.error || `state: ${JSON.stringify(s.state)}`,
  fix: 'Retry. If it keeps happening, the page and the backend may be from different versions: restart both.',
};

// After this long without an answer, the spinner offers Retry.
const SLOW_CHECK_MS = 8000;

function RetryButton({ onRetry }) {
  return (
    <button
      type="button"
      onClick={onRetry}
      className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950"
    >
      <RefreshCw size={14} aria-hidden="true" /> Retry
    </button>
  );
}

function Checking({ onRetry, syncPaused }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW_CHECK_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="p-6 space-y-3 text-sm">
      <div role="status" className="flex items-center gap-2 text-slate-400">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Looking for your save…
      </div>
      {(slow || syncPaused) && (
        <div className="flex flex-wrap items-center gap-3">
          <RetryButton onRetry={onRetry} />
          <span className="text-xs text-slate-400">
            {syncPaused ? 'Sync is paused, so no check is running.' : 'This is taking longer than usual.'}
          </span>
        </div>
      )}
    </div>
  );
}

function NoSaveScreen({ saveStatus, onRetry, syncPaused = false }) {
  if (saveStatus.state === 'checking') return <Checking onRetry={onRetry} syncPaused={syncPaused} />;

  const copy = COPY[saveStatus.state] || UNKNOWN;
  const Icon = copy.icon;
  const path = copy.path?.(saveStatus);
  const error = copy.error?.(saveStatus);
  const fix = typeof copy.fix === 'function' ? copy.fix(saveStatus) : copy.fix;

  return (
    <section
      aria-labelledby="no-save-heading"
      className="max-w-2xl bg-[#131a26] border border-slate-700 rounded-md p-5 sm:p-6 space-y-4 text-sm"
    >
      <div className="flex items-start gap-3">
        <Icon size={22} className="text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <h2 id="no-save-heading" className="text-xl font-bold text-white">
            {copy.heading}
          </h2>
          <p className="text-slate-400">{copy.body}</p>
        </div>
      </div>

      {path && (
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-1">{copy.pathLabel}</div>
          <code className="block rounded border border-slate-700 bg-[#0b0f17] px-3 py-2 font-mono text-xs text-slate-200 break-all">
            {path}
          </code>
        </div>
      )}

      {error && (
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-1">Error</div>
          <code className="block rounded border border-rose-500/40 bg-rose-950/40 px-3 py-2 font-mono text-xs text-rose-200 break-all">
            {error}
          </code>
        </div>
      )}

      <div>
        <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-1">How to fix it</div>
        <div className="text-slate-300 leading-relaxed [&_code]:font-mono [&_code]:text-xs [&_code]:text-amber-300">
          {fix}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <RetryButton onRetry={onRetry} />
        <span className="text-xs text-slate-400">
          Your keep list, custom actions and JSON backup are kept and come back once a save loads.
        </span>
      </div>
    </section>
  );
}

export default NoSaveScreen;
