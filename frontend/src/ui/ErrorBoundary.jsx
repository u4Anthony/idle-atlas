import { Component } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

// A render error in one workspace should not blank the whole app. Reload starts fresh; Try again re-renders
// the same tree, which is useful for a transient error after the underlying data has been corrected.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Idle Atlas render error:', error, info);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="min-h-screen bg-[#0b0f17] text-slate-200 flex items-center justify-center p-6">
        <div role="alert" className="w-full max-w-lg rounded-2xl border border-rose-500/30 bg-[#131a26] p-6 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/15 text-rose-300">
              <AlertTriangle size={20} aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-white">Something went wrong</h1>
              <p className="text-xs text-slate-400">Idle Atlas could not render this screen.</p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            Your saved browser data has not been deleted. Reload the page to start fresh, or try rendering the
            screen again if the problem was temporary.
          </p>

          {error?.message && (
            <pre className="mt-4 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-800 bg-[#0b0f17] p-3 text-[11px] text-rose-200">
              {error.message}
            </pre>
          )}

          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              <RefreshCw size={14} aria-hidden="true" /> Reload page
            </button>
            <button
              type="button"
              onClick={() => this.setState({ error: null })}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }
}
