import { CITY_PRESETS, WINTER_DIURNAL_FACTORS } from './presets.mjs';

/**
 * Convert PM2.5 (µg/m³) to approximate US EPA AQI when only PM2.5 is supplied.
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

/**
 * Normalize a household profile with safe defaults.
 */
export function normalizeProfile(raw = {}) {
  const num = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  return {
    cityId: raw.cityId || 'delhi',
    cityName: raw.cityName || CITY_PRESETS[raw.cityId || 'delhi']?.name || 'Custom City',
    householdSize: num(raw.householdSize, 1, 12, 4),
    hasChildren: Boolean(raw.hasChildren ?? true),
    hasSeniorsOrAsthma: Boolean(raw.hasSeniorsOrAsthma ?? true),
    dwellingType: raw.dwellingType || 'apartment', // apartment | house | multi_gen
    windowSeal: raw.windowSeal || 'average', // leaky | average | tight
    commuteMode: raw.commuteMode || 'petrol_car', // petrol_car | diesel_car | motorbike | transit | ev | walk_cycle
    commuteKmPerDay: num(raw.commuteKmPerDay, 0, 150, 18),
    heatingSource: raw.heatingSource || 'gas_boiler', // gas_boiler | wood_coal | electric_space | heat_pump | district
    cookingFuel: raw.cookingFuel || 'gas_unvented', // gas_unvented | gas_hood | induction | biomass
    filtration: raw.filtration || 'none', // none | hepa | corsi_rosenthal | merv13
    indoorCombustion: Boolean(raw.indoorCombustion ?? true), // incense, candles, mosquito coils, smoking
    budgetTier: raw.budgetTier || 'low_cost' // zero_cost | low_cost | upgrade_ready
  };
}

/**
 * Compute 24-hour winter inversion curve & best ventilation/errand window.
 */
export function buildDiurnalSchedule(airQuality) {
  const basePm25 = Math.max(5, Number(airQuality?.pm25) || 85);
  const hourly = WINTER_DIURNAL_FACTORS.map((factor, hour) => {
    const pm25 = Math.round(basePm25 * factor);
    return {
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      pm25,
      aqi: pm25ToAqi(pm25),
      inversionTrapped: factor >= 1.15
    };
  });

  // Find best 3-hour consecutive window between 10:00 and 17:00
  let bestStart = 13;
  let lowestSum = Infinity;
  for (let h = 10; h <= 14; h++) {
    const sum = hourly[h].pm25 + hourly[h + 1].pm25 + hourly[h + 2].pm25;
    if (sum < lowestSum) {
      lowestSum = sum;
      bestStart = h;
    }
  }
  const bestAvg = Math.round(lowestSum / 3);
  const peakMorning = Math.max(...hourly.slice(6, 11).map((x) => x.pm25));
  const peakEvening = Math.max(...hourly.slice(18, 24).map((x) => x.pm25));

  return {
    hourly,
    bestWindow: {
      startHour: bestStart,
      endHour: bestStart + 3,
      label: `${String(bestStart).padStart(2, '0')}:00–${String(bestStart + 3).padStart(2, '0')}:00`,
      avgPm25: bestAvg
    },
    peakMorningPm25: peakMorning,
    peakEveningPm25: peakEvening
  };
}

/**
 * Compute baseline indoor PM2.5, personal daily inhaled dose (µg/day),
 * and weekly household emissions (PM2.5 g/wk, NOx g/wk, CO2e kg/mo).
 */
