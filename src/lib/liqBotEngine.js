// ============================================================
// LIQUIDITY & INDUCEMENT BOT — DETECTOR ENGINE
// ============================================================
// Reads OHLC candles and mechanically detects the L.I.S. sequence:
//   MAP     → dealing range + CE + draw on liquidity (DOL)
//   TIME    → kill-zone filter (UTC)
//   TRAP    → liquidity sweep (ERL) + inducement (IDM)
//   CONFIRM → MSS on displacement + FVG
//   TRIGGER → retrace into the FVG + LTF rejection trigger
//   DELIVER → entry / SL / TP1 / TP2 + RR
//
// Emits a graded verdict and, when every gate passes, a trade signal
// complete with entry, stop loss and take profit levels.
// ============================================================

import { computeCe } from "@/lib/liquidityZoneEngine";

export const BOT_MIN_RR = 2.5;
export const BOT_MIN_CANDLES = 25;

export const BOT_TIMEFRAMES = [
  { key: "M1", label: "M1", granularity: 60 },
  { key: "M5", label: "M5", granularity: 300 },
  { key: "M15", label: "M15", granularity: 900 },
  { key: "M30", label: "M30", granularity: 1800 },
  { key: "H1", label: "H1", granularity: 3600 },
];

// Kill zones expressed in UTC (approx — US DST shifts these by 1h).
const SESSIONS = [
  { key: "asian", label: "Asian (accumulation)", start: 0, end: 7, kz: false },
  { key: "london", label: "London KZ", start: 7, end: 10, kz: true },
  { key: "ny_am", label: "NY AM KZ", start: 12, end: 15, kz: true },
  { key: "ny_pm", label: "NY PM", start: 17, end: 20, kz: false },
];

function r2(v) {
  return v == null || Number.isNaN(v) ? null : Math.round(v * 100) / 100;
}

function scoreOf(gates) {
  const passed = gates.filter((g) => g.pass).length;
  return {
    ready: gates.length > 0 && passed === gates.length,
    gates,
    score: gates.length ? Math.round((passed / gates.length) * 100) : 0,
  };
}

// ============================================================
// ATR
// ============================================================
export function computeAtr(candles, period = 14) {
  if (!Array.isArray(candles) || candles.length < 2) return 0;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    trs.push(
      Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close))
    );
  }
  const n = Math.min(period, trs.length);
  const slice = trs.slice(-n);
  return slice.reduce((a, b) => a + b, 0) / n;
}

// ============================================================
// SESSION / KILL ZONE
// ============================================================
export function sessionForEpoch(epoch) {
  const hour = new Date(epoch * 1000).getUTCHours();
  const s = SESSIONS.find((x) => hour >= x.start && hour < x.end);
  if (s) return { key: s.key, label: s.label, isKz: s.kz, hour };
  return { key: "off", label: "Off-session", isKz: false, hour };
}

// ============================================================
// FRACTAL SWINGS
// ============================================================
export function findSwings(candles, k = 2) {
  const highs = [];
  const lows = [];
  for (let i = k; i < candles.length - k; i++) {
    const h = candles[i].high;
    const l = candles[i].low;
    let isHigh = true;
    let isLow = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (candles[j].high >= h) isHigh = false;
      if (candles[j].low <= l) isLow = false;
    }
    if (isHigh) highs.push({ index: i, price: h, epoch: candles[i].epoch });
    if (isLow) lows.push({ index: i, price: l, epoch: candles[i].epoch });
  }
  return { highs, lows };
}

// ============================================================
// STEP 3a — LIQUIDITY SWEEP (the trap is sprung)
// ============================================================
export function detectSweep(candles, swings, lookback = 15) {
  const start = Math.max(1, candles.length - lookback);

  for (let i = candles.length - 1; i >= start; i--) {
    const c = candles[i];
    const priorHighs = swings.highs.filter((s) => s.index <= i - 2);
    const priorLows = swings.lows.filter((s) => s.index <= i - 2);

    // Buy-side liquidity taken: pierced an old high then closed back below it.
    const bsl = priorHighs
      .filter((s) => c.high > s.price && c.close < s.price)
      .sort((a, b) => b.price - a.price)[0];
    if (bsl) {
      return { index: i, type: "bsl", side: "bearish", levelSwept: r2(bsl.price), extreme: r2(c.high) };
    }

    // Sell-side liquidity taken: pierced an old low then closed back above it.
    const ssl = priorLows
      .filter((s) => c.low < s.price && c.close > s.price)
      .sort((a, b) => a.price - b.price)[0];
    if (ssl) {
      return { index: i, type: "ssl", side: "bullish", levelSwept: r2(ssl.price), extreme: r2(c.low) };
    }
  }
  return null;
}

