// ============================================================
// FOREX SCANNER BOT — ENGINE
// ============================================================
// Studies every forex pair and reports:
//   • LONG-TERM direction  → from the D1 series
//   • SHORT-TERM direction → from the H1 series
//   • DAY-TRADE setups     → on H4, M15, M5 and M1, each graded through
//     RANGE (high/low + 50% CE) → LIQUIDITY sweep → IDM → MSS → FVG
//     → entry / SL / TP1 (CE) / TP2 (opposite extreme)
//
// A pair "signals" when a day-trade setup produces a valid trade whose
// direction agrees with the D1 and H1 bias. No forecast is guaranteed —
// this is a mechanical, rule-based read of structure and liquidity.
// ============================================================

import { computeCe } from "@/lib/liquidityZoneEngine";
import {
  computeAtr,
  findSwings,
  detectSweep,
  detectIdm,
  detectMss,
  detectFvg,
} from "@/lib/liqBotEngine";

// The forex pairs Headway offers (majors, minors and exotics).
export const FOREX_PAIRS = [
  "AUDCAD", "AUDCHF", "AUDJPY", "AUDNZD", "AUDSGD", "AUDUSD",
  "CADCHF", "CADJPY", "CHFJPY",
  "EURAUD", "EURCAD", "EURCHF", "EURGBP", "EURJPY", "EURNZD", "EURSGD", "EURUSD",
  "GBPAUD", "GBPCAD", "GBPCHF", "GBPJPY", "GBPNZD", "GBPUSD",
  "MXNJPY", "NOKJPY",
  "NZDCAD", "NZDCHF", "NZDJPY", "NZDSGD", "NZDUSD",
  "SGDJPY", "USDBRL",
  "USDCAD", "USDCHF", "USDCNH", "USDDKK", "USDHKD", "USDIDR", "USDJPY",
  "USDMXN", "USDMYR", "USDNGN", "USDNOK", "USDSGD", "USDTHB", "USDZAR",
];

export const BIAS_TF = "D1"; // long-term
export const ST_TF = "H1"; // short-term
export const DAY_TRADE_TFS = ["H4", "M15", "M5", "M1"];
export const SCAN_TFS = [BIAS_TF, ST_TF, ...DAY_TRADE_TFS];

export const SCANNER_MIN_RR = 1.5;
export const SCANNER_MIN_BARS = 30;

// How many candles to pull per timeframe per scan.
export const TF_CANDLES = { D1: 120, H1: 240, H4: 240, M15: 240, M5: 240, M1: 240 };

function round2(v) {
  return v == null || Number.isNaN(v) ? null : Math.round(v * 100) / 100;
}

function clean(arr) {
  return Array.isArray(arr)
    ? arr.filter(
        (c) => c && c.high != null && c.low != null && c.close != null && c.open != null
      )
    : [];
}

function ema(values, period) {
  if (!values.length || values.length < period) return null;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
  }
  return prev;
}

