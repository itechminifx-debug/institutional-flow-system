// ============================================================
// CRT (CANDLE RANGE THEORY) BOT — DETECTOR ENGINE
// ============================================================
// Auto-detects the classic CRT sequence from a higher-timeframe
// range and a lower-timeframe entry series:
//
//   RANGE        → H4 candle range (High / Low + 50% equilibrium)
//   MANIPULATION → M15 sweep of the range extreme + inducement (IDM)
//   STRUCTURE    → M15 MSS on displacement + the FVG it leaves
//   ENTRY        → retrace into the POI → enter on the IDM price
//   DELIVER      → entry / SL / TP1 (equilibrium) / TP2 (opposite extreme)
// ============================================================

import { computeCe } from "@/lib/liquidityZoneEngine";
import { computeAtr, findSwings, sessionForEpoch } from "@/lib/liqBotEngine";

export const CRT_BOT_MIN_RR = 2.0;
export const CRT_BOT_MIN_HTF = 8;
export const CRT_BOT_MIN_LTF = 30;

// Fixed pairing for this bot: 4H range, 15M entry.
export const CRT_RANGE_TF = "H4";
export const CRT_ENTRY_TF = "M15";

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
// RANGE — the CRT range from the higher timeframe
// ============================================================
function crtRangeFromHtf(htf, count = 1) {
  const closed = htf.slice(0, Math.max(0, htf.length - 1));
  if (closed.length < count) return null;
  const group = closed.slice(-count);
  const high = Math.max(...group.map((c) => c.high));
  const low = Math.min(...group.map((c) => c.low));
  if (!(high > low)) return null;
  const last = group[group.length - 1];
  const htfSec =
    htf.length >= 2 ? htf[htf.length - 1].epoch - htf[htf.length - 2].epoch : 14400;
  return {
    high: r2(high),
    low: r2(low),
    ce: computeCe(high, low),
    at: last.epoch,
    endEpoch: last.epoch + htfSec,
    count,
  };
}

// ============================================================
// MANIPULATION — M15 sweep of a range extreme
// ============================================================
function detectCrtSweep(ltf, range, lookback = 24) {
  const start = Math.max(1, ltf.length - lookback);
  for (let i = ltf.length - 1; i >= start; i--) {
    const c = ltf[i];
    if (c.epoch < range.endEpoch) continue; // must be after the range candle

    // Took buy-side (above CRT high) then closed back inside → bearish.
    if (c.high > range.high && c.close < range.high) {
      return {
        index: i,
        side: "bearish",
        type: "bsl",
        level: range.high,
        extreme: r2(c.high),
        epoch: c.epoch,
      };
    }
    // Took sell-side (below CRT low) then closed back inside → bullish.
    if (c.low < range.low && c.close > range.low) {
      return {
        index: i,
        side: "bullish",
        type: "ssl",
        level: range.low,
        extreme: r2(c.low),
        epoch: c.epoch,
      };
    }
  }
  return null;
}

// ============================================================
// STRUCTURE — MSS on displacement + the FVG it leaves
// ============================================================
function detectMss(ltf, swings, sweep) {
  const s = sweep.index;
  if (sweep.side === "bearish") {
    const lows = swings.lows.filter((x) => x.index < s);
    if (!lows.length) return null;
    const ref = lows[lows.length - 1];
    for (let i = s + 1; i < ltf.length; i++) {
      if (ltf[i].close < ref.price) return { index: i, refLevel: r2(ref.price) };
    }
  } else {
    const highs = swings.highs.filter((x) => x.index < s);
    if (!highs.length) return null;
    const ref = highs[highs.length - 1];
    for (let i = s + 1; i < ltf.length; i++) {
      if (ltf[i].close > ref.price) return { index: i, refLevel: r2(ref.price) };
    }
  }
  return null;
}

