/**
 * Curated winter-smog city presets and baseline pollutant profiles.
 * Used when offline, in sandboxed environments, or as instant location archetypes.
 */

export const CITY_PRESETS = {
  delhi: {
    id: 'delhi',
    name: 'New Delhi (NCR)',
    country: 'India',
    lat: 28.6139,
    lon: 77.209,
    climateNote: 'Shallow winter boundary layer + agricultural residue + dense traffic',
    aqi: 318,
    pm25: 215,
    pm10: 340,
    no2: 78,
    tempC: 11,
    windKmh: 4,
    inversionStrength: 'Severe',
    primaryDrivers: ['Vehicular exhaust & road dust', 'Regional biomass burning', 'Solid-fuel cooking/heating', 'Construction dust'],
    bestWindow: { startHour: 13, endHour: 16 },
    localContext: 'Metro & CNG buses available; electric auto-rickshaws common for last mile; midday mixing peaks 13:00–16:00.'
  },
  lahore: {
    id: 'lahore',
    name: 'Lahore',
    country: 'Pakistan',
    lat: 31.5204,
    lon: 74.3587,
    climateNote: 'Persistent December–January radiation fog trapping particulate smog',
    aqi: 342,
    pm25: 238,
    pm10: 365,
    no2: 74,
    tempC: 10,
    windKmh: 3,
    inversionStrength: 'Severe',
    primaryDrivers: ['Low-grade diesel & two-stroke traffic', 'Brick kilns & industrial boilers', 'Crop residue & waste burning'],
    bestWindow: { startHour: 13, endHour: 16 },
    localContext: 'High morning/night fog amplifies secondary sulfate/nitrate aerosols; indoor sealing + DIY filtration critical.'
  },
  salt_lake: {
    id: 'salt_lake',
    name: 'Salt Lake City (Wasatch Front)',
    country: 'United States',
    lat: 40.7608,
    lon: -111.891,
    climateNote: 'Mountain valley cold-pool thermal inversion trapping winter emissions',
    aqi: 158,
    pm25: 68,
    pm10: 84,
    no2: 56,
    tempC: -3,
    windKmh: 5,
    inversionStrength: 'High',
    primaryDrivers: ['Cold-start vehicle NOx forming ammonium nitrate', 'Wood-burning fireplaces', 'Valley industrial emissions'],
    bestWindow: { startHour: 12, endHour: 15 },
    localContext: 'UTA TRAX light rail & electric buses; skipping wood fires on Red Air Days cuts local PM2.5 rapidly.'
  },
  milan: {
    id: 'milan',
    name: 'Milan (Po Valley)',
    country: 'Italy',
    lat: 45.4642,
    lon: 9.19,
    climateNote: 'Alpine basin stagnation holding heating & diesel particulates',
    aqi: 146,
    pm25: 54,
    pm10: 76,
    no2: 62,
    tempC: 4,
    windKmh: 4,
    inversionStrength: 'High',
    primaryDrivers: ['Pellet & wood stoves', 'Older diesel vehicles', 'Agricultural ammonia -> nitrate PM2.5'],
    bestWindow: { startHour: 12, endHour: 15 },
    localContext: 'Extensive Metro/tram network (Area B/C zones) and bike-sharing; avoid pellet stoves on stagnant high-pressure days.'
  },
  krakow: {
    id: 'krakow',
    name: 'Kraków',
    country: 'Poland',
    lat: 50.0647,
    lon: 19.945,
    climateNote: 'Basin topography + suburban solid-fuel heating drift',
    aqi: 164,
    pm25: 79,
    pm10: 108,
    no2: 49,
    tempC: -1,
    windKmh: 6,
    inversionStrength: 'High',
    primaryDrivers: ['Neighboring municipality coal/wood boilers', 'Winter traffic cold starts', 'Low wind dispersion'],
    bestWindow: { startHour: 12, endHour: 15 },
    localContext: 'Dense tram system; municipal air alerts often offer free public transit on severe smog days.'
  },
  beijing: {
    id: 'beijing',
    name: 'Beijing',
    country: 'China',
    lat: 39.9042,
    lon: 116.4074,
    climateNote: 'Dry northern winter stagnation events with regional haze transport',
    aqi: 172,
    pm25: 96,
    pm10: 132,
    no2: 58,
    tempC: -2,
    windKmh: 7,
    inversionStrength: 'Moderate-High',
    primaryDrivers: ['Regional heating & heavy freight', 'Urban commuter traffic', 'Secondary aerosol formation'],
    bestWindow: { startHour: 11, endHour: 15 },
    localContext: 'Extensive subway & e-bus network; induction cooking and MERV/HEPA indoor air cleaning are widely accessible.'
  },
  ulaanbaatar: {
    id: 'ulaanbaatar',
    name: 'Ulaanbaatar',
    country: 'Mongolia',
    lat: 47.8864,
    lon: 106.9057,
    climateNote: 'Extreme sub-zero mountain valley inversion (-20°C) with stove smoke',
    aqi: 295,
    pm25: 195,
    pm10: 270,
    no2: 64,
    tempC: -19,
    windKmh: 3,
    inversionStrength: 'Severe',
    primaryDrivers: ['Domestic coal/briquette stoves', 'Cold-soaked vehicle idling', 'Power plant plumes'],
    bestWindow: { startHour: 13, endHour: 15 },
    localContext: 'Thermal insulation upgrades, clean-burning/electric night storage heating, and indoor HEPA/CR-boxes dramatically cut exposure.'
  },
  london: {
    id: 'london',
    name: 'London',
    country: 'United Kingdom',
    lat: 51.5072,
    lon: -0.1276,
    climateNote: 'Winter anticyclone "Dunkelflaute" trapping NO2 & domestic wood smoke',
    aqi: 112,
    pm25: 40,
    pm10: 54,
    no2: 58,
    tempC: 5,
    windKmh: 6,
    inversionStrength: 'Moderate',
    primaryDrivers: ['Domestic wood-burning stoves (Ecodesign & open fires)', 'Urban diesel vans & idling', 'Unvented gas hobs indoors'],
    bestWindow: { startHour: 12, endHour: 15 },
    localContext: 'Tube, electric buses, Santander cycles, and ULEZ make transit swaps easy; skipping decorative wood fires has huge local impact.'
  }
};

/**
 * Hourly winter thermal inversion multiplier relative to daily average PM2.5.
 * Reflects morning traffic + shallow boundary layer (07:00-10:00),
 * afternoon solar mixing trough (13:00-16:00), and evening re-inversion (19:00-23:00).
 */
export const WINTER_DIURNAL_FACTORS = [
  1.18, 1.15, 1.12, 1.10, 1.12, 1.18, // 00-05
  1.30, 1.44, 1.48, 1.36, 1.14, 0.92, // 06-11
  0.76, 0.66, 0.62, 0.68, 0.82, 1.04, // 12-17
  1.26, 1.40, 1.46, 1.42, 1.32, 1.24  // 18-23
];