// ============================================================
// DIRECTION — long-term (D1) / short-term (H1) bias
// ============================================================
export function directionOf(candles, swingStrength = 2) {
  const bars = clean(candles);
  if (bars.length < SCANNER_MIN_BARS) {
    return { direction: "unknown", score: 0, detail: "Warming up." };
  }

  const swings = findSwings(bars, swingStrength);
  const highs = swings.highs;
  const lows = swings.lows;
  const lastH = highs[highs.length - 1];
  const prevH = highs[highs.length - 2];
  const lastL = lows[lows.length - 1];
  const prevL = lows[lows.length - 2];

  let structureDir = "ranging";
  if (lastH && prevH && lastL && prevL) {
    if (lastH.price > prevH.price && lastL.price > prevL.price) structureDir = "bullish";
    else if (lastH.price < prevH.price && lastL.price < prevL.price) structureDir = "bearish";
  }

  const closes = bars.map((c) => c.close);
  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  let trendDir = "ranging";
  if (ema20 != null && ema50 != null) {
    if (ema20 > ema50) trendDir = "bullish";
    else if (ema20 < ema50) trendDir = "bearish";
  }

  const rangeHigh = Math.max(...bars.map((c) => c.high));
  const rangeLow = Math.min(...bars.map((c) => c.low));
  const ce = computeCe(rangeHigh, rangeLow);
  const close = bars[bars.length - 1].close;
  let posDir = "ranging";
  if (close > ce) posDir = "bullish";
  else if (close < ce) posDir = "bearish";

  let bull = 0;
  let bear = 0;
  [structureDir, trendDir, posDir].forEach((d) => {
    if (d === "bullish") bull++;
    else if (d === "bearish") bear++;
  });

  let direction = "ranging";
  if (bull > bear) direction = "bullish";
  else if (bear > bull) direction = "bearish";

  const votes = Math.max(bull, bear);
  return {
    direction,
    score: Math.round((votes / 3) * 100),
    structureDir,
    trendDir,
    posDir,
    high: round2(rangeHigh),
    low: round2(rangeLow),
    ce: round2(ce),
    close: round2(close),
  };
}

// ============================================================
// DAY-TRADE SETUP — one timeframe
// ============================================================
export function setupForTF(
  candles,
  tf,
  { accountSize = 0, riskPercent = 1, swingStrength = 2, rangeBars = 20 } = {}
) {
  const bars = clean(candles);
  if (bars.length < SCANNER_MIN_BARS) {
    return { tf, warming: true, bars: bars.length, qualified: false, direction: null };
  }

  const atr = computeAtr(bars, 14);
  const swings = findSwings(bars, swingStrength);
  const win = bars.slice(-rangeBars);
  const rangeHigh = Math.max(...win.map((c) => c.high));
  const rangeLow = Math.min(...win.map((c) => c.low));
  const ce = computeCe(rangeHigh, rangeLow);
  const last = bars[bars.length - 1];
  const price = round2(last.close);

  const sweep = detectSweep(bars, swings);
  const side = sweep ? sweep.side : null;
  const idm = sweep ? detectIdm(swings, sweep) : null;
  const mss = sweep ? detectMss(bars, swings, sweep) : null;
  const fvg = sweep && mss ? detectFvg(bars, mss, side) : null;

  let trade = null;
  if (side && fvg) {
    const rangeSize = rangeHigh - rangeLow;
    const buffer = Math.max(rangeSize * 0.05, atr * 0.2);

    // Entry prefers the inducement price; falls back to the FVG midpoint.
    let entry = idm ? idm.level : null;
    let entrySource = "idm";
    if (entry == null) {
      entry = computeCe(fvg.high, fvg.low);
      entrySource = "fvg";
    }

    const sl =
      side === "bearish"
        ? Math.max(sweep.extreme, fvg.high) + buffer
        : Math.min(sweep.extreme, fvg.low) - buffer;
    const tp1 = ce;
    const tp2 = side === "bearish" ? rangeLow : rangeHigh;

    const valid =
      entry != null &&
      (side === "bearish"
        ? sl > entry && tp2 != null && tp2 < entry
        : sl < entry && tp2 != null && tp2 > entry);

    if (valid) {
      const risk = Math.abs(entry - sl);
      const rr = risk > 0 ? Math.abs(tp2 - entry) / risk : 0;
      const rr1 = tp1 != null && risk > 0 ? Math.abs(tp1 - entry) / risk : null;
      trade = {
        direction: side === "bearish" ? "SELL" : "BUY",
        entry: round2(entry),
        entrySource,
        idm: idm ? idm.level : null,
        sl: round2(sl),
        tp1: round2(tp1),
        tp2: round2(tp2),
        rr: round2(rr),
        rr1: rr1 != null ? round2(rr1) : null,
        risk: round2(risk),
      };
      if (accountSize > 0) {
        trade.riskAmount = round2((accountSize * (riskPercent || 1)) / 100);
      }
    }
  }

  const stages = {
    sweep: !!sweep,
    idm: !!idm,
    mss: !!mss,
    fvg: !!fvg,
  };
  const passed = Object.values(stages).filter(Boolean).length;
  const stageScore = Math.round((passed / 4) * 100);
  const qualified = !!(trade && trade.rr >= SCANNER_MIN_RR);

  return {
    tf,
    warming: false,
    bars: bars.length,
    price,
    atr: round2(atr),
    range: { high: round2(rangeHigh), low: round2(rangeLow), ce: round2(ce) },
    side,
    sweep,
    idm,
    mss,
    fvg,
    stages,
    stageScore,
    trade,
    qualified,
    score: Math.round(stageScore * 0.6 + (qualified ? 40 : 0)),
  };
}

