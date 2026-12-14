// ============================================================
// APEX LIS ENGINE — UNIFIED (Mode Selector)
// Modes: "range" | "liquidity" | "dol"
// ============================================================

function getSession(epoch) {
  const hour = new Date(epoch * 1000).getUTCHours();
  const isLondon = hour >= 7 && hour < 10;
  const isNY = hour >= 12 && hour < 15;
  return {
    hour,
    isLondon,
    isNY,
    isKillzone: isLondon || isNY,
    label: isLondon ? "London KZ" : isNY ? "NY AM KZ" : "Off-Session",
  };
}

function findSwings(candles, k = 2) {
  const highs = [];
  const lows = [];
  if (!Array.isArray(candles) || candles.length < k * 2 + 1) return { highs, lows };
  for (let i = k; i < candles.length - k; i++) {
    const cur = candles[i];
    if (!cur || cur.high == null || cur.low == null) continue;
    let isHigh = true, isLow = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      const other = candles[j];
      if (!other) continue;
      if (other.high >= cur.high) isHigh = false;
      if (other.low <= cur.low) isLow = false;
    }
    if (isHigh) highs.push({ index: i, price: cur.high, epoch: cur.epoch });
    if (isLow) lows.push({ index: i, price: cur.low, epoch: cur.epoch });
  }
  return { highs, lows };
}

function buildLiquidityMap(ltfSwings, ltf, currentPrice) {
  const pools = [];

  ltfSwings.highs.forEach((h) => {
    let swept = false, sweptAt = null;
    for (let i = h.index + 2; i < ltf.length; i++) {
      if (ltf[i].high > h.price && ltf[i].close < h.price) {
        swept = true;
        sweptAt = ltf[i].epoch;
        break;
      }
    }
    pools.push({ type: "BSL", level: h.price, index: h.index, epoch: h.epoch, swept, sweptAt, distance: currentPrice != null ? currentPrice - h.price : null });
  });

  ltfSwings.lows.forEach((l) => {
    let swept = false, sweptAt = null;
    for (let i = l.index + 2; i < ltf.length; i++) {
      if (ltf[i].low < l.price && ltf[i].close > l.price) {
        swept = true;
        sweptAt = ltf[i].epoch;
        break;
      }
    }
    pools.push({ type: "SSL", level: l.price, index: l.index, epoch: l.epoch, swept, sweptAt, distance: currentPrice != null ? l.price - currentPrice : null });
  });

  const bsl = pools.filter((p) => p.type === "BSL").sort((a, b) => a.level - b.level);
  const ssl = pools.filter((p) => p.type === "SSL").sort((a, b) => b.level - a.level);
  return { bsl, ssl };
}