function detectFvg(ltf, mss, side) {
  const candidates = [];
  const from = Math.max(2, mss.index - 2);
  const to = Math.min(ltf.length - 1, mss.index + 1);
  for (let i = from; i <= to; i++) {
    const c1 = ltf[i - 2];
    const c3 = ltf[i];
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
// INDUCEMENT (IDM) — FIXED LOGIC
// ============================================================
// The inducement is the internal swing high/low that forms 
// AFTER the sweep and BEFORE the MSS (the trap).
function detectIdm(swings, sweep, mss) {
  const s = sweep.index;
  const end = mss ? mss.index : 999999; 

  if (sweep.side === "bearish") {
    // Look for swing highs that formed AFTER the sweep, but BEFORE the MSS
    const highs = swings.highs.filter((x) => x.index > s && x.index <= end);
    
    // If we have a valid swing high in this window, grab it. 
    // If not (e.g., price is currently forming the MSS), grab the most recent high.
    const idm = highs.length > 0 ? highs[highs.length - 1] : swings.highs[swings.highs.length - 1];
    
    return idm ? { level: r2(idm.price), type: "ridm", index: idm.index } : null;
  }
  
  // Do the same for bullish
  const lows = swings.lows.filter((x) => x.index > s && x.index <= end);
  const idm = lows.length > 0 ? lows[0] : swings.lows[swings.lows.length - 1];
  
  return idm ? { level: r2(idm.price), type: "sidm", index: idm.index } : null;
}

// ============================================================
// TRIGGER — Retracement into POI
// ============================================================
function checkTrigger(ltf, fvg, idm, side, fromIndex) {
  let returned = false;
  let rejected = false;
  
  // The trigger zone is the FVG or the IDM, whichever we hit first
  const targetZoneHigh = side === "bearish" ? fvg.low : fvg.high;
  
  for (let i = fromIndex + 1; i < ltf.length; i++) {
    const c = ltf[i];
    if (side === "bearish") {
      if (c.high >= targetZoneHigh) returned = true;
      if (returned && c.close < targetZoneHigh) rejected = true;
    } else {
      if (c.low <= targetZoneHigh) returned = true;
      if (returned && c.close > targetZoneHigh) rejected = true;
    }
    if (rejected) break;
  }
  return { returned, rejected };
}

// ============================================================
// FULL EVALUATION
// ============================================================
export function evaluateCrtBot({
  htfCandles,
  ltfCandles,
  accountSize = 0,
  riskPercent = 1,
  swingStrength = 2,
  rangeCandles = 1,
}) {
  const clean = (arr) =>
    Array.isArray(arr)
      ? arr.filter(
          (c) => c && c.high != null && c.low != null && c.close != null && c.open != null
        )
      : [];

  const htf = clean(htfCandles);
  const ltf = clean(ltfCandles);

  if (htf.length < CRT_BOT_MIN_HTF || ltf.length < CRT_BOT_MIN_LTF) {
    return {
      warming: true,
      ready: false,
      htfBars: htf.length,
      ltfBars: ltf.length,
      need: { htf: CRT_BOT_MIN_HTF, ltf: CRT_BOT_MIN_LTF },
      price: ltf.length ? r2(ltf[ltf.length - 1].close) : null,
      session: ltf.length ? sessionForEpoch(ltf[ltf.length - 1].epoch) : null,
      reasons: [
        `Warming up — H4 ${htf.length}/${CRT_BOT_MIN_HTF}, M15 ${ltf.length}/${CRT_BOT_MIN_LTF}.`,
      ],
    };
  }

  const atr = computeAtr(ltf, 14);
  const swings = findSwings(ltf, swingStrength);
  const price = r2(ltf[ltf.length - 1].close);
  const session = sessionForEpoch(ltf[ltf.length - 1].epoch);

  const range = crtRangeFromHtf(htf, rangeCandles);
  const sweep = range ? detectCrtSweep(ltf, range) : null;
  const side = sweep ? sweep.side : null;
  
  // 1. Find MSS first
  const mss = sweep ? detectMss(ltf, swings, sweep) : null;
  
  // 2. Use MSS to bound the IDM search
  const idm = sweep ? detectIdm(swings, sweep, mss) : null;
  
  const fvg = sweep && mss ? detectFvg(ltf, mss, side) : null;
  
  const trigger = fvg
    ? checkTrigger(ltf, fvg, idm, side, Math.max(mss.index, fvg.at))
    : { returned: false, rejected: false };

  // ---- RANGE ----
  const rangeStep = scoreOf([
    {
      key: "range",
      label: `CRT range defined on ${CRT_RANGE_TF}`,
      pass: !!range,
      detail: range
        ? `${range.low} – ${range.high} · EQ ${range.ce}`
        : `Need a closed ${CRT_RANGE_TF} range candle.`,
    },
  ]);

  // ---- MANIPULATION ----
  const manipulation = scoreOf([
    {
      key: "sweep",
      label: `Liquidity swept on ${CRT_ENTRY_TF}`,
      pass: !!sweep,
      detail: sweep
        ? `${sweep.type.toUpperCase()} taken at ${sweep.extreme} (level ${sweep.level})`
        : `No sweep of the ${CRT_RANGE_TF} extreme yet.`,
    },
    {
      key: "sweep_side",
      label: "Manipulation side sets the bias",
      pass: !!sweep,
      detail: sweep
        ? sweep.type === "bsl"
          ? "Buy-side swept → expect delivery DOWN."
          : "Sell-side swept → expect delivery UP."
        : "—",
    },
    {
      key: "idm",
      label: "Inducement (IDM) price identified",
      pass: !!idm,
      detail: idm ? `IDM ${idm.type.toUpperCase()} at ${idm.level}` : "No inducement swing found.",
    },
  ]);

  // ---- STRUCTURE ----
  const structure = scoreOf([
    {
      key: "mss",
      label: `MSS on ${CRT_ENTRY_TF} displacement`,
      pass: !!mss,
      detail: mss ? `Structure broken at ${mss.refLevel}` : "Waiting for the displacement break.",
    },
    {
      key: "fvg",
      label: "MSS left a Fair Value Gap (POI)",
      pass: !!fvg,
      detail: fvg ? `FVG ${fvg.low} – ${fvg.high}` : "No FVG — no trade.",
    },
  ]);

  // ---- ENTRY ----
  const entryStep = scoreOf([
    {
      key: "poi",
      label: "POI marked (MSS Fair Value Gap)",
      pass: !!fvg,
      detail: fvg ? `FVG ${fvg.low} – ${fvg.high}` : "Mark the FVG left by the MSS.",
    },
    {
      key: "retrace",
      label: "Price pulled back into the POI / IDM",
      pass: trigger.returned,
      detail: trigger.returned ? "Retrace into the POI — good." : "Wait for the pullback — never enter at the break.",
    },
    {
      key: "ltf",
      label: "LTF rejection fired at the POI",
      pass: trigger.rejected,
      detail: trigger.rejected ? "Rejection confirmed." : "Waiting for the rejection candle.",
    },
  ]);

  // ---- DELIVER ----
  let trade = null;
  if (range && side && fvg) {
    const rangeSize = range.high - range.low;
    const buffer = Math.max(rangeSize * 0.05, atr * 0.2);

    // Entry prefers the inducement price; falls back to the FVG midpoint.
    let entry = idm ? idm.level : null;
    let entrySource = "idm";
    const fvgMid = computeCe(fvg.high, fvg.low);
    if (entry == null) {
      entry = fvgMid;
      entrySource = "fvg";
    }

    let sl;
    if (side === "bearish") {
      sl = Math.max(sweep.extreme, fvg.high) + buffer;
    } else {
      sl = Math.min(sweep.extreme, fvg.low) - buffer;
    }

    const tp1 = range.ce;
    const tp2 = side === "bearish" ? range.low : range.high;

    const valid =
      entry != null &&
      (side === "bearish"
        ? sl > entry && tp2 != null && tp2 < entry
        : sl < entry && tp2 != null && tp2 > entry);

    if (!valid) {
      trade = {
        invalid: true,
        invalidReason: "Stop or target landed on the wrong side of the entry — re-check the range / sweep / IDM.",
      };
    } else {
      const risk = Math.abs(entry - sl);
      const rr = risk > 0 ? Math.abs(tp2 - entry) / risk : 0;
      const rr1 = tp1 != null && risk > 0 ? Math.abs(tp1 - entry) / risk : null;

      trade = {
        direction: side === "bearish" ? "SELL" : "BUY",
        entry: r2(entry),
        entrySource,
        idm: idm ? idm.level : null,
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

  const deliverPass = !!trade && !trade.invalid && trade.rr >= CRT_BOT_MIN_RR;
  const deliver = scoreOf([
    {
      key: "rr",
      label: `Reward:risk ≥ ${CRT_BOT_MIN_RR}:1 to the opposite extreme`,
      pass: deliverPass,
      detail: trade && !trade.invalid ? `R:R = 1:${trade.rr}` : "No valid trade yet.",
    },
  ]);

  const preEntryReady =
    rangeStep.ready &&
    manipulation.ready &&
    structure.ready &&
    entryStep.ready &&
    deliverPass;

  const reasons = [];
  [
    [rangeStep, "Range"],
    [manipulation, "Manipulation"],
    [structure, "Structure"],
    [entryStep, "Entry"],
    [deliver, "Deliver"],
  ].forEach(([step, name]) => {
    if (!step.ready) {
      step.gates.filter((g) => !g.pass).forEach((g) => reasons.push(`${name}: ${g.label}`));
    }
  });

  const signalKey =
    preEntryReady && trade
      ? `${trade.direction}-${trade.entry}-${trade.sl}-${trade.tp2}-${ltf[ltf.length - 1].epoch}`
      : null;

  return {
    warming: false,
    ready: preEntryReady,
    htfBars: htf.length,
    ltfBars: ltf.length,
    price,
    atr: r2(atr),
    session,
    range,
    side,
    sweep,
    idm,
    mss,
    fvg,
    steps: { range: rangeStep, manipulation, structure, entry: entryStep, deliver },
    trade,
    preEntryReady,
    reasons,
    signalKey,
  };
}
