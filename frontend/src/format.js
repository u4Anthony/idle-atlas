// Formatting helpers
const fmtNum = (n, decimals = 1) => {
  if (n === null || n === undefined || Number.isNaN(n)) return '0';
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(decimals)}B`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(decimals)}M`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(decimals)}k`;
  return `${sign}${Math.round(abs).toLocaleString()}`;
};

// A difference with its sign: +1.2k, -14, 0.
const fmtSigned = (n, decimals = 1) => `${n > 0 ? '+' : ''}${fmtNum(n, decimals)}`;

const fmtExact = (n) => Math.round(Number(n) || 0).toLocaleString();

const fmtTime = (hours) => {
  if (hours === Infinity) return 'Never';
  if (!Number.isFinite(hours) || hours <= 0) return '0m';
  const totalSec = Math.round(hours * 3600);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};

export { fmtNum, fmtSigned, fmtExact, fmtTime };
