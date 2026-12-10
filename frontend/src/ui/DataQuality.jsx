import { AlertTriangle } from 'lucide-react';

// Warnings come from the save decoder and the adapter's fallbacks. They mean some values may be
// partial or estimated, so they stay visible instead of disappearing into the profile payload.
export default function DataQuality({ warnings }) {
  const items = Array.isArray(warnings)
    ? warnings.filter((warning) => warning !== null && warning !== undefined && String(warning).trim())
    : [];
  if (items.length === 0) return null;

  return (
    <section
      aria-label="Data quality"
      aria-live="polite"
      className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 text-xs"
    >
      <div className="flex items-center gap-2 font-semibold text-amber-200">
        <AlertTriangle size={14} aria-hidden="true" />
        <span>Data quality</span>
        <span className="ml-auto rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
          {items.length} {items.length === 1 ? 'warning' : 'warnings'}
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-amber-100/70">
        Some save data is partial or estimated:
      </p>
      <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1">
        {items.map((warning, index) => (
          <li key={`${index}-${String(warning)}`} className="flex gap-1.5 text-[11px] leading-relaxed text-amber-100">
            <span aria-hidden="true" className="text-amber-400">•</span>
            <span className="break-words">{String(warning)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