// ============================================================
// STEP 3b — INDUCEMENT (the bait)
// ============================================================
export function detectIdm(swings, sweep) {
  const s = sweep.index;
  if (sweep.side === "bearish") {
    const highs = swings.highs.filter((x) => x.index <= s - 2);
    const idm = highs[highs.length - 1];
    return idm ? { level: r2(idm.price), type: "ridm", index: idm.index } : null;
  }
  const lows = swings.lows.filter((x) => x.index <= s - 2);
  const idm = lows[lows.length - 1];
  return idm ? { level: r2(idm.price), type: "sidm", index: idm.index } : null;
}

// ============================================================
// STEP 4a — MSS (market structure shift on displacement)
// ============================================================
export function detectMss(candles, swings, sweep) {
  const s = sweep.index;
  if (sweep.side === "bearish") {
    const lows = swings.lows.filter((x) => x.index < s);
    if (!lows.length) return null;
    const ref = lows[lows.length - 1];
    for (let i = s + 1; i < candles.length; i++) {
      if (candles[i].close < ref.price) return { index: i, refLevel: r2(ref.price) };
    }
  } else {
    const highs = swings.highs.filter((x) => x.index < s);
    if (!highs.length) return null;
    const ref = highs[highs.length - 1];
    for (let i = s + 1; i < candles.length; i++) {
      if (candles[i].close > ref.price) return { index: i, refLevel: r2(ref.price) };
    }
  }
  return null;
}

// ============================================================
// STEP 4b — FAIR VALUE GAP (the institutional footprint)
// ============================================================
export function detectFvg(candles, mss, side) {
  const candidates = [];
  const from = Math.max(2, mss.index - 2);
  const to = Math.min(candles.length - 1, mss.index + 1);

  for (let i = from; i <= to; i++) {
    const c1 = candles[i - 2];
    const c3 = candles[i];
    if (side === "bearish" && c1.low > c3.high) {
      candidates.push({ high: r2(c1.low), low: r2(c3.high), at: i });
    }
    if (side === "bullish" && c1.high < c3.low) {
      candidates.push({ high: r2(c3.low), low: r2(c1.high), at: i });
    }
  }
  return candidates.length ? candidates[candidates.length - 1] : null;
}

// ============================================================
// STEP 5 — RETRACE + LTF REJECTION TRIGGER
// ============================================================
function checkTrigger(candles, fvg, side, fromIndex) {
  let returned = false;
  let rejected = false;

  for (let i = fromIndex + 1; i < candles.length; i++) {
    const c = candles[i];
    if (side === "bearish") {
      if (c.high >= fvg.low) returned = true;
      if (returned && c.close < fvg.low) rejected = true;
    } else {
      if (c.low <= fvg.high) returned = true;
      if (returned && c.close > fvg.high) rejected = true;
    }
    if (rejected) break;
  }

  return { returned, rejected };
}

