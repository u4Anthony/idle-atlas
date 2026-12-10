// Pure ROI math and chart geometry, kept out of the React component so the calculations can be checked directly.
const nonNegative = (value) => Math.max(0, Number(value) || 0);

function roiMetrics({ gpCost, prepHrs, baseGpHr, targetGpHr }) {
  const cost = nonNegative(gpCost);
  const prep = nonNegative(prepHrs);
  const baseline = nonNegative(baseGpHr);
  const target = nonNegative(targetGpHr);
  const gainGpHr = target - baseline;
  const totalCapitalCost = cost + prep * baseline;
  return {
    totalCapitalCost,
    gainGpHr,
    breakEvenHours: gainGpHr > 0 ? totalCapitalCost / gainGpHr : Infinity,
    net24h: gainGpHr * 24 - totalCapitalCost,
    net7d: gainGpHr * 168 - totalCapitalCost,
  };
}

function roiChart(metrics, width = 320, height = 140) {
  const plot = { left: 42, right: width - 10, top: 10, bottom: height - 34 };
  const { totalCapitalCost, gainGpHr, breakEvenHours } = metrics;
  const chartMaxH = Number.isFinite(breakEvenHours)
    ? Math.max(24, Math.ceil(breakEvenHours * 1.25))
    : 24;
  const endValue = gainGpHr * chartMaxH - totalCapitalCost;
  const minValue = Math.min(0, -totalCapitalCost, endValue);
  const maxValue = Math.max(0, -totalCapitalCost, endValue);
  const padding = Math.max(1, (maxValue - minValue) * 0.1);
  const yMin = minValue - padding;
  const yMax = maxValue + padding;
  const xFor = (hour) => plot.left + (hour / chartMaxH) * (plot.right - plot.left);
  const yFor = (value) => plot.bottom
    - ((value - yMin) / (yMax - yMin)) * (plot.bottom - plot.top);
  const zeroY = yFor(0);
  const linePath = `M ${xFor(0)} ${yFor(-totalCapitalCost)} L ${xFor(chartMaxH)} ${yFor(endValue)}`;
  const areaPath = `${linePath} L ${xFor(chartMaxH)} ${zeroY} L ${xFor(0)} ${zeroY} Z`;
  return {
    chartMaxH,
    plot,
    xFor,
    yFor,
    zeroY,
    yMin,
    yMax,
    linePath,
    areaPath,
    endValue,
    netAtHour: (hour) => gainGpHr * hour - totalCapitalCost,
  };
}

export { roiChart, roiMetrics };