export function computeBaselineMetrics(profile, airQuality) {
  const outdoorPm25 = Math.max(5, Number(airQuality?.pm25) || 85);

  const sealFactor = { leaky: 0.62, average: 0.45, tight: 0.30 }[profile.windowSeal] ?? 0.45;
  const filterRetention = { none: 1.0, merv13: 0.48, corsi_rosenthal: 0.32, hepa: 0.25 }[profile.filtration] ?? 1.0;

  let indoorFromOutdoor = outdoorPm25 * sealFactor * filterRetention;

  const cookingSpike = {
    gas_unvented: 26,
    gas_hood: 9,
    induction: 3,
    biomass: 85
  }[profile.cookingFuel] ?? 15;

  const heatingIndoorSpike = {
    wood_coal: 32,
    gas_boiler: 4,
    electric_space: 0,
    heat_pump: 0,
    district: 0
  }[profile.heatingSource] ?? 4;

  const combustionSpike = profile.indoorCombustion ? 22 : 0;

  // Filtration also clears indoor sources proportionally
  const indoorGenerated = (cookingSpike + heatingIndoorSpike + combustionSpike) * (0.4 + 0.6 * filterRetention);
  const indoorPm25 = Math.round(indoorFromOutdoor + indoorGenerated);

  // Typical winter day: 20h indoors (0.45 m³/hr = 9.0 m³), 2h commute/errands (0.8 m³/hr = 1.6 m³),
  // 2h higher-activity or school/errands (1.1 m³/hr = 2.2 m³; peak morning/evening factor ~1.25)
  const indoorVolume = 9.0;
  const outdoorCommuteVolume = 1.6;
  const outdoorActiveVolume = 2.2;
  const outdoorEffectivePm25 = outdoorPm25 * 1.18;

  const dailyInhaledUg = Math.round(
    indoorPm25 * indoorVolume +
    outdoorEffectivePm25 * (outdoorCommuteVolume + outdoorActiveVolume)
  );

  // Household emission baseline per week (transport + heating + cooking)
  const kmWeek = profile.commuteKmPerDay * 6; // 6 active days/week
  const vehicleFactors = {
    petrol_car: { pm25PerKm: 0.022, noxPerKm: 0.32, co2KgPerKm: 0.205 },
    diesel_car: { pm25PerKm: 0.058, noxPerKm: 0.68, co2KgPerKm: 0.195 },
    motorbike: { pm25PerKm: 0.035, noxPerKm: 0.28, co2KgPerKm: 0.105 },
    transit: { pm25PerKm: 0.004, noxPerKm: 0.06, co2KgPerKm: 0.045 },
    ev: { pm25PerKm: 0.009, noxPerKm: 0.01, co2KgPerKm: 0.055 }, // brake/tire PM2.5 + grid CO2
    walk_cycle: { pm25PerKm: 0, noxPerKm: 0, co2KgPerKm: 0 }
  }[profile.commuteMode] ?? { pm25PerKm: 0.022, noxPerKm: 0.32, co2KgPerKm: 0.205 };

  const heatingWeekly = {
    wood_coal: { pm25: 195, nox: 45, co2Month: 280 },
    gas_boiler: { pm25: 3.5, nox: 38, co2Month: 210 },
    electric_space: { pm25: 1.5, nox: 12, co2Month: 175 },
    heat_pump: { pm25: 0.5, nox: 4, co2Month: 65 },
    district: { pm25: 1.2, nox: 10, co2Month: 120 }
  }[profile.heatingSource] ?? { pm25: 3.5, nox: 38, co2Month: 210 };

  const cookingWeekly = {
    biomass: { pm25: 140, nox: 28, co2Month: 140 },
    gas_unvented: { pm25: 4.5, nox: 24, co2Month: 45 },
    gas_hood: { pm25: 2.5, nox: 18, co2Month: 45 },
    induction: { pm25: 0.4, nox: 2, co2Month: 18 }
  }[profile.cookingFuel] ?? { pm25: 4.5, nox: 24, co2Month: 45 };

  const weeklyPm25Grams = Number(
    (kmWeek * vehicleFactors.pm25PerKm + heatingWeekly.pm25 + cookingWeekly.pm25).toFixed(1)
  );
  const weeklyNoxGrams = Number(
    (kmWeek * vehicleFactors.noxPerKm + heatingWeekly.nox + cookingWeekly.nox).toFixed(1)
  );
  const monthlyCo2Kg = Math.round(
    kmWeek * 4.3 * vehicleFactors.co2KgPerKm + heatingWeekly.co2Month + cookingWeekly.co2Month
  );

  return {
    outdoorPm25: Math.round(outdoorPm25),
    indoorPm25,
    dailyInhaledUg,
    weeklyPm25Grams,
    weeklyNoxGrams,
    monthlyCo2Kg,
    whoGuidelineRatio: Number((indoorPm25 / 15).toFixed(1)) // WHO 24h PM2.5 guideline is 15 µg/m³
  };
}

/**
 * Build the tailored catalog of actions with direct causal explanations and quantified deltas.
 */
