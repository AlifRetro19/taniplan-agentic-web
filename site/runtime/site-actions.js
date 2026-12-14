/*
 * TaniPlan site actions — registered local capabilities (spec 3.1).
 * Every number the agents report comes from these handlers.
 * Reads are effect:"read". save_plan is effect:"write" and the runtime
 * asks the visitor to confirm before it runs.
 */
import { round2, RuntimeError } from "./runtime.js";

export const OPEN_METEO_ORIGIN = "https://api.open-meteo.com";

export function registerSiteActions(registry, { cropsData, fetchImpl, storage }) {
  const fetchFn = fetchImpl || globalThis.fetch;
  const crops = new Map((cropsData.crops || []).map((c) => [c.id, c]));
  const prices = cropsData.priceAssumptionsIdr || {};
  const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);

  registry.register("get_site_state", {
    description: "Read this site's public state: available crops, regions, price assumptions and saved-plan count.",
    effect: "read",
    schema: { type: "object", properties: {} },
    handler: async () => ({
      crops: [...crops.values()].map((c) => ({ id: c.id, name: c.name, localName: c.localName })),
      regions: cropsData.regions || [],
      priceAssumptionsIdr: prices,
      savedPlans: store ? JSON.parse(store.getItem("taniplan:plans") || "[]").length : 0,
      dataNote: cropsData.note,
    }),
  });

  registry.register("open_meteo_forecast", {
    description: "Fetch a daily weather forecast (rain, temperature, evaporation) from the public Open-Meteo API for coarse coordinates.",
    effect: "read",
    origin: OPEN_METEO_ORIGIN,
    purpose: "Fetch a public weather forecast for the region you selected",
    schema: {
      type: "object",
      properties: {
        lat: { type: "number", minimum: -90, maximum: 90 },
        lon: { type: "number", minimum: -180, maximum: 180 },
        days: { type: "integer", minimum: 1, maximum: 16 },
      },
      required: ["lat", "lon"],
    },
    handler: async ({ lat, lon, days = 16 }) => {
      const url = `${OPEN_METEO_ORIGIN}/v1/forecast?latitude=${lat}&longitude=${lon}&daily=precipitation_sum,temperature_2m_max,temperature_2m_min,et0_fao_evapotranspiration&forecast_days=${days}&timezone=auto`;
      const res = await fetchFn(url);
      if (!res.ok) throw new RuntimeError("weather_http_error", `Open-Meteo HTTP ${res.status}`);
      const data = await res.json();
      const daily = data.daily || {};
      const rain = (daily.precipitation_sum || []).map((v) => round2(v ?? 0));
      return {
        source: "Open-Meteo (api.open-meteo.com), live public forecast",
        timezone: data.timezone || "auto",
        dates: daily.time || [],
        dailyRainMm: rain,
        totalRainMm: round2(rain.reduce((a, b) => a + b, 0)),
        wettestDayMm: rain.length ? Math.max(...rain) : 0,
        tempMaxC: (daily.temperature_2m_max || []).map((v) => round2(v ?? 0)),
        tempMinC: (daily.temperature_2m_min || []).map((v) => round2(v ?? 0)),
        et0Mm: (daily.et0_fao_evapotranspiration || []).map((v) => round2(v ?? 0)),
      };
    },
  });

  registry.register("lookup_crop", {
    description: "Look up one crop in this site's planning dataset (spacing, seed rate, NPK, water need, harvest timing).",
    effect: "read",
    schema: { type: "object", properties: { cropId: { type: "string" } }, required: ["cropId"] },
    handler: async ({ cropId }) => {
      const crop = crops.get(cropId);
      if (!crop) throw new RuntimeError("unknown_crop", `Crop "${cropId}" is not in the dataset. Available: ${[...crops.keys()].join(", ")}`);
      return crop;
    },
  });

  registry.register("calc_inputs", {
    description: "Deterministically compute plant population, seed kg, fertilizer nutrients and products, irrigation water and harvest window for a crop and plot.",
    effect: "read",
    schema: {
      type: "object",
      properties: {
        cropId: { type: "string" },
        areaM2: { type: "number", minimum: 1, maximum: 1000000 },
        plantingDate: { type: "string" },
        forecastRainMm: { type: "number", minimum: 0 },
        forecastDays: { type: "integer", minimum: 0, maximum: 31 },
      },
      required: ["cropId", "areaM2", "plantingDate"],
    },
    handler: async ({ cropId, areaM2, plantingDate, forecastRainMm = 0, forecastDays = 0 }) => {
      const crop = crops.get(cropId);
      if (!crop) throw new RuntimeError("unknown_crop", `Crop "${cropId}" is not in the dataset`);
      const areaHa = areaM2 / 10000;
      const [rowCm, plantCm] = crop.spacingCm;
      const perPlantM2 = (rowCm / 100) * (plantCm / 100);
      const plants = Math.round(areaM2 / perPlantM2);
      let seedKg;
      if (crop.seedRateKgPerHa) seedKg = crop.seedRateKgPerHa * areaHa;
      else seedKg = (plants * (crop.seedGramsPerPlant || 0)) / 1000;
      seedKg = round2(seedKg * 1.1); // 10% buffer for germination losses
      const nutrients = {
        nKg: round2(crop.npkKgPerHa.n * areaHa),
        p2o5Kg: round2(crop.npkKgPerHa.p2o5 * areaHa),
        k2oKg: round2(crop.npkKgPerHa.k2o * areaHa),
      };
      const fertilizerProducts = {
        ureaKg: round2(nutrients.nKg / 0.46),
        sp36Kg: round2(nutrients.p2o5Kg / 0.36),
        kclKg: round2(nutrients.k2oKg / 0.6),
      };
      const needMm = forecastDays > 0 ? (crop.waterNeedMmPerWeek * forecastDays) / 7 : crop.waterNeedMmPerWeek;
      const irrigationLitres = Math.max(0, Math.round((needMm - forecastRainMm) * areaM2));
      return {
        cropId,
        areaM2,
        areaHa: round2(areaHa),
        plants,
        seedKg,
        nutrients,
        fertilizerProducts,
        water: {
          needMm: round2(needMm),
          forecastRainMm: round2(forecastRainMm),
          forecastDays,
          irrigationLitres,
          note: "1 mm of water over 1 m2 equals 1 litre.",
        },
        plantingDate,
        harvestWindow: [
          new Date(new Date(`${plantingDate}T00:00:00Z`).getTime() + crop.daysToHarvest[0] * 86400000).toISOString().slice(0, 10),
          new Date(new Date(`${plantingDate}T00:00:00Z`).getTime() + crop.daysToHarvest[1] * 86400000).toISOString().slice(0, 10),
        ],
        assumptions: "Spacing, seed rate and NPK from the site dataset; product conversions: urea 46% N, SP-36 36% P2O5, KCl 60% K2O. Seed includes a 10% buffer.",
      };
    },
  });

  registry.register("calc_budget", {
    description: "Estimate input costs in IDR from editable price assumptions and compare with a private budget cap without exposing the cap.",
    effect: "read",
    schema: {
      type: "object",
      properties: {
        seedKg: { type: "number", minimum: 0 },
        ureaKg: { type: "number", minimum: 0 },
        sp36Kg: { type: "number", minimum: 0 },
        kclKg: { type: "number", minimum: 0 },
        areaM2: { type: "number", minimum: 1 },
        budgetCapIdr: { type: ["number", "null"] },
        priceOverrides: { type: "object" },
      },
      required: ["seedKg", "ureaKg", "sp36Kg", "kclKg", "areaM2"],
    },
    handler: async ({ seedKg, ureaKg, sp36Kg, kclKg, areaM2, budgetCapIdr = null, priceOverrides = {} }) => {
      const p = { ...prices, ...priceOverrides };
      const laborDays = round2(((p.laborDaysPerHa || 35) * areaM2) / 10000);
      const lines = [
        { item: "Seed / planting material", qty: seedKg, unit: "kg", unitPriceIdr: p.seedPerKg, costIdr: Math.round(seedKg * p.seedPerKg) },
        { item: "Urea", qty: ureaKg, unit: "kg", unitPriceIdr: p.ureaPerKg, costIdr: Math.round(ureaKg * p.ureaPerKg) },
        { item: "SP-36", qty: sp36Kg, unit: "kg", unitPriceIdr: p.sp36PerKg, costIdr: Math.round(sp36Kg * p.sp36PerKg) },
        { item: "KCl", qty: kclKg, unit: "kg", unitPriceIdr: p.kclPerKg, costIdr: Math.round(kclKg * p.kclPerKg) },
        { item: "Labour", qty: laborDays, unit: "days", unitPriceIdr: p.laborDay, costIdr: Math.round(laborDays * p.laborDay) },
      ];
      const totalIdr = lines.reduce((a, l) => a + l.costIdr, 0);
      return {
        lines,
        totalIdr,
        budget_status: budgetCapIdr == null ? "no_cap_set" : totalIdr <= budgetCapIdr ? "within" : "over",
        note: "Estimate from editable assumptions, not a price quote. The budget cap stays in your browser; only the within/over status is shared with other agents.",
      };
    },
  });

  registry.register("save_plan", {
    description: "Save a planting plan to this browser's local storage. Write action: the runtime asks the visitor to confirm first.",
    effect: "write",
    schema: {
      type: "object",
      properties: {
        plan: { type: "object" },
        label: { type: "string" },
      },
      required: ["plan"],
    },
    handler: async ({ plan, label }) => {
      if (!store) throw new RuntimeError("storage_unavailable", "Local storage is unavailable in this context");
      const plans = JSON.parse(store.getItem("taniplan:plans") || "[]");
      const record = { id: `plan-${Date.now()}`, savedAt: new Date().toISOString(), label: label || `${plan.crop} plan`, plan };
      plans.push(record);
      store.setItem("taniplan:plans", JSON.stringify(plans));
      return { saved: true, id: record.id, totalSaved: plans.length };
    },
  });

  return registry;
}
