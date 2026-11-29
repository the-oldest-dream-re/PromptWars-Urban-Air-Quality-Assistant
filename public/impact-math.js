/**
 * Shared EPA AQI, category tier, and household impact projection math
 * used identically by both the Node.js engine and the browser UI.
 */

export function pm25ToAqi(pm25) {
  const c = Math.max(0, Number(pm25) || 0);
  const breakpoints = [
    [0, 12.0, 0, 50],
    [12.1, 35.4, 51, 100],
    [35.5, 55.4, 101, 150],
    [55.5, 150.4, 151, 200],
    [150.5, 250.4, 201, 300],
    [250.5, 350.4, 301, 400],
    [350.5, 500.4, 401, 500]
  ];
  for (const [cLow, cHigh, iLow, iHigh] of breakpoints) {
    if (c <= cHigh) {
      return Math.round(((iHigh - iLow) / (cHigh - cLow)) * (c - cLow) + iLow);
    }
  }
  return 500;
}

export function getAqiCategory(aqi) {
  const v = Number(aqi) || 0;
  if (v <= 50) return { label: 'Good', color: '#16a34a', bg: '#dcfce7', tier: 'low', advice: 'Standard ventilation and outdoor routines are safe.' };
  if (v <= 100) return { label: 'Moderate', color: '#ca8a04', bg: '#fef9c3', tier: 'moderate', advice: 'Sensitive individuals should shift vigorous outdoor exercise to midday.' };
  if (v <= 150) return { label: 'Unhealthy for Sensitive Groups', color: '#ea580c', bg: '#ffedd5', tier: 'elevated', advice: 'Children, seniors, and asthma patients should limit prolonged outdoor exertion and use indoor filtration.' };
  if (v <= 200) return { label: 'Unhealthy', color: '#dc2626', bg: '#fee2e2', tier: 'high', advice: 'Keep windows sealed during inversion peaks, run HEPA/CR filtration, and wear N95/FFP2 outdoors.' };
  if (v <= 300) return { label: 'Very Unhealthy', color: '#9333ea', bg: '#f3e8ff', tier: 'very_high', advice: 'Avoid outdoor exercise; shift errands to midday mixing hours and eliminate all indoor combustion.' };
  return { label: 'Hazardous', color: '#881337', bg: '#ffe4e6', tier: 'severe', advice: 'Emergency winter smog protocol: seal drafts, run continuous indoor filtration, and stay indoors with N95 protection if travel is essential.' };
}

export function summarizeSelectedImpact(baseline, actions, selectedIds) {
  const activeSet = new Set(selectedIds);
  const selected = actions.filter((a) => activeSet.has(a.id));

  let doseReductionUg = 0;
  let indoorPm25Drop = 0;
  let pm25AvoidedGWeek = 0;
  let noxAvoidedGWeek = 0;
  let co2SavedKgMonth = 0;

  for (const act of selected) {
    doseReductionUg += act.impacts.doseReductionUg;
    indoorPm25Drop += act.impacts.indoorPm25Drop;
    pm25AvoidedGWeek += act.impacts.pm25AvoidedGWeek;
    noxAvoidedGWeek += act.impacts.noxAvoidedGWeek;
    co2SavedKgMonth += act.impacts.co2SavedKgMonth;
  }

  const projectedIndoorPm25 = Math.max(
    4,
    Math.round(baseline.indoorPm25 - Math.min(baseline.indoorPm25 * 0.85, indoorPm25Drop))
  );
  const cappedDoseReduction = Math.min(Math.round(baseline.dailyInhaledUg * 0.78), Math.round(doseReductionUg));
  const projectedDailyDoseUg = Math.max(45, baseline.dailyInhaledUg - cappedDoseReduction);
  const doseReductionPct = baseline.dailyInhaledUg > 0
    ? Math.round((cappedDoseReduction / baseline.dailyInhaledUg) * 100)
    : 0;

  return {
    selectedCount: selected.length,
    projectedIndoorPm25,
    projectedDailyDoseUg,
    doseReductionUg: cappedDoseReduction,
    doseReductionPct,
    pm25AvoidedGWeek: Number(pm25AvoidedGWeek.toFixed(1)),
    noxAvoidedGWeek: Number(noxAvoidedGWeek.toFixed(1)),
    co2SavedKgMonth: Math.round(co2SavedKgMonth),
    community50HouseholdsPm25KgMonth: Number(((pm25AvoidedGWeek * 4.3 * 50) / 1000).toFixed(2)),
    community50HouseholdsCo2TonYear: Number(((co2SavedKgMonth * 12 * 50) / 1000).toFixed(1))
  };
}
