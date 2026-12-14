// ============================================================
// APEX LIS ENGINE — LIQUIDITY & INDUCEMENT SYSTEM
// Built strictly on the institutional doctrine:
// Bias → Range → DOL → Killzone → Sweep → IDM → MSS → FVG → Entry → ERL
// ============================================================

function getSession(epoch) {
  const hour = new Date(epoch * 1000).getUTCHours();
  const isLondon = hour >= 7 && hour < 10;
  const isNY = hour >= 12 && hour < 15;
  const isKillzone = isLondon || isNY;
  return {
    hour,
    isLondon,
    isNY,
    isKillzone,
    label: isLondon ? "London KZ" : isNY ? "NY AM KZ" : "Off-Session",
  };
}

function findSwings(candles, k = 2) {
  const highs = [];
  const lows = [];
  for (let i = k; i < candles.length - 1; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) isHigh = false;
      if (candles[j].low <= candles[i].low) isLow = false;
    }
    if (isHigh) highs.push({ index: i, price: candles[i].high });
    if (isLow) lows.push({ index: i, price: candles[i].low });
  }
  return { highs, lows };
}

export function evaluateApexLis({ htfCandles, ltfCandles }) {
  const htf = htfCandles.filter(c => c && c.high && c.low && c.close);
  const ltf = ltfCandles.filter(c => c && c.high && c.low && c.close);

  if (htf.length < 20 || ltf.length < 50) {
    return { warming: true, reason: "Warming up: Need more HTF and LTF candles." };
  }

  const last = ltf[ltf.length - 1];
  const currentPrice = last.close;
  const session = getSession(last.epoch);

  // ① DEALING RANGE (HTF High, Low, CE)
  const recentHtf = htf.slice(-20);
  const rangeHigh = Math.max(...recentHtf.map(c => c.high));
  const rangeLow = Math.min(...recentHtf.map(c => c.low));
  const ce = (rangeHigh + rangeLow) / 2;
  const inPremium = currentPrice > ce;
  const inDiscount = currentPrice < ce;

  // ② BIAS (Simple structure from swings)
  const htfSwings = findSwings(htf, 2);
  let bias = "NEUTRAL";
  if (htfSwings.highs.length >= 2 && htfSwings.lows.length >= 2) {
    const lastHigh = htfSwings.highs[htfSwings.highs.length - 1].price;
    const prevHigh = htfSwings.highs[htfSwings.highs.length - 2].price;
    const lastLow = htfSwings.lows[htfSwings.lows.length - 1].price;
    const prevLow = htfSwings.lows[htfSwings.lows.length - 2].price;
    if (lastHigh > prevHigh && lastLow > prevLow) bias = "BULLISH";
    else if (lastHigh < prevHigh && lastLow < prevLow) bias = "BEARISH";
  }

  // ③ DOL (Draw on Liquidity) — nearest untouched ERL
  const ltfSwings = findSwings(ltf, 2);
  const untappedHighs = ltfSwings.highs.filter(h => h.index < ltf.length - 10 && h.price > currentPrice);
  const untappedLows = ltfSwings.lows.filter(l => l.index < ltf.length - 10 && l.price < currentPrice);
  const nearestBSL = untappedHighs.length ? Math.min(...untappedHighs.map(h => h.price)) : rangeHigh;
  const nearestSSL = untappedLows.length ? Math.max(...untappedLows.map(l => l.price)) : rangeLow;

  let dol = null;
  if (bias === "BULLISH") dol = { type: "BSL", level: nearestBSL };
  if (bias === "BEARISH") dol = { type: "SSL", level: nearestSSL };

  // ④ SWEEP (Close-back-inside rule)
  let sweep = null;
  for (let i = ltf.length - 1; i > ltf.length - 30; i--) {
    const c = ltf[i];
    // Bearish sweep of BSL
    if (c.high > rangeHigh && c.close < rangeHigh) {
      sweep = { index: i, side: "bearish", extreme: c.high, level: rangeHigh };
      break;
    }
    // Bullish sweep of SSL
    if (c.low < rangeLow && c.close > rangeLow) {
      sweep = { index: i, side: "bullish", extreme: c.low, level: rangeLow };
      break;
    }
  }

  if (!sweep) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_SWEEP",
      reason: `Waiting for a sweep of ERL (${rangeLow} / ${rangeHigh}).`,
      rangeHigh, rangeLow, ce, bias, dol, session
    };
  }

  // ⑤ INDUCEMENT (Must be in correct zone)
  let idm = null;
  if (sweep.side === "bearish") {
    // RIDM in Premium (above CE)
    for (let i = ltf.length - 1; i > sweep.index; i--) {
      if (ltf[i].high > ltf[i-1].high && ltf[i].high > ltf[i+1].high && ltf[i].high > ce) {
        idm = { level: ltf[i].high, index: i, type: "RIDM" };
        break;
      }
    }
  } else {
    // SIDM in Discount (below CE)
    for (let i = ltf.length - 1; i > sweep.index; i--) {
      if (ltf[i].low < ltf[i-1].low && ltf[i].low < ltf[i+1].low && ltf[i].low < ce) {
        idm = { level: ltf[i].low, index: i, type: "SIDM" };
        break;
      }
    }
  }

  if (!idm) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_IDM",
      reason: "Sweep confirmed. Waiting for an IDM to form in the correct Premium/Discount zone.",
      rangeHigh, rangeLow, ce, bias, dol, sweep, session
    };
  }

  // ⑥ MSS + Displacement FVG
  let mss = null;
  let fvg = null;
  if (sweep.side === "bearish") {
    // Find a low to break (below sweep)
    const lowsBefore = ltfSwings.lows.filter(l => l.index < sweep.index && l.index > sweep.index - 20);
    const refLow = lowsBefore.length ? lowsBefore[lowsBefore.length - 1].price : rangeLow;
    for (let i = sweep.index + 1; i < ltf.length; i++) {
      if (ltf[i].close < refLow) {
        mss = { index: i, level: refLow };
        // Find FVG after MSS
        for (let j = i; j < Math.min(i + 5, ltf.length); j++) {
          if (j >= 2 && ltf[j-2].low > ltf[j].high) {
            fvg = { high: ltf[j-2].low, low: ltf[j].high };
            break;
          }
        }
        break;
      }
    }
  } else {
    const highsBefore = ltfSwings.highs.filter(h => h.index < sweep.index && h.index > sweep.index - 20);
    const refHigh = highsBefore.length ? highsBefore[highsBefore.length - 1].price : rangeHigh;
    for (let i = sweep.index + 1; i < ltf.length; i++) {
      if (ltf[i].close > refHigh) {
        mss = { index: i, level: refHigh };
        for (let j = i; j < Math.min(i + 5, ltf.length); j++) {
          if (j >= 2 && ltf[j-2].high < ltf[j].low) {
            fvg = { high: ltf[j].low, low: ltf[j-2].high };
            break;
          }
        }
        break;
      }
    }
  }

  if (!mss || !fvg) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_MSS",
      reason: "IDM found. Waiting for MSS with displacement FVG.",
      rangeHigh, rangeLow, ce, bias, dol, sweep, idm, session
    };
  }

  // ⑦ PULLBACK TRIGGER
  const pullbackHit = sweep.side === "bearish"
    ? currentPrice >= fvg.low
    : currentPrice <= fvg.high;

  if (!pullbackHit) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_PULLBACK",
      reason: `MSS + FVG confirmed. Waiting for price to pull back into FVG (${fvg.low} - ${fvg.high}).`,
      rangeHigh, rangeLow, ce, bias, dol, sweep, idm, mss, fvg, session
    };
  }

  // ⑧ DELIVER SIGNAL
  const rangeSize = rangeHigh - rangeLow;
  const buffer = rangeSize * 0.1;
  const sl = sweep.side === "bearish" ? sweep.extreme + buffer : sweep.extreme - buffer;
  const tp = sweep.side === "bearish" ? rangeLow : rangeHigh;

  const risk = Math.abs(currentPrice - sl);
  const reward = Math.abs(tp - currentPrice);
  const rr = risk > 0 ? (reward / risk).toFixed(2) : "0";

  // Golden Rule 4: only enter if killzone is active
  if (!session.isKillzone) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_KILLZONE",
      reason: "Setup is fully aligned, but we are outside a killzone. Wait for London or NY AM.",
      rangeHigh, rangeLow, ce, bias, dol, sweep, idm, mss, fvg, session
    };
  }

  return {
    warming: false,
    ready: true,
    state: "SIGNAL_READY",
    bias,
    dol,
    session,
    rangeHigh, rangeLow, ce,
    sweep, idm, mss, fvg,
    signal: {
      direction: sweep.side === "bearish" ? "SELL" : "BUY",
      entry: currentPrice,
      sl: sl,
      tp: tp,
      rr: rr,
      sweepExtreme: sweep.extreme,
      idmLevel: idm.level,
      fvgHigh: fvg.high,
      fvgLow: fvg.low,
    }
  };
}