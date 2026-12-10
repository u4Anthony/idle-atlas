// ============================================================================
// SHARED UI HELPERS
// ============================================================================

function KpiCard({ label, value, sub, accent = 'text-white', compact = false }) {
  return (
    <div className={`surface-panel ${compact ? 'p-2.5' : 'p-3.5'}`}>
      <div className="text-[11px] text-slate-400 uppercase tracking-wider">{label}</div>
      <div className={`${compact ? 'text-base' : 'text-xl'} font-mono tabular-nums font-bold mt-0.5 ${accent}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-400 mt-0.5">{sub}</div>}
    </div>
  );
}

export default KpiCard;
