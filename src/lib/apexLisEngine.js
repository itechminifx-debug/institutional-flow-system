// ============================================================
// APEX LIS ENGINE — LIQUIDITY + INDUCEMENT + REJECTION BLOCKS
// Full map: BSL/SSL, ERL/IRL, DOL, Sweep, IDM, MSS, FVG, RB / Twin RB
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

function buildFullLiquidityMap(ltfSwings, ltf, rangeHigh, rangeLow, currentPrice) {
  const pools = [];

  const addPool = (type, level, index, epoch, zone) => {
    let swept = false, sweptAt = null;
    for (let i = index + 2; i < ltf.length; i++) {
      if (!ltf[i]) continue;
      if (type === "BSL" && ltf[i].high > level && ltf[i].close < level) {
        swept = true; sweptAt = ltf[i].epoch; break;
      }
      if (type === "SSL" && ltf[i].low < level && ltf[i].close > level) {
        swept = true; sweptAt = ltf[i].epoch; break;
      }
    }
    pools.push({
      type, level, index, epoch, zone,
      swept, sweptAt,
      distance: currentPrice != null
        ? type === "BSL" ? level - currentPrice : currentPrice - level
        : null,
    });
  };

  ltfSwings.highs.forEach((h) => {
    addPool("BSL", h.price, h.index, h.epoch, h.price >= rangeHigh ? "ERL" : "IRL");
  });

  ltfSwings.lows.forEach((l) => {
    addPool("SSL", l.price, l.index, l.epoch, l.price <= rangeLow ? "ERL" : "IRL");
  });

  const classify = (arr) => {
    const erl = arr.filter((p) => p.zone === "ERL").sort((a, b) => a.level - b.level);
    const irl = arr.filter((p) => p.zone === "IRL").sort((a, b) => a.level - b.level);
    return { erl, irl, all: [...erl, ...irl] };
  };

  return {
    bsl: classify(pools.filter((p) => p.type === "BSL")),
    ssl: classify(pools.filter((p) => p.type === "SSL")),
  };
}

// ------------------------------------------------------------
// REJECTION BLOCKS (RB) — prominent wicks
// body = |close - open|, upperWick = high - max(open,close)
// A candle is a Bearish RB if upperWick > body * ratio
// A candle is a Bullish RB if lowerWick > body * ratio
// Twin RB = two nearby candles with prominent wicks in the same direction
// ------------------------------------------------------------
function detectRejectionBlocks(candles, ratio = 1.5, minWickFrac = 0.45) {
  const blocks = [];
  if (!Array.isArray(candles) || candles.length < 3) return blocks;

  const lookback = Math.min(candles.length - 2, 120);
  const start = candles.length - lookback;

  for (let i = start; i < candles.length - 1; i++) {
    const c = candles[i];
    if (!c) continue;
    const body = Math.abs(c.close - c.open);
    const range = c.high - c.low;
    if (range <= 0) continue;

    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;

    // Bearish RB (upper rejection)
    if (upperWick > body * ratio && upperWick / range > minWickFrac) {
      blocks.push({
        type: "BEARISH_RB",
        index: i,
        epoch: c.epoch,
        wickHigh: c.high,
        wickLow: Math.max(c.open, c.close),
        close: c.close,
        strength: upperWick / range,
      });
    }

    // Bullish RB (lower rejection)
    if (lowerWick > body * ratio && lowerWick / range > minWickFrac) {
      blocks.push({
        type: "BULLISH_RB",
        index: i,
        epoch: c.epoch,
        wickHigh: Math.min(c.open, c.close),
        wickLow: c.low,
        close: c.close,
        strength: lowerWick / range,
      });
    }
  }

  // Mark Twin RBs (two blocks within 3 candles and similar direction)
  for (let i = 0; i < blocks.length; i++) {
    const a = blocks[i];
    if (a.twin) continue;
    for (let j = i + 1; j < blocks.length; j++) {
      const b = blocks[j];
      if (b.twin) continue;
      if (a.type === b.type && Math.abs(a.index - b.index) <= 3) {
        a.twin = true;
        b.twin = true;
        a.twinWith = b.index;
        b.twinWith = a.index;
        break;
      }
    }
  }

  return blocks.slice(-25); // latest 25 blocks
}