// ============================================================
// FULL EVALUATION
// ============================================================
export function evaluateLiquidityBot({
  candles,
  accountSize = 0,
  riskPercent = 1,
  swingStrength = 2,
}) {
  const bars = Array.isArray(candles)
    ? candles.filter(
        (c) => c && c.high != null && c.low != null && c.close != null && c.open != null
      )
    : [];
  const last = bars[bars.length - 1] || null;

  if (bars.length < BOT_MIN_CANDLES) {
    return {
      warming: true,
      ready: false,
      bars: bars.length,
      need: BOT_MIN_CANDLES,
      price: last ? r2(last.close) : null,
      session: last ? sessionForEpoch(last.epoch) : null,
      reasons: [`Warming up — need ${BOT_MIN_CANDLES} candles (have ${bars.length}).`],
    };
  }

  const atr = computeAtr(bars, 14);
  const swings = findSwings(bars, swingStrength);
  const rangeHigh = r2(Math.max(...bars.map((c) => c.high)));
  const rangeLow = r2(Math.min(...bars.map((c) => c.low)));
  const ce = computeCe(rangeHigh, rangeLow);
  const price = r2(last.close);
  const session = sessionForEpoch(last.epoch);

  const sweep = detectSweep(bars, swings);
  const side = sweep ? sweep.side : null;
  const idm = sweep ? detectIdm(swings, sweep) : null;
  const mss = sweep ? detectMss(bars, swings, sweep) : null;
  const fvg = sweep && mss ? detectFvg(bars, mss, side) : null;
  const trigger = fvg
    ? checkTrigger(bars, fvg, side, Math.max(mss.index, fvg.at))
    : { returned: false, rejected: false };

  // ---- MAP ----
  const map = scoreOf([
    {
      key: "bias",
      label: "Directional bias (from the sweep side)",
      pass: !!side,
      detail: side ? `Bias: ${side.toUpperCase()}` : "No sweep yet — bias undecided.",
    },
    {
      key: "range",
      label: "Dealing range marked (High / Low + 50% CE)",
      pass: rangeHigh != null && rangeLow != null && rangeHigh > rangeLow,
      detail: `Range ${rangeLow} – ${rangeHigh} · CE ${ce}`,
    },
    {
      key: "dol",
      label: "Draw on liquidity (DOL) identified",
      pass: side != null,
      detail:
        side === "bearish"
          ? `DOL: ${rangeLow} (sell-side)`
          : side === "bullish"
          ? `DOL: ${rangeHigh} (buy-side)`
          : "Needs a bias first.",
    },
  ]);

  // ---- TIME ----
  const time = scoreOf([
    {
      key: "kz",
      label: "Inside a kill zone (London / NY AM)",
      pass: session.isKz,
      detail: `${session.label} · ${String(session.hour).padStart(2, "0")}:00 UTC`,
    },
  ]);

  // ---- TRAP ----
  const wantType = side === "bearish" ? "ridm" : "sidm";
  const wantZone = side === "bearish" ? "Premium" : "Discount";
  let zoneOk = false;
  if (idm && ce != null && side) zoneOk = side === "bearish" ? idm.level > ce : idm.level < ce;

  const trap = scoreOf([
    {
      key: "sweep",
      label: "Liquidity (ERL) swept — the trap is sprung",
      pass: !!sweep,
      detail: sweep
        ? `${sweep.type.toUpperCase()} swept at ${sweep.extreme}`
        : "Price has not swept external liquidity yet.",
    },
    {
      key: "sweep_side",
      label: "Sweep is the opposing liquidity",
      pass: !!sweep,
      detail: sweep
        ? sweep.type === "bsl"
          ? "Buy-side taken → expect a move DOWN."
          : "Sell-side taken → expect a move UP."
        : "—",
    },
    {
      key: "idm",
      label: "Inducement (IDM) formed",
      pass: !!idm,
      detail: idm ? `IDM ${idm.type.toUpperCase()} at ${idm.level}` : "No inducement found — no trade.",
    },
    {
      key: "idm_type",
      label: "IDM is the correct type for the direction",
      pass: !!idm && idm.type === wantType,
      detail: idm
        ? `${idm.type.toUpperCase()}${idm.type === wantType ? " ✓" : ` — expected ${wantType.toUpperCase()}`}`
        : "—",
    },
    {
      key: "idm_zone",
      label: `IDM in the correct zone (${wantZone})`,
      pass: zoneOk,
      detail: idm
        ? zoneOk
          ? `IDM sits in the ${wantZone.toLowerCase()} — correct.`
          : "IDM is in the WRONG zone — abort."
        : "—",
    },
  ]);

  // ---- CONFIRM ----
  const confirmation = scoreOf([
    {
      key: "mss",
      label: "MSS — structure broken on displacement",
      pass: !!mss,
      detail: mss ? `Structure broken at ${mss.refLevel}` : "Waiting for the displacement break.",
    },
    {
      key: "fvg",
      label: "MSS left a Fair Value Gap (FVG)",
      pass: !!fvg,
      detail: fvg ? `FVG ${fvg.low} – ${fvg.high}` : "No FVG — no trade.",
    },
  ]);

  // ---- TRIGGER ----
  const triggerStep = scoreOf([
    {
      key: "poi",
      label: "POI marked (the MSS Fair Value Gap)",
      pass: !!fvg,
      detail: fvg ? `FVG ${fvg.low} – ${fvg.high}` : "Mark the FVG left by the MSS.",
    },
    {
      key: "retrace",
      label: "Price pulled back into the FVG",
      pass: trigger.returned,
      detail: trigger.returned ? "Retrace into the POI — good." : "Never enter at the break — wait for the pullback.",
    },
    {
      key: "ltf",
      label: "LTF rejection trigger fired",
      pass: trigger.rejected,
      detail: trigger.rejected
        ? "Rejection confirmed at the POI."
        : "Waiting for the rejection candle at the POI.",
    },
  ]);

  // ---- DELIVER ----
  let trade = null;
  if (side && fvg) {
    const entry = computeCe(fvg.high, fvg.low);

    const slCandidatesBear = [sweep.extreme, idm ? idm.level : null, fvg.high].filter(
      (v) => v != null && Number.isFinite(v)
    );
    const slCandidatesBull = [sweep.extreme, idm ? idm.level : null, fvg.low].filter(
      (v) => v != null && Number.isFinite(v)
    );

    const sl = side === "bearish" ? Math.max(...slCandidatesBear) : Math.min(...slCandidatesBull);
    const tp1 = ce;
    const tp2 = side === "bearish" ? rangeLow : rangeHigh;

    const valid =
      entry != null &&
      (side === "bearish"
        ? sl > entry && tp2 != null && tp2 < entry
        : sl < entry && tp2 != null && tp2 > entry);

    if (!valid) {
      trade = {
        invalid: true,
        invalidReason: "Stop or target is on the wrong side of entry — re-check the IDM / sweep / DOL.",
      };
    } else {
      const risk = Math.abs(entry - sl);
      const rr = risk > 0 ? Math.abs(tp2 - entry) / risk : 0;
      const rr1 = tp1 != null && risk > 0 ? Math.abs(tp1 - entry) / risk : null;

      trade = {
        direction: side === "bearish" ? "SELL" : "BUY",
        entry: r2(entry),
        sl: r2(sl),
        tp1: r2(tp1),
        tp2: r2(tp2),
        rr: Math.round(rr * 100) / 100,
        rr1: rr1 != null ? Math.round(rr1 * 100) / 100 : null,
        risk: r2(risk),
        invalid: false,
      };

      if (accountSize > 0) {
        trade.riskAmount = Math.round(((accountSize * (riskPercent || 1)) / 100) * 100) / 100;
      }
    }
  }

  const deliverPass = !!trade && !trade.invalid && trade.rr >= BOT_MIN_RR;
  const deliver = scoreOf([
    {
      key: "rr",
      label: `Reward:risk ≥ ${BOT_MIN_RR}:1 to the DOL`,
      pass: deliverPass,
      detail: trade && !trade.invalid ? `R:R = 1:${trade.rr}` : "No valid trade yet.",
    },
  ]);

  const preEntryReady =
    map.ready && time.ready && trap.ready && confirmation.ready && triggerStep.ready && deliverPass;

  const reasons = [];
  [
    [map, "Map"],
    [time, "Time"],
    [trap, "Trap"],
    [confirmation, "Confirm"],
    [triggerStep, "Trigger"],
    [deliver, "Deliver"],
  ].forEach(([step, name]) => {
    if (!step.ready) {
      step.gates.filter((g) => !g.pass).forEach((g) => reasons.push(`${name}: ${g.label}`));
    }
  });

  const signalKey =
    preEntryReady && trade
      ? `${trade.direction}-${trade.entry}-${trade.sl}-${trade.tp2}-${last.epoch}`
      : null;

  return {
    warming: false,
    ready: preEntryReady,
    bars: bars.length,
    price,
    atr: r2(atr),
    session,
    rangeHigh,
    rangeLow,
    ce,
    dol: side === "bearish" ? rangeLow : side === "bullish" ? rangeHigh : null,
    side,
    sweep,
    idm,
    mss,
    fvg,
    steps: { map, time, trap, confirmation, trigger: triggerStep, deliver },
    trade,
    preEntryReady,
    reasons,
    signalKey,
  };
}