export function generateActionCatalog(profile, airQuality) {
  const diurnal = buildDiurnalSchedule(airQuality);
  const baseline = computeBaselineMetrics(profile, airQuality);
  const outdoorPm25 = baseline.outdoorPm25;
  const isDriving = ['petrol_car', 'diesel_car', 'motorbike'].includes(profile.commuteMode);
  const city = CITY_PRESETS[profile.cityId];
  const cityLabel = profile.cityName || city?.name || 'your city';
  const vulnerableNote = profile.hasChildren || profile.hasSeniorsOrAsthma
    ? 'Especially protective for children and respiratory-sensitive family members.'
    : 'Builds long-term cardiovascular and respiratory resilience.';

  const actions = [];

  // 1. LOW-EMISSION DAILY ROUTINES
  actions.push({
    id: 'shift_errands_window',
    category: 'routine',
    title: `Shift errands & school walks to ${diurnal.bestWindow.label}`,
    badge: 'Zero Cost · High Dose Cut',
    costTier: 'zero_cost',
    recommended: true,
    effort: 'Easy',
    summary: `Move outdoor walks, grocery runs, and deliveries out of the 07:00–10:00 and 19:00–22:00 inversion traps into ${diurnal.bestWindow.label}.`,
    cause: `Winter morning and evening air in ${cityLabel} hits ~${Math.max(diurnal.peakMorningPm25, diurnal.peakEveningPm25)} µg/m³ under a shallow cold-air lid, whereas midday solar mixing drops street PM2.5 to ~${diurnal.bestWindow.avgPm25} µg/m³.`,
    mechanism: 'Afternoon sunlight warms the ground and breaks up the stagnant surface layer, diluting trapped tailpipe and chimney plumes vertically.',
    directImpact: `Cuts outdoor inhaled PM2.5 dose during daily errands by ~42% without spending a dime. ${vulnerableNote}`,
    impacts: {
      doseReductionUg: Math.round(outdoorPm25 * 0.55 * 2.2),
      indoorPm25Drop: 0,
      pm25AvoidedGWeek: 0.4,
      noxAvoidedGWeek: 4.5,
      co2SavedKgMonth: 2
    }
  });

  if (isDriving && profile.commuteKmPerDay > 0) {
    const savedKm = Math.round(profile.commuteKmPerDay * 0.6 * 6);
    const isDiesel = profile.commuteMode === 'diesel_car';
    const pmFactor = isDiesel ? 0.058 : profile.commuteMode === 'motorbike' ? 0.035 : 0.022;
    const noxFactor = isDiesel ? 0.68 : 0.32;
    const co2Factor = profile.commuteMode === 'motorbike' ? 0.08 : 0.16;

    actions.push({
      id: 'transit_carpool_swap',
      category: 'routine',
      title: 'Swap 3+ solo commutes/week to metro, e-bus, or 3-person carpool',
      badge: 'Top Community Emission Cut',
      costTier: 'low_cost',
      recommended: true,
      effort: 'Moderate',
      summary: `Replace ~${savedKm} km/week of cold-engine solo driving in ${cityLabel} with shared transit, carpool, or e-mobility.`,
      cause: 'Cold winter engines run rich fuel mixtures for the first 4–6 km before catalytic converters warm up, emitting 3–5× normal PM2.5 and NOx.',
      mechanism: 'Eliminating cold-start trips removes both primary soot and NOx gas that chemically converts into ammonium nitrate smog droplets in cold humid air.',
      directImpact: `Prevents ${(savedKm * pmFactor).toFixed(1)} g of PM2.5 and ${(savedKm * noxFactor).toFixed(0)} g of smog-forming NOx from entering your neighborhood every week.`,
      impacts: {
        doseReductionUg: Math.round(outdoorPm25 * 0.18),
        indoorPm25Drop: 0,
        pm25AvoidedGWeek: Number((savedKm * pmFactor).toFixed(1)),
        noxAvoidedGWeek: Number((savedKm * noxFactor).toFixed(1)),
        co2SavedKgMonth: Math.round(savedKm * 4.3 * co2Factor)
      }
    });

    actions.push({
      id: 'trip_chain_no_idle',
      category: 'routine',
      title: 'Batch errands into one warm-engine loop + strict 30-second anti-idling',
      badge: 'Zero Cost · Fuel Saver',
      costTier: 'zero_cost',
      recommended: true,
      effort: 'Easy',
      summary: 'Combine school drop-off, groceries, and pickups into one warm trip and shut off engines while waiting.',
      cause: 'Idling outside schools and shops concentrates exhaust at child-stroller height (0.8–1.2 m) where cold air pools.',
      mechanism: 'Modern fuel-injected engines restart using less fuel than 10 seconds of idling, while keeping a single warm catalytic cycle cuts cold-start soot.',
      directImpact: 'Reduces local street-level NOx & ultrafine spikes by ~25% at school gates and saves 8–12% winter fuel.',
      impacts: {
        doseReductionUg: Math.round(outdoorPm25 * 0.12),
        indoorPm25Drop: 0,
        pm25AvoidedGWeek: Number((profile.commuteKmPerDay * 0.04).toFixed(1)),
        noxAvoidedGWeek: Number((profile.commuteKmPerDay * 0.65).toFixed(1)),
        co2SavedKgMonth: Math.round(profile.commuteKmPerDay * 0.9)
      }
    });
  } else {
    actions.push({
      id: 'low_exposure_route',
      category: 'routine',
      title: 'Use green-corridor side streets & fitted N95/FFP2 on Red-AQI days',
      badge: 'Personal Shield',
      costTier: 'low_cost',
      recommended: outdoorPm25 > 35,
      effort: 'Easy',
      summary: 'Shift walking/cycling routes 1–2 blocks off arterial truck roads and wear a snug N95/KF94 when PM2.5 exceeds 55 µg/m³.',
      cause: 'Roadside PM2.5 and ultrafine soot drop by 35–55% just 100 meters away from heavy traffic lanes during stagnant mornings.',
      mechanism: 'Electrostatic melt-blown N95/FFP2 media captures >94% of 0.3–2.5 µm winter smog particles when sealed around the nose bridge.',
      directImpact: `Cuts outdoor commuting lung dose by ${outdoorPm25 > 55 ? '65–80%' : '35–50%'} while keeping zero tailpipe emissions.`,
      impacts: {
        doseReductionUg: Math.round(outdoorPm25 * 1.9),
        indoorPm25Drop: 0,
        pm25AvoidedGWeek: 0.2,
        noxAvoidedGWeek: 1.5,
        co2SavedKgMonth: 0
      }
    });
  }

  // 2. INDOOR AIR QUALITY HACKS
  if (profile.filtration === 'none') {
    actions.push({
      id: 'diy_corsi_rosenthal',
      category: 'indoor',
      title: 'Build a $45 DIY Corsi-Rosenthal Box (or run HEPA on Medium-High)',
      badge: 'High-Impact IAQ Hack',
      costTier: 'low_cost',
      recommended: true,
      effort: '45 min DIY',
      summary: 'Tape four MERV-13 furnace filters into a cube with a 20-inch box fan (and cardboard shroud) for commercial-grade 400+ CFM cleaning.',
      cause: `Even with windows closed, outdoor winter smog leaks indoors—leaving your home around ~${baseline.indoorPm25} µg/m³.`,
      mechanism: 'High airflow through pleated MERV-13 electrostatic fibers delivers 4–6 clean air changes per hour (ACH), scrubbing both infiltrated smog and cooking soot.',
      directImpact: `Drops indoor PM2.5 by ~${Math.round(baseline.indoorPm25 * 0.62)} µg/m³ (over 60% cleaner indoor air for all ${profile.householdSize} family members).`,
      impacts: {
        doseReductionUg: Math.round(baseline.indoorPm25 * 0.62 * 9.0),
        indoorPm25Drop: Math.round(baseline.indoorPm25 * 0.62),
        pm25AvoidedGWeek: 0,
        noxAvoidedGWeek: 0,
        co2SavedKgMonth: 0
      }
    });
  } else {
    actions.push({
      id: 'filter_seal_boost',
      category: 'indoor',
      title: 'Run continuous low-noise HEPA + bedroom positive-pressure clean zone',
      badge: 'IAQ Optimization',
      costTier: 'zero_cost',
      recommended: true,
      effort: 'Easy',
      summary: 'Keep purifiers running 24/7 on Medium (not Auto, which lags) and place one in the sleeping room with door sweep sealed.',
      cause: 'Auto-mode optical sensors often under-read ultrafine wood/traffic soot and cycle down right as evening inversion spikes infiltrate.',
      mechanism: 'Continuous 3+ ACH filtration during the 8-hour sleep window drops overnight respiratory inflammation.',
      directImpact: `Shaves another ~${Math.max(4, Math.round(baseline.indoorPm25 * 0.28))} µg/m³ off sleeping-room PM2.5.`,
      impacts: {
        doseReductionUg: Math.max(25, Math.round(baseline.indoorPm25 * 0.28 * 9.0)),
        indoorPm25Drop: Math.max(4, Math.round(baseline.indoorPm25 * 0.28)),
        pm25AvoidedGWeek: 0,
        noxAvoidedGWeek: 0,
        co2SavedKgMonth: 0
      }
    });
  }

  actions.push({
    id: 'draft_seal_purge',
    category: 'indoor',
    title: `Seal window gaps + 15-min cross-breeze purge only at ${diurnal.bestWindow.label}`,
    badge: 'Zero/Low Cost · Smart Ventilation',
    costTier: 'zero_cost',
    recommended: true,
    effort: 'Easy',
    summary: `Apply weatherstripping/wet-towel door sweeps during evening smog, and flush indoor CO2 in a brief 10–15 min window during ${diurnal.bestWindow.label}.`,
    cause: 'Keeping windows cracked all day lets peak morning/night smog infiltrate, while never airing out traps CO2 and indoor moisture.',
    mechanism: 'Targeted midday cross-ventilation exchanges stale air when outdoor PM2.5 is at its daily minimum, then sealing prevents evening inversion entry.',
    directImpact: `Cuts outdoor smog infiltration by ~${profile.windowSeal === 'leaky' ? '32%' : '20%'} and keeps heating warmth inside.`,
    impacts: {
      doseReductionUg: Math.round(outdoorPm25 * (profile.windowSeal === 'leaky' ? 0.14 : 0.08) * 9.0),
      indoorPm25Drop: Math.round(outdoorPm25 * (profile.windowSeal === 'leaky' ? 0.14 : 0.08)),
      pm25AvoidedGWeek: 0.3,
      noxAvoidedGWeek: 2.0,
      co2SavedKgMonth: 14
    }
  });

  if (profile.cookingFuel === 'gas_unvented' || profile.cookingFuel === 'biomass') {
    const isBiomass = profile.cookingFuel === 'biomass';
    actions.push({
      id: 'clean_cooking_hack',
      category: 'indoor',
      title: isBiomass
        ? 'Shift indoor cooking to portable induction / LPG + vented chimney hood'
        : 'Cook with lids on, back burners, exhaust fan ON + portable induction burner',
      badge: 'Massive Indoor NO2 & PM2.5 Cut',
      costTier: isBiomass ? 'low_cost' : 'low_cost',
      recommended: true,
      effort: 'Easy',
      summary: isBiomass
        ? 'Eliminate indoor solid-fuel smoke by switching primary boiling/simmering to an electric kettle/induction plate.'
        : 'Unvented gas flames spike indoor NO2 past outdoor alert levels in closed winter kitchens; lids + cross-vent + single induction burner slash exposure.',
      cause: 'With winter windows shut, cooking is often the #1 indoor source of NO2, ultrafine particles, and frying aerosols.',
      mechanism: 'Induction heats the pan magnetically with zero combustion NO2, while lids and rear-burner exhaust capture frying droplets before they disperse.',
      directImpact: `Eliminates ${isBiomass ? '75+' : '18–25'} µg/m³ of indoor kitchen pollution peaks for ${profile.householdSize} people.`,
      impacts: {
        doseReductionUg: isBiomass ? 420 : 125,
        indoorPm25Drop: isBiomass ? 52 : 16,
        pm25AvoidedGWeek: isBiomass ? 120 : 3.2,
        noxAvoidedGWeek: isBiomass ? 22 : 18,
        co2SavedKgMonth: isBiomass ? 95 : 18
      }
    });
  } else {
    actions.push({
      id: 'damp_mop_clean',
      category: 'indoor',
      title: 'Swap dry sweeping/vacuuming for damp microfiber mopping & entry mat zone',
      badge: 'Zero Cost · Resuspension Fix',
      costTier: 'zero_cost',
      recommended: true,
      effort: 'Easy',
      summary: 'Leave outdoor shoes at the door and damp-mop hard floors instead of dry brooming.',
      cause: 'Settled winter soot and heavy road dust get kicked right back into breathing height (1.0 m) by dry brooms and un-filtered vacuums.',
      mechanism: 'Water surface tension binds fine particulates onto microfiber rather than re-aerosolizing PM2.5/PM10 indoors.',
      directImpact: 'Prevents ~12–20 µg/m³ indoor dust spikes during daily cleaning.',
      impacts: {
        doseReductionUg: 65,
        indoorPm25Drop: 7,
        pm25AvoidedGWeek: 0,
        noxAvoidedGWeek: 0,
        co2SavedKgMonth: 0
      }
    });
  }

  if (profile.indoorCombustion) {
    actions.push({
      id: 'zero_indoor_combustion',
      category: 'indoor',
      title: 'Replace incense, scented candles & coils with electric diffusers/HEPA',
      badge: 'Zero Cost · Instant Win',
      costTier: 'zero_cost',
      recommended: true,
      effort: 'Immediate',
      summary: 'Pause indoor burning of incense sticks, paraffin candles, and mosquito coils during high-smog weeks.',
      cause: 'A single incense stick or candle in a closed winter room can generate 60–150 µg/m³ of fine soot and VOCs—worse than outdoor smog.',
      mechanism: 'Removing intentional indoor combustion immediately drops peak soot and ultrafine particle load without affecting outdoor comfort.',
      directImpact: 'Cuts indoor PM2.5 baseline by ~18 µg/m³ and removes carcinogenic PAHs from living rooms.',
      impacts: {
        doseReductionUg: 145,
        indoorPm25Drop: 16,
        pm25AvoidedGWeek: 2.5,
        noxAvoidedGWeek: 1.5,
        co2SavedKgMonth: 3
      }
    });
  }

  // 3. SUSTAINABLE ALTERNATIVES & COMMUNITY ACTION
  if (profile.heatingSource === 'wood_coal') {
    actions.push({
      id: 'clean_heating_swap',
      category: 'alternative',
      title: 'Retire wood/coal burning on inversion days → Heat pump / clean electric',
      badge: 'Largest Neighborhood Smog Cut',
      costTier: 'upgrade_ready',
      recommended: true,
      effort: 'High Impact',
      summary: 'Use electric heat-pump or thermal-storage space heating during winter inversions and weatherize drafts first.',
      cause: 'Residential wood and coal stoves emit 50–100× more PM2.5 per unit of heat than modern gas or heat pumps.',
      mechanism: 'Switching a single household off solid-fuel heating during stagnant inversion days removes ~180 g/week of toxic woodsmoke PM2.5 from neighbors’ air.',
      directImpact: 'Cuts household PM2.5 emissions by >95% and drops indoor smoke intrusion by ~28 µg/m³.',
      impacts: {
        doseReductionUg: 220,
        indoorPm25Drop: 24,
        pm25AvoidedGWeek: 185,
        noxAvoidedGWeek: 35,
        co2SavedKgMonth: 190
      }
    });
  } else {
    actions.push({
      id: 'thermostat_weatherize',
      category: 'alternative',
      title: 'Drop winter thermostat 1.5°C + thermal curtains & radiator reflectors',
      badge: 'Lower Heating Emissions',
      costTier: 'low_cost',
      recommended: true,
      effort: 'Easy',
      summary: 'Retain warmth passively with heavy curtains at dusk and reflective foil behind exterior-wall radiators.',
      cause: 'Winter heating demand drives peak urban NOx and regional power-plant emissions during cold snaps.',
      mechanism: 'Every 1°C reduction in indoor heating setpoint lowers winter fuel burn by ~7–10%, cutting NOx smog precursors.',
      directImpact: 'Cuts monthly heating CO2e by ~18–25 kg and lowers neighborhood NOx output.',
      impacts: {
        doseReductionUg: 0,
        indoorPm25Drop: 0,
        pm25AvoidedGWeek: 0.6,
        noxAvoidedGWeek: 6.5,
        co2SavedKgMonth: 24
      }
    });
  }

  actions.push({
    id: 'community_filter_library',
    category: 'alternative',
    title: 'Launch a block Corsi-Rosenthal & anti-burning co-op (compost, no leaf fires)',
    badge: 'Community Multiplier',
    costTier: 'low_cost',
    recommended: true,
    effort: 'Community',
    summary: 'Bulk-buy MERV-13 filter packs for 10+ families (35% cheaper) and replace garden/leaf burning with community leaf-mold composting.',
    cause: 'One smoldering leaf or trash pile releases as much PM2.5 in an hour as hundreds of kilometers of driving.',
    mechanism: 'Bulk purchasing lowers DIY purifier cost under $30 for elderly/low-income neighbors while composting turns smoke hazards into garden soil.',
    directImpact: 'If 25 nearby households join, keeps ~320 g/week of smoke PM2.5 out of your shared airshed.',
    impacts: {
      doseReductionUg: 35,
      indoorPm25Drop: 4,
      pm25AvoidedGWeek: 14.0,
      noxAvoidedGWeek: 8.0,
      co2SavedKgMonth: 22
    }
  });

  return {
    diurnal,
    baseline,
    aqiCategory: getAqiCategory(airQuality?.aqi || pm25ToAqi(outdoorPm25)),
    actions
  };
}