export function evaluateApexLis({ htfCandles, ltfCandles, rangeCandles = 1 }) {
  const htf = (htfCandles || []).filter((c) => c && c.high != null && c.low != null && c.close != null);
  const ltf = (ltfCandles || []).filter((c) => c && c.high != null && c.low != null && c.close != null);

  if (htf.length < 20 || ltf.length < 50) {
    return { warming: true, reason: "Warming up: Need more HTF and LTF candles." };
  }

  const last = ltf[ltf.length - 1];
  const currentPrice = last.close;
  const session = getSession(last.epoch || Math.floor(Date.now() / 1000));

  // ① DEALING RANGE (closed HTF candles)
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

  // ② BIAS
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

  // ③ FULL LIQUIDITY MAP
  const ltfSwings = findSwings(ltf, 2);
  const liquidityMap = buildFullLiquidityMap(ltfSwings, ltf, rangeHigh, rangeLow, currentPrice);

  // ③b REJECTION BLOCKS
  const rejectionBlocks = detectRejectionBlocks(ltf, 1.5, 0.45);
  const latestBearRB = [...rejectionBlocks].reverse().find((b) => b.type === "BEARISH_RB") || null;
  const latestBullRB = [...rejectionBlocks].reverse().find((b) => b.type === "BULLISH_RB") || null;

  // ④ DOL — nearest UNTAPPED ERL in bias direction
  let dol = null;
  if (bias === "BULLISH") {
    const erlAbove = liquidityMap.bsl.erl.filter((p) => !p.swept && p.level > currentPrice);
    if (erlAbove.length) dol = { ...erlAbove[0], direction: "long" };
  } else if (bias === "BEARISH") {
    const erlBelow = liquidityMap.ssl.erl.filter((p) => !p.swept && p.level < currentPrice);
    if (erlBelow.length) dol = { ...erlBelow[0], direction: "short" };
  }

  if (!dol) {
    return {
      warming: false, ready: false, state: "NO_DOL",
      reason: "No untapped external liquidity (DOL) in the bias direction.",
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount,
      liquidityMap, rejectionBlocks, latestBearRB, latestBullRB, session, rangeCandles,
    };
  }

  // ⑤ DOL SWEEP — M15 wick past + close back inside
  let dolSweep = null;
  for (let i = ltf.length - 2; i > ltf.length - 40 && i > 1; i--) {
    const c = ltf[i];
    if (!c) continue;
    if (dol.type === "BSL" && c.high > dol.level && c.close < dol.level) {
      dolSweep = { index: i, side: "bearish", extreme: c.high, level: dol.level, confirmedAt: c.epoch, type: "BSL" };
      break;
    }
    if (dol.type === "SSL" && c.low < dol.level && c.close > dol.level) {
      dolSweep = { index: i, side: "bullish", extreme: c.low, level: dol.level, confirmedAt: c.epoch, type: "SSL" };
      break;
    }
  }

  if (!dolSweep) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_DOL_SWEEP",
      reason: `DOL (${dol.type} @ ${dol.level}) identified. Waiting for M15 close-back-inside sweep.`,
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount,
      dol, liquidityMap, rejectionBlocks, latestBearRB, latestBullRB, session, rangeCandles,
    };
  }

  // ⑥ IDM in correct zone
  let idm = null;
  if (dolSweep.side === "bearish") {
    for (let i = ltf.length - 2; i > dolSweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.high > a.high && b.high > c.high && b.high > ce) {
        idm = { level: b.high, index: i, type: "RIDM" };
        break;
      }
    }
  } else {
    for (let i = ltf.length - 2; i > dolSweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.low < a.low && b.low < c.low && b.low < ce) {
        idm = { level: b.low, index: i, type: "SIDM" };
        break;
      }
    }
  }

  if (!idm) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_IDM",
      reason: "DOL swept & confirmed. Waiting for IDM in the correct zone.",
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount,
      dol, dolSweep, liquidityMap, rejectionBlocks, latestBearRB, latestBullRB, session, rangeCandles,
    };
  }

  // ⑦ MSS + FVG
  let mss = null, fvg = null;
  if (dolSweep.side === "bearish") {
    const lowsBefore = ltfSwings.lows.filter((l) => l.index < dolSweep.index && l.index > dolSweep.index - 20);
    const refLow = lowsBefore.length ? lowsBefore[lowsBefore.length - 1].price : rangeLow;
    for (let i = dolSweep.index + 1; i < ltf.length; i++) {
      if (ltf[i] && ltf[i].close < refLow) {
        mss = { index: i, level: refLow };
        for (let j = i; j < Math.min(i + 5, ltf.length); j++) {
          if (j >= 2 && ltf[j] && ltf[j - 2] && ltf[j - 2].low > ltf[j].high) {
            fvg = { high: ltf[j - 2].low, low: ltf[j].high };
            break;
          }
        }
        break;
      }
    }
  } else {
    const highsBefore = ltfSwings.highs.filter((h) => h.index < dolSweep.index && h.index > dolSweep.index - 20);
    const refHigh = highsBefore.length ? highsBefore[highsBefore.length - 1].price : rangeHigh;
    for (let i = dolSweep.index + 1; i < ltf.length; i++) {
      if (ltf[i] && ltf[i].close > refHigh) {
        mss = { index: i, level: refHigh };
        for (let j = i; j < Math.min(i + 5, ltf.length); j++) {
          if (j >= 2 && ltf[j] && ltf[j - 2] && ltf[j - 2].high < ltf[j].low) {
            fvg = { high: ltf[j].low, low: ltf[j - 2].high };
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
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount,
      dol, dolSweep, idm, liquidityMap, rejectionBlocks, latestBearRB, latestBullRB, session, rangeCandles,
    };
  }

  // ⑧ PULLBACK
  const pullbackHit = dolSweep.side === "bearish" ? currentPrice >= fvg.low : currentPrice <= fvg.high;
  if (!pullbackHit) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_PULLBACK",
      reason: `MSS + FVG confirmed. Waiting for pullback into FVG (${fvg.low} - ${fvg.high}).`,
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount,
      dol, dolSweep, idm, mss, fvg, liquidityMap, rejectionBlocks, latestBearRB, latestBullRB, session, rangeCandles,
    };
  }

  // ⑨ SIGNAL — SL beyond RB wick / sweep extreme
  const rangeSize = rangeHigh - rangeLow;
  const buffer = rangeSize * 0.1;

  let sl;
  let rbUsed = null;
  if (dolSweep.side === "bearish") {
    const rb = latestBearRB && latestBearRB.index >= dolSweep.index - 10 ? latestBearRB : null;
    rbUsed = rb;
    const slBase = rb ? Math.max(dolSweep.extreme, rb.wickHigh) : dolSweep.extreme;
    sl = slBase + buffer;
  } else {
    const rb = latestBullRB && latestBullRB.index >= dolSweep.index - 10 ? latestBullRB : null;
    rbUsed = rb;
    const slBase = rb ? Math.min(dolSweep.extreme, rb.wickLow) : dolSweep.extreme;
    sl = slBase - buffer;
  }

  let tp = null;
  if (dolSweep.side === "bearish") {
    const opp = liquidityMap.ssl.erl.filter((p) => !p.swept && p.level < currentPrice);
    tp = opp.length ? opp[0].level : rangeLow;
  } else {
    const opp = liquidityMap.bsl.erl.filter((p) => !p.swept && p.level > currentPrice);
    tp = opp.length ? opp[0].level : rangeHigh;
  }

  const risk = Math.abs(currentPrice - sl);
  const reward = Math.abs(tp - currentPrice);
  const rr = risk > 0 ? (reward / risk).toFixed(2) : "0";

  if (!session.isKillzone) {
    return {
      warming: false, ready: false, state: "WAITING_FOR_KILLZONE",
      reason: "Setup aligned, but outside killzone. Wait for London or NY AM.",
      rangeHigh, rangeLow, ce, bias, inPremium, inDiscount,
      dol, dolSweep, idm, mss, fvg, rbUsed,
      liquidityMap, rejectionBlocks, latestBearRB, latestBullRB, session, rangeCandles,
    };
  }

  return {
    warming: false, ready: true, state: "SIGNAL_READY",
    bias, inPremium, inDiscount, session,
    rangeHigh, rangeLow, ce,
    dol, dolSweep, liquidityMap, idm, mss, fvg,
    rejectionBlocks, latestBearRB, latestBullRB, rbUsed,
    rangeCandles,
    signal: {
      direction: dolSweep.side === "bearish" ? "SELL" : "BUY",
      entry: currentPrice,
      sl, tp, rr,
      sweepExtreme: dolSweep.extreme,
      idmLevel: idm.level,
      fvgHigh: fvg.high,
      fvgLow: fvg.low,
      dolType: dol.type,
      dolLevel: dol.level,
      rbUsed: rbUsed ? {
        type: rbUsed.type,
        twin: !!rbUsed.twin,
        wickHigh: rbUsed.wickHigh,
        wickLow: rbUsed.wickLow,
      } : null,
    },
  };
}