export function evaluateApexLis({ htfCandles, ltfCandles, rangeCandles = 1, mode = "liquidity" }) {
  const htf = (htfCandles || []).filter((c) => c && c.high != null && c.low != null && c.close != null);
  const ltf = (ltfCandles || []).filter((c) => c && c.high != null && c.low != null && c.close != null);

  if (htf.length < 20 || ltf.length < 50) {
    return { warming: true, reason: "Warming up: Need more HTF and LTF candles." };
  }

  const last = ltf[ltf.length - 1];
  const currentPrice = last.close;
  const session = getSession(last.epoch || Math.floor(Date.now() / 1000));

  // Range
  const closedHtf = htf.slice(0, htf.length - 1);
  const group = closedHtf.slice(-rangeCandles);
  if (group.length < rangeCandles) {
    return { warming: true, reason: "Not enough closed HTF candles for this range." };
  }
  const rangeHigh = Math.max(...group.map((c) => c.high));
  const rangeLow = Math.min(...group.map((c) => c.low));
  const ce = (rangeHigh + rangeLow) / 2;
  const inPremium = currentPrice > ce;
  const inDiscount = currentPrice < ce;

  // Bias
  const htfSwings = findSwings(htf, 2);
  let bias = "NEUTRAL";
  if (htfSwings.highs.length >= 2 && htfSwings.lows.length >= 2) {
    const lastH = htfSwings.highs[htfSwings.highs.length - 1].price;
    const prevH = htfSwings.highs[htfSwings.highs.length - 2].price;
    const lastL = htfSwings.lows[htfSwings.lows.length - 1].price;
    const prevL = htfSwings.lows[htfSwings.lows.length - 2].price;
    if (lastH > prevH && lastL > prevL) bias = "BULLISH";
    else if (lastH < prevH && lastL < prevL) bias = "BEARISH";
  }

  // Liquidity map
  const ltfSwings = findSwings(ltf, 2);
  const liquidityMap = buildLiquidityMap(ltfSwings, ltf, currentPrice);

  // DOL — nearest untapped pool in bias direction
  let dol = null;
  if (bias === "BULLISH") {
    const untapped = liquidityMap.bsl.filter((p) => !p.swept && p.level > currentPrice);
    if (untapped.length) dol = { ...untapped[0], type: "BSL", direction: "long" };
    else if (liquidityMap.bsl.length) dol = { ...liquidityMap.bsl[liquidityMap.bsl.length - 1], type: "BSL", direction: "long" };
  } else if (bias === "BEARISH") {
    const untapped = liquidityMap.ssl.filter((p) => !p.swept && p.level < currentPrice);
    if (untapped.length) dol = { ...untapped[0], type: "SSL", direction: "short" };
    else if (liquidityMap.ssl.length) dol = { ...liquidityMap.ssl[liquidityMap.ssl.length - 1], type: "SSL", direction: "short" };
  }

  // Mode routing
  let targetLevel = null;
  let targetType = null;

  if (mode === "range") {
    if (!inPremium && !inDiscount) {
      return { warming: false, ready: false, state: "WAITING_FOR_RANGE", reason: "Price is inside the range. Waiting for range sweep.", rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, liquidityMap, dol, session, rangeCandles, mode };
    }
    targetLevel = inPremium ? rangeHigh : rangeLow;
    targetType = inPremium ? "BSL" : "SSL";
  } else if (mode === "dol") {
    if (!dol) {
      return { warming: false, ready: false, state: "NO_DOL", reason: "No DOL identified in the bias direction.", rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, liquidityMap, session, rangeCandles, mode };
    }
    targetLevel = dol.level;
    targetType = dol.type;
  } else { // liquidity
    if (!dol) {
      return { warming: false, ready: false, state: "NO_DOL", reason: "No DOL identified in the bias direction.", rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, liquidityMap, session, rangeCandles, mode };
    }
    targetLevel = dol.level;
    targetType = dol.type;
  }

  // Find sweep of the target
  let sweep = null;
  for (let i = ltf.length - 2; i > ltf.length - 40 && i > 1; i--) {
    const c = ltf[i];
    if (!c) continue;
    if (targetType === "BSL" && c.high > targetLevel && c.close < targetLevel) {
      sweep = { index: i, side: "bearish", extreme: c.high, level: targetLevel, confirmedAt: c.epoch, type: "BSL" };
      break;
    }
    if (targetType === "SSL" && c.low < targetLevel && c.close > targetLevel) {
      sweep = { index: i, side: "bullish", extreme: c.low, level: targetLevel, confirmedAt: c.epoch, type: "SSL" };
      break;
    }
  }

  if (!sweep) {
    return {
      warming: false, ready: false, state: mode === "range" ? "WAITING_FOR_RANGE_SWEEP" : "WAITING_FOR_DOL_SWEEP",
      reason: mode === "range"
        ? `Waiting for M15 sweep of range ${targetType} @ ${targetLevel}.`
        : `Waiting for M15 sweep of DOL (${targetType} @ ${targetLevel}).`,
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, dol, liquidityMap, session, rangeCandles, mode,
    };
  }

  // IDM
  let idm = null;
  if (sweep.side === "bearish") {
    for (let i = ltf.length - 2; i > sweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.high > a.high && b.high > c.high && b.high > ce) { idm = { level: b.high, index: i, type: "RIDM" }; break; }
    }
  } else {
    for (let i = ltf.length - 2; i > sweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.low < a.low && b.low < c.low && b.low < ce) { idm = { level: b.low, index: i, type: "SIDM" }; break; }
    }
  }

  if (!idm) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_IDM",
      reason: "Sweep confirmed. Waiting for IDM in the correct zone.",
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, dol, sweep, liquidityMap, session, rangeCandles, mode,
    };
  }

  // MSS + FVG
  let mss = null, fvg = null;
  if (sweep.side === "bearish") {
    const lowsBefore = ltfSwings.lows.filter((l) => l.index < sweep.index && l.index > sweep.index - 20);
    const refLow = lowsBefore.length ? lowsBefore[lowsBefore.length - 1].price : rangeLow;
    for (let i = sweep.index + 1; i < ltf.length; i++) {
      if (ltf[i] && ltf[i].close < refLow) {
        mss = { index: i, level: refLow };
        for (let j = i; j < Math.min(i + 5, ltf.length); j++) {
          if (j >= 2 && ltf[j] && ltf[j - 2] && ltf[j - 2].low > ltf[j].high) { fvg = { high: ltf[j - 2].low, low: ltf[j].high }; break; }
        }
        break;
      }
    }
  } else {
    const highsBefore = ltfSwings.highs.filter((h) => h.index < sweep.index && h.index > sweep.index - 20);
    const refHigh = highsBefore.length ? highsBefore[highsBefore.length - 1].price : rangeHigh;
    for (let i = sweep.index + 1; i < ltf.length; i++) {
      if (ltf[i] && ltf[i].close > refHigh) {
        mss = { index: i, level: refHigh };
        for (let j = i; j < Math.min(i + 5, ltf.length); j++) {
          if (j >= 2 && ltf[j] && ltf[j - 2] && ltf[j - 2].high < ltf[j].low) { fvg = { high: ltf[j].low, low: ltf[j - 2].high }; break; }
        }
        break;
      }
    }
  }

  if (!mss || !fvg) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_MSS",
      reason: "IDM found. Waiting for MSS with displacement FVG.",
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, dol, sweep, idm, liquidityMap, session, rangeCandles, mode,
    };
  }

  const pullbackHit = sweep.side === "bearish" ? currentPrice >= fvg.low : currentPrice <= fvg.high;
  if (!pullbackHit) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_PULLBACK",
      reason: `MSS + FVG confirmed. Waiting for pullback into FVG (${fvg.low} - ${fvg.high}).`,
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, dol, sweep, idm, mss, fvg, liquidityMap, session, rangeCandles, mode,
    };
  }

  // Signal
  const rangeSize = rangeHigh - rangeLow;
  const buffer = rangeSize * 0.1;
  const sl = sweep.side === "bearish" ? sweep.extreme + buffer : sweep.extreme - buffer;
  let tp = null;
  if (sweep.side === "bearish") {
    const opposite = liquidityMap.ssl.filter((p) => !p.swept && p.level < currentPrice);
    tp = opposite.length ? opposite[0].level : rangeLow;
  } else {
    const opposite = liquidityMap.bsl.filter((p) => !p.swept && p.level > currentPrice);
    tp = opposite.length ? opposite[0].level : rangeHigh;
  }
  const risk = Math.abs(currentPrice - sl);
  const reward = Math.abs(tp - currentPrice);
  const rr = risk > 0 ? (reward / risk).toFixed(2) : "0";

  if (!session.isKillzone) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_KILLZONE",
      reason: "Setup aligned, but outside killzone. Wait for London or NY AM.",
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount, dol, sweep, idm, mss, fvg, liquidityMap, session, rangeCandles, mode,
    };
  }

  return {
    warming: false, ready: true, state: "SIGNAL_READY",
    bias, inPremium, inDiscount, session,
    rangeHigh, rangeLow, ce,
    dol, sweep, liquidityMap, idm, mss, fvg, rangeCandles, mode,
    signal: {
      direction: sweep.side === "bearish" ? "SELL" : "BUY",
      entry: currentPrice,
      sl, tp, rr,
      sweepExtreme: sweep.extreme,
      idmLevel: idm.level,
      fvgHigh: fvg.high,
      fvgLow: fvg.low,
      dolType: dol?.type || null,
      dolLevel: dol?.level || null,
    },
  };
}