/**
 * Aggregate metrics for a given list of enabled action IDs.
 */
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

  // Cap realistic physiological reductions so math never goes negative
  const projectedIndoorPm25 = Math.max(4, Math.round(baseline.indoorPm25 - Math.min(baseline.indoorPm25 * 0.85, indoorPm25Drop)));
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

/**
 * Deterministic fallback Community Pact generator when no live Gemini API key is configured.
 */
export function generateOfflineCommunityPact(profile, airQuality, pactType = 'neighborhood') {
  const diurnal = buildDiurnalSchedule(airQuality);
  const cityLabel = profile.cityName || 'Our Neighborhood';
  const focusMap = {
    school: {
      title: `${cityLabel} Clean-Air School Gate & Walking Bus Pact`,
      audience: 'Parents, School Administrators & Bus Operators',
      pledges: [
        'Strict "Keys Off" no-idling zone within 150 meters of school gates during drop-off and pickup.',
        `Shift outdoor recess & PE into ${diurnal.bestWindow.label} when inversion smog disperses; move indoors on AQI > 150 days.`,
        'Organize 3 supervised neighborhood Walking Buses / carpool pods to replace solo cold-start car trips.',
        'Install 2 DIY Corsi-Rosenthal MERV-13 boxes in every classroom lacking central HEPA.'
      ],
      estimatedImpact: 'Reduces gate-level NO2 & ultrafine soot by ~35–45% and cuts child school-day PM2.5 inhalation by ~50%.'
    },
    apartment: {
      title: `${cityLabel} Apartment & HOA Winter Clean-Air Protocol`,
      audience: 'Building Residents, Maintenance & Management',
      pledges: [
        'Upgrade common HVAC/corridor intakes to MERV-13 filters before November inversion season.',
        `Display daily AQI & the optimal airing window (${diurnal.bestWindow.label}) in the lobby.`,
        'Provide weatherstripping kits for elderly/ground-floor units and designate zero-idling delivery bays.',
        'Host a Sunday afternoon Corsi-Rosenthal filter-cube build workshop for residents.'
      ],
      estimatedImpact: 'Lowers indoor apartment PM2.5 infiltration by 45–65% across all units and trims shared heating energy by ~10%.'
    },
    neighborhood: {
      title: `${cityLabel} Zero-Smoke & Clean-Commute Block Pact`,
      audience: 'Block Residents, Local Shops & Community Leaders',
      pledges: [
        'Zero leaf, garden waste, or trash burning — convert clippings into shared winter mulch/compost.',
        'Declare "Wood-Fire Free Red Air Days" whenever local AQI crosses 150.',
        'Create a shared cargo e-bike / bulk grocery errand rotation for seniors and busy families.',
        'Pool a neighborhood bulk order for MERV-13 filters and N95 masks for outdoor workers.'
      ],
      estimatedImpact: '50 participating households keep ~2.5–4.0 kg of fine PM2.5 soot and ~1.5+ tons of CO2e out of the local winter airshed every month.'
    }
  };

  return focusMap[pactType] || focusMap.neighborhood;
}

