// ============================================================
// L.I.S. — LIQUIDITY & INDUCEMENT SYSTEM ENGINE
// ============================================================
// "Liquidity is the destination. Inducement is the trap used to
//  get there. We do not trade the trap. We wait for the trap to be
//  sprung, and we ride the delivery to the liquidity."
//
// The mechanical sequence (mirrors the SMC engine's step pattern):
//   1. MAP         — HTF bias, dealing range (CE), ERL target (DOL)
//   2. TIME        — London / NY AM Kill Zones only
//   3. TRAP        — sweep the ERL, then the Inducement (IDM) in the right zone
//   4. CONFIRM     — MSS on displacement that leaves an FVG
//   5. TRIGGER     — retrace into the FVG + LTF trigger (RB / micro-CHoCH)
//   6. DELIVER     — SL beyond the IDM/sweep, TP1 = 50% CE, TP2 = DOL
// ============================================================

import { computeCe } from "@/lib/liquidityZoneEngine";

// ============================================================
// OPTION CONSTANTS (drive the form dropdowns + the card)
// ============================================================
export const LIS_SESSIONS = [
  { key: "asian", label: "Asian (Accumulation)", hint: "Sets the range. NOT a trade window — do not touch." },
  { key: "london", label: "London KZ (2–5 AM EST)", hint: "Judas Swing / manipulation. Valid window." },
  { key: "ny_am", label: "NY AM KZ (7–10 AM EST)", hint: "Distribution. Valid window." },
  { key: "ny_pm", label: "NY PM", hint: "Secondary — NOT a valid window." },
];

export const LIS_BIAS = [
  { key: "bullish", label: "Bullish (HH / HL)", emoji: "🟢" },
  { key: "bearish", label: "Bearish (LH / LL)", emoji: "🔴" },
];

export const LIS_SWEEP_TYPES = [
  { key: "bsl", label: "BSL — old high swept", emoji: "🔵", detail: "Buy-side liquidity taken → expect a move DOWN." },
  { key: "ssl", label: "SSL — old low swept", emoji: "🟠", detail: "Sell-side liquidity taken → expect a move UP." },
];

export const LIS_IDM_TYPES = [
  { key: "ridm", label: "RIDM — inducement high (bait for shorts)", emoji: "🎣" },
  { key: "sidm", label: "SIDM — inducement low (bait for longs)", emoji: "🎣" },
];

export const LIS_TRIGGERS = [
  { key: "rejection_block", label: "Rejection Block (long wick)", emoji: "🧱" },
  { key: "micro_choch", label: "Micro-CHoCH", emoji: "⚡" },
];

export const LIS_TIMEFRAMES = ["H4", "H1", "M15", "M5", "M1"];

// The 5 Golden Rules — surfaced on the card + the manual.
export const LIS_GOLDEN_RULES = [
  "If you can't find the Inducement, you have no trade.",
  "If the IDM is in the wrong zone (Premium/Discount), walk away.",
  "If the MSS does not leave an FVG, walk away.",
  "Never enter at the break — wait for the pullback into the FVG.",
  "Only trade during the Kill Zones (London / NY AM).",
];

// A LIS trade must clear this RR against the final target.
export const LIS_MIN_RR = 3;