// ============================================================
// ALIGNMENT — does the setup agree with the D1 / H1 bias?
// ============================================================
function alignmentOf(direction, longTerm, shortTerm) {
  if (!direction) return 0;
  const want = direction === "BUY" ? "bullish" : "bearish";
  let n = 0;
  if (longTerm?.direction === want) n++;
  if (shortTerm?.direction === want) n++;
  return n; // 0..2
}

// ============================================================
// SCAN ONE PAIR
// ============================================================
export function scanPair({
  pair,
  candlesByTf,
  accountSize = 0,
  riskPercent = 1,
  swingStrength = 2,
}) {
  const longTerm = directionOf(candlesByTf[BIAS_TF] || [], swingStrength);
  const shortTerm = directionOf(candlesByTf[ST_TF] || [], swingStrength);

  const setups = {};
  for (const tf of DAY_TRADE_TFS) {
    setups[tf] = setupForTF(candlesByTf[tf] || [], tf, {
      accountSize,
      riskPercent,
      swingStrength,
    });
  }

  const withTrade = DAY_TRADE_TFS.map((tf) => setups[tf]).filter((s) => s && s.trade);
  let best = null;
  if (withTrade.length) {
    best = withTrade
      .map((s) => ({
        tf: s.tf,
        direction: s.trade.direction,
        entry: s.trade.entry,
        entrySource: s.trade.entrySource,
        sl: s.trade.sl,
        tp1: s.trade.tp1,
        tp2: s.trade.tp2,
        rr: s.trade.rr,
        alignment: alignmentOf(s.trade.direction, longTerm, shortTerm),
        qualified: s.trade.rr >= SCANNER_MIN_RR,
        stages: s.stages,
        range: s.range,
      }))
      .sort(
        (a, b) =>
          Number(b.qualified) - Number(a.qualified) ||
          b.alignment - a.alignment ||
          b.rr - a.rr
      )[0];
  } else {
    const byStage = DAY_TRADE_TFS.map((tf) => setups[tf])
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)[0];
    best = byStage ? { tf: byStage.tf, direction: null, qualified: false } : null;
  }

  const signal = !!(
    best &&
    best.direction &&
    best.qualified &&
    best.alignment === 2
  );

  const price =
    setups[DAY_TRADE_TFS[0]]?.price ??
    (clean(candlesByTf[ST_TF] || []).slice(-1)[0]?.close ?? null);

  return {
    pair,
    price: round2(price),
    longTerm,
    shortTerm,
    setups,
    best,
    signal,
  };
}

// ============================================================
// RANK — signals first, then alignment, then R:R
// ============================================================
export function rankScan(rows) {
  return [...rows].sort(
    (a, b) =>
      Number(b.signal) - Number(a.signal) ||
      (b.best?.alignment || 0) - (a.best?.alignment || 0) ||
      Number(b.best?.qualified) - Number(a.best?.qualified) ||
      (b.best?.rr || 0) - (a.best?.rr || 0)
  );
}