/**
 * Context-aware offline Q&A responder so chat works cleanly even without an API key.
 */
export function generateOfflineChatReply(question, profile, airQuality) {
  const q = (question || '').toLowerCase();
  const diurnal = buildDiurnalSchedule(airQuality);
  const baseline = computeBaselineMetrics(profile, airQuality);
  const aqi = Math.round(airQuality?.aqi || pm25ToAqi(baseline.outdoorPm25));
  const cat = getAqiCategory(aqi);

  if (q.includes('window') || q.includes('ventilat') || q.includes('open') || q.includes('air out')) {
    return {
      answer: `**Ventilation Timing for ${profile.cityName} (Current AQI ${aqi} · ${cat.label}):**\n\n` +
        `- **Avoid opening windows** during inversion peaks (06:00–10:30 and 18:00–23:00), when outdoor PM2.5 climbs toward **${Math.max(diurnal.peakMorningPm25, diurnal.peakEveningPm25)} µg/m³**.\n` +
        `- **Best flush window:** Open opposite windows for a brief **10–15 minute cross-breeze around ${diurnal.bestWindow.label}**, when solar mixing drops outdoor PM2.5 to ~**${diurnal.bestWindow.avgPm25} µg/m³**.\n` +
        `- **Direct impact:** Timing your airing avoids pulling high-concentration inversion smog indoors while still clearing trapped indoor CO₂ and cooking moisture.`,
      keyTakeaway: `Best airing window today: ${diurnal.bestWindow.label} (~${diurnal.bestWindow.avgPm25} µg/m³).`,
      citations: []
    };
  }

  if (q.includes('corsi') || q.includes('diy') || q.includes('purifier') || q.includes('hepa') || q.includes('filter')) {
    const drop = Math.round(baseline.indoorPm25 * 0.62);
    return {
      answer: `**DIY Corsi-Rosenthal Box vs. Commercial HEPA for Your Home:**\n\n` +
        `- **Build cost & specs:** 4 × MERV-13 filters (20×20×1" or 20×20×2") + 1 × 20-inch box fan + duct tape + cardboard shroud (~$40–$55 total).\n` +
        `- **Performance:** Delivers **350–500 CFM** Clean Air Delivery Rate (CADR)—matching commercial purifiers costing $300+.\n` +
        `- **Direct impact on your household (${profile.householdSize} people):** Lowers your estimated indoor PM2.5 from **~${baseline.indoorPm25} µg/m³ down to ~${Math.max(6, baseline.indoorPm25 - drop)} µg/m³**, removing ~${drop * 9} µg/day of inhaled soot per person.`,
      keyTakeaway: `A ~$45 Corsi-Rosenthal box can cut your indoor PM2.5 by ~60%+ within 45 minutes.`,
      citations: []
    };
  }

  if (q.includes('child') || q.includes('kid') || q.includes('school') || q.includes('asthma') || q.includes('exercise') || q.includes('walk') || q.includes('run')) {
    return {
      answer: `**Protecting Children & Sensitive Groups at AQI ${aqi} (${cat.label}):**\n\n` +
        `- **Why kids absorb more:** Children breathe faster per kilogram of body weight and breathe closer to tailpipe/road-dust height.\n` +
        `- **Outdoor rule today:** ${aqi > 150 ? 'Move sports/recess indoors and use a well-fitted pediatric KF94/N95 mask for outdoor transit.' : 'Keep outdoor play short and schedule it during ' + diurnal.bestWindow.label + '.'}\n` +
        `- **School run impact:** Switching solo car drop-offs to a neighborhood walking bus or anti-idling zone cuts street-level NO₂ around children by **25–40%**.`,
      keyTakeaway: `Keep vigorous exertion indoors when AQI > 150; shift essential outdoor time to ${diurnal.bestWindow.label}.`,
      citations: []
    };
  }

  if (q.includes('cook') || q.includes('gas') || q.includes('stove') || q.includes('heat') || q.includes('wood')) {
    return {
      answer: `**Cutting Indoor Combustion & Heating Smog:**\n\n` +
        `- **Cooking:** In winter when windows are shut, unvented gas stoves spike indoor NO₂ and ultrafine particles. Always run an externally vented hood, cook on back burners with lids on, or use a portable induction cooktop for boiling/simmering.\n` +
        `- **Heating:** Skipping wood/coal burning on stagnant days prevents ~**185 g/week** of direct PM2.5 from re-entering your own and neighbors' windows.\n` +
        `- **Direct impact:** Eliminating indoor combustion lowers your household's indoor PM2.5 baseline by **16–50 µg/m³**.`,
      keyTakeaway: 'Induction/lids + zero wood fires protects both indoor lungs and your block airshed.',
      citations: []
    };
  }

  return {
    answer: `**Tailored Guidance for ${profile.cityName} (AQI ${aqi} · ${baseline.outdoorPm25} µg/m³ PM2.5):**\n\n` +
      `1. **Time your day:** Your cleanest outdoor window is **${diurnal.bestWindow.label}** (~${diurnal.bestWindow.avgPm25} µg/m³). Avoid prolonged outdoor exposure during morning (07:00–10:00) and evening (19:00–22:00) inversions.\n` +
      `2. **Clean your indoor baseline:** Your estimated indoor PM2.5 is currently **~${baseline.indoorPm25} µg/m³** (WHO 24h guideline is 15 µg/m³). Adding MERV-13/HEPA filtration and stopping indoor incense/unvented combustion cuts daily lung dose by **50–68%**.\n` +
      `3. **Cut local emissions:** Batching cold-start car trips or shifting to transit/carpool avoids **~${baseline.weeklyNoxGrams} g/week** of smog-forming NOx precursors.\n\n` +
      `*Tip: Connect a Gemini API key in AI Settings to switch to live **Gemini 4 Hydrogen** reasoning with real-time Google Search grounding.*`,
    keyTakeaway: `Cleanest window: ${diurnal.bestWindow.label} · Current estimated indoor PM2.5: ~${baseline.indoorPm25} µg/m³.`,
    citations: []
  };
}