// ============================================================
// HELPERS
// ============================================================
function num(v) {
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

function scoreOf(gates) {
  const passed = gates.filter((g) => g.pass).length;
  return {
    ready: passed === gates.length,
    gates,
    score: gates.length ? Math.round((passed / gates.length) * 100) : 0,
  };
}

// ============================================================
// STEP 1 — MAP (pre-market routine)
// ============================================================
export function evaluateMap({ htfBias, rangeHigh, rangeLow, dolPrice }) {
  const gates = [];

  const hasBias = htfBias === "bullish" || htfBias === "bearish";
  gates.push({
    key: "bias",
    label: "HTF bias identified (1H / 4H)",
    pass: hasBias,
    detail: hasBias ? `Bias: ${htfBias}` : "No HTF bias. Trade only WITH the HTF trend.",
  });

  const rHigh = num(rangeHigh);
  const rLow = num(rangeLow);
  const hasRange = rHigh !== null && rLow !== null && rHigh > rLow;
  const ce = hasRange ? computeCe(rHigh, rLow) : null;
  gates.push({
    key: "range",
    label: "Dealing range marked (High / Low + 50% CE)",
    pass: hasRange,
    detail: hasRange
      ? `Range ${rLow} – ${rHigh} · CE ${ce} (premium above · discount below)`
      : "Mark the most recent significant swing high and swing low.",
  });

  const dol = num(dolPrice);
  gates.push({
    key: "dol",
    label: "ERL target identified (Draw on Liquidity)",
    pass: dol !== null,
    detail: dol !== null ? `DOL: ${dol}` : "Find the nearest external liquidity — the old high (BSL) or old low (SSL).",
  });

  return { ...scoreOf(gates), ce };
}

// ============================================================
// STEP 2 — TIME
// ============================================================
export function evaluateTime({ session }) {
  const isKz = session === "london" || session === "ny_am";
  const gates = [
    {
      key: "killzone",
      label: "Inside a Kill Zone (London / NY AM)",
      pass: isKz,
      detail: isKz ? `Session: ${session.toUpperCase()}` : "Outside the Kill Zones — do not touch the charts (Golden Rule 5).",
    },
  ];
  return scoreOf(gates);
}

// ============================================================
// STEP 3 — THE TRAP (Sweep + Inducement)
// ============================================================
export function evaluateTrap({ htfBias, erlSwept, sweepType, sweepLevel, idmFormed, idmType, idmLevel, ce }) {
  const gates = [];

  gates.push({
    key: "sweep",
    label: "ERL swept — the trap is sprung",
    pass: !!erlSwept,
    detail: erlSwept ? `Swept at ${sweepLevel || "—"}` : "Price has not swept the external liquidity yet. Wait.",
  });

  let sweepSideOk = false;
  if (htfBias === "bearish" && sweepType === "bsl") sweepSideOk = true;
  if (htfBias === "bullish" && sweepType === "ssl") sweepSideOk = true;
  gates.push({
    key: "sweep_side",
    label: "Sweep is the opposing liquidity",
    pass: sweepSideOk,
    detail: sweepSideOk
      ? "Swept against the intended direction. Correct."
      : `Sweep (${sweepType || "—"}) conflicts with bias (${htfBias || "—"}).`,
  });

  gates.push({
    key: "idm",
    label: "Inducement (IDM) formed after the sweep",
    pass: !!idmFormed,
    detail: idmFormed ? "IDM present — the engine of the move." : "No inducement found. No trade (Golden Rule 1).",
  });

  let idmTypeOk = false;
  if (htfBias === "bearish" && idmType === "ridm") idmTypeOk = true;
  if (htfBias === "bullish" && idmType === "sidm") idmTypeOk = true;
  const wantType = htfBias === "bullish" ? "SIDM" : "RIDM";
  gates.push({
    key: "idm_type",
    label: "IDM is the correct type for the direction",
    pass: idmTypeOk,
    detail: idmTypeOk ? "Correct inducement type." : `A ${htfBias === "bullish" ? "BUY" : "SELL"} needs ${wantType}.`,
  });

  const lvl = num(idmLevel);
  let zoneOk = null;
  if (lvl !== null && ce !== null && (htfBias === "bullish" || htfBias === "bearish")) {
    zoneOk = htfBias === "bearish" ? lvl > ce : lvl < ce;
  }
  const wantZone = htfBias === "bearish" ? "Premium" : "Discount";
  gates.push({
    key: "idm_zone",
    label: `IDM in the correct zone (${wantZone})`,
    pass: zoneOk === true,
    detail:
      zoneOk === null
        ? "Need the dealing range (CE) and the IDM level to check the zone."
        : zoneOk
        ? `IDM is in the correct ${wantZone.toLowerCase()} zone.`
        : `⚠️ IDM formed in the WRONG zone — abort (Golden Rule 2).`,
  });

  return scoreOf(gates);
}

// ============================================================
// STEP 4 — CONFIRMATION (MSS + FVG)
// ============================================================
export function evaluateConfirmation({ mssConfirmed, fvgLeft }) {
  const gates = [
    {
      key: "mss",
      label: "MSS — inducement broken on displacement",
      pass: !!mssConfirmed,
      detail: mssConfirmed ? "Structure shifted aggressively through the IDM." : "Waiting for the displacement break of the IDM.",
    },
    {
      key: "fvg",
      label: "MSS left a Fair Value Gap (the footprint)",
      pass: !!fvgLeft,
      detail: fvgLeft ? "FVG present — institutional footprint confirmed." : "No FVG — no trade (Golden Rule 3).",
    },
  ];
  return scoreOf(gates);
}

// ============================================================
// STEP 5 — TRIGGER (retrace into POI + LTF entry)
// ============================================================
export function evaluateTrigger({ poiHigh, poiLow, priceReturnedToPoi, ltfTrigger }) {
  const hasPoi = num(poiHigh) !== null && num(poiLow) !== null;
  const triggerOk = ltfTrigger === "rejection_block" || ltfTrigger === "micro_choch";
  const gates = [
    {
      key: "poi",
      label: "POI marked (the MSS Fair Value Gap)",
      pass: hasPoi,
      detail: hasPoi ? `FVG ${poiLow} – ${poiHigh}` : "Mark the FVG left by the MSS.",
    },
    {
      key: "retrace",
      label: "Price pulled back into the FVG (no front-running)",
      pass: !!priceReturnedToPoi,
      detail: priceReturnedToPoi ? "Retrace into the POI — good." : "Never enter at the break — wait for the pullback (Golden Rule 4).",
    },
    {
      key: "ltf",
      label: "LTF trigger fired (Rejection Block / micro-CHoCH)",
      pass: triggerOk,
      detail: triggerOk ? `Trigger: ${ltfTrigger.replace("_", " ")}` : "Drop to the 1M / 5M and wait for the trigger.",
    },
  ];
  return scoreOf(gates);
}

// ============================================================
// STEP 6 — DELIVERY (trade math)
// ============================================================
export function computeLisTrade({
  htfBias,
  idmLevel,
  sweepLevel,
  poiHigh,
  poiLow,
  dolPrice,
  ce,
  accountSize = 0,
  riskPercent = 1,
}) {
  const zHigh = num(poiHigh);
  const zLow = num(poiLow);
  const dol = num(dolPrice);
  const idm = num(idmLevel);
  const sweep = num(sweepLevel);

  if (zHigh === null || zLow === null || dol === null) return null;

  const entry = computeCe(zHigh, zLow); // enter at the FVG midpoint (CE)
  if (entry === null) return null;

  const isBuy = htfBias === "bullish";

  // Stop just beyond the inducement (or the sweep wick) — where the trap fails.
  const candidates = [idm, sweep].filter((v) => v !== null);
  let sl;
  if (isBuy) sl = candidates.length ? Math.min(...candidates) : zLow;
  else sl = candidates.length ? Math.max(...candidates) : zHigh;

  const slValid = isBuy ? sl < entry : sl > entry;
  if (!slValid) {
    return { invalid: true, invalidReason: "Stop loss is on the wrong side of entry — re-check the IDM / sweep level." };
  }

  const tp2 = dol; // final target = Draw on Liquidity (opposite end of range)
  const tpValid = isBuy ? tp2 > entry : tp2 < entry;
  if (!tpValid) {
    return { invalid: true, invalidReason: "The DOL is on the wrong side of entry — the draw must be the opposite end of the range." };
  }

  const risk = Math.abs(entry - sl);
  const tp1 = ce !== null ? ce : null; // partial target = 50% CE
  const rr = risk > 0 ? Math.abs(tp2 - entry) / risk : 0;
  const rr1 = tp1 !== null && risk > 0 ? Math.abs(tp1 - entry) / risk : null;

  const trade = {
    direction: isBuy ? "BUY" : "SELL",
    entry,
    sl,
    tp1,
    tp2,
    rr,
    rr1,
    risk,
    invalid: false,
  };

  if (accountSize > 0 && risk > 0) {
    const riskAmount = (accountSize * (riskPercent || 1)) / 100;
    trade.riskAmount = Math.round(riskAmount * 100) / 100;
  }

  return trade;
}

// ============================================================
// FULL EVALUATION — ties the 5 steps together (used by pages)
// ============================================================
export function evaluateLis({
  htfBias,
  session,
  rangeHigh,
  rangeLow,
  currentPrice,
  dolPrice,
  dolLiquidityType,
  erlSwept,
  sweepType,
  sweepLevel,
  idmFormed,
  idmType,
  idmLevel,
  mssConfirmed,
  fvgLeft,
  poiHigh,
  poiLow,
  priceReturnedToPoi,
  ltfTrigger,
  accountSize = 0,
  riskPercent = 1,
}) {
  const map = evaluateMap({ htfBias, rangeHigh, rangeLow, dolPrice });
  const time = evaluateTime({ session });
  const trap = evaluateTrap({ htfBias, erlSwept, sweepType, sweepLevel, idmFormed, idmType, idmLevel, ce: map.ce });
  const confirmation = evaluateConfirmation({ mssConfirmed, fvgLeft });
  const trigger = evaluateTrigger({ poiHigh, poiLow, priceReturnedToPoi, ltfTrigger });

  const isReady = map.ready && time.ready && trap.ready && confirmation.ready && trigger.ready;

  let trade = null;
  if (isReady) {
    trade = computeLisTrade({
      htfBias,
      idmLevel,
      sweepLevel,
      poiHigh,
      poiLow,
      dolPrice,
      ce: map.ce,
      accountSize,
      riskPercent,
    });
  }

  const reasons = [];
  const collect = (name, step) => {
    if (!step.ready) step.gates.filter((g) => !g.pass).forEach((g) => reasons.push(`${name}: ${g.label}`));
  };
  collect("Map", map);
  collect("Time", time);
  collect("Trap", trap);
  collect("Confirmation", confirmation);
  collect("Trigger", trigger);

  return {
    map,
    time,
    trap,
    confirmation,
    trigger,
    trade,
    preEntryReady: isReady && !!trade && !trade.invalid,
    reasons,
    ce: map.ce,
  };
}
