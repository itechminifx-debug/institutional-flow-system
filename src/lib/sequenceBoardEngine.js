// ============================================================
// APEX SEQUENCE TRACKER BOARD ENGINE
// Liquidity Pool → Sweep → RIDM → SIDM → MSS + FVG → Entry → Target
// Fixed: candles sorted chronologically; range uses last N closed HTF candles
// ============================================================

function sortCandles(candles) {
  return [...candles].sort((a, b) => (a.epoch ?? 0) - (b.epoch ?? 0));
}

function findSwings(candles, k = 2) {
  const highs = [], lows = [];
  if (!Array.isArray(candles) || candles.length < k * 2 + 1) return { highs, lows };
  for (let i = k; i < candles.length - k; i++) {
    const cur = candles[i];
    if (!cur || cur.high == null || cur.low == null) continue;
    let isHigh = true, isLow = true;
    for (let j = i - k; j <= i + k; j++) {
      if (j === i) continue;
      const o = candles[j];
      if (!o) continue;
      if (o.high >= cur.high) isHigh = false;
      if (o.low <= cur.low) isLow = false;
    }
    if (isHigh) highs.push({ index: i, price: cur.high, epoch: cur.epoch });
    if (isLow) lows.push({ index: i, price: cur.low, epoch: cur.epoch });
  }
  return { highs, lows };
}

function getSession(epoch) {
  const hour = new Date(epoch * 1000).getUTCHours();
  const isLondon = hour >= 7 && hour < 10;
  const isNY = hour >= 12 && hour < 15;
  return {
    hour,
    isKillzone: isLondon || isNY,
    label: isLondon ? "London KZ" : isNY ? "NY AM KZ" : "Off-Session",
  };
}

export function evaluateSequenceBoard({ candles, htfCandles, rangeCandles = 3, swingK = 2 }) {
  const ltf = sortCandles((candles || []).filter(
    (c) => c && c.high != null && c.low != null && c.close != null
  ));
  const htf = sortCandles((htfCandles || []).filter(
    (c) => c && c.high != null && c.low != null && c.close != null
  ));

  if (ltf.length < 30) {
    return { warming: true, reason: "Need more candles on LTF." };
  }

  const last = ltf[ltf.length - 1];
  const currentPrice = last.close;
  const session = getSession(last.epoch || Math.floor(Date.now() / 1000));

  // ── Range: last N CLOSED HTF candles (fallback LTF) ──
  let rangeHigh, rangeLow, rangeSource;
  if (htf.length >= rangeCandles + 1) {
    const closedHtf = htf.slice(0, htf.length - 1);
    const group = closedHtf.slice(-rangeCandles);
    rangeHigh = Math.max(...group.map((c) => c.high));
    rangeLow = Math.min(...group.map((c) => c.low));
    rangeSource = `HTF last ${rangeCandles} closed`;
  } else {
    const closedLtf = ltf.slice(0, ltf.length - 1);
    const group = closedLtf.slice(-rangeCandles);
    rangeHigh = Math.max(...group.map((c) => c.high));
    rangeLow = Math.min(...group.map((c) => c.low));
    rangeSource = `LTF fallback last ${rangeCandles} closed`;
  }

  const ce = (rangeHigh + rangeLow) / 2;
  const inPremium = currentPrice > ce;

  const { highs, lows } = findSwings(ltf, swingK);

  // 1. Liquidity pools
  const bslPools = highs.filter((h) => h.price >= rangeHigh).sort((a, b) => b.price - a.price);
  const sslPools = lows.filter((l) => l.price <= rangeLow).sort((a, b) => a.price - b.price);
  const topPool = bslPools[0] || highs[highs.length - 1] || null;
  const bottomPool = sslPools[0] || lows[lows.length - 1] || null;

  // 2. Sweep
  let sweep = null;
  const sweepCandidates = [...bslPools, ...sslPools].sort((a, b) => b.index - a.index);
  for (const pool of sweepCandidates) {
    for (let i = pool.index + 2; i < ltf.length; i++) {
      const c = ltf[i];
      if (pool.price >= rangeHigh && c.high > pool.price && c.close < pool.price) {
        sweep = { index: i, side: "bearish", level: pool.price, extreme: c.high, epoch: c.epoch };
        break;
      }
      if (pool.price <= rangeLow && c.low < pool.price && c.close > pool.price) {
        sweep = { index: i, side: "bullish", level: pool.price, extreme: c.low, epoch: c.epoch };
        break;
      }
    }
    if (sweep) break;
  }

  // 3. RIDM
  let ridm = null;
  if (sweep && sweep.side === "bearish") {
    for (let i = ltf.length - 2; i > sweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.high > a.high && b.high > c.high && b.high > ce) {
        ridm = { level: b.high, index: i, epoch: b.epoch }; break;
      }
    }
  }
  if (sweep && sweep.side === "bullish") {
    for (let i = ltf.length - 2; i > sweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.low < a.low && b.low < c.low && b.low < ce) {
        ridm = { level: b.low, index: i, epoch: b.epoch }; break;
      }
    }
  }

  // 4. SIDM (trap)
  let sidm = null;
  if (sweep && sweep.side === "bearish") {
    for (let i = ltf.length - 2; i > sweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.low < a.low && b.low < c.low && b.low < ce) {
        sidm = { level: b.low, index: i, epoch: b.epoch }; break;
      }
    }
  }
  if (sweep && sweep.side === "bullish") {
    for (let i = ltf.length - 2; i > sweep.index + 1; i--) {
      const a = ltf[i - 1], b = ltf[i], c = ltf[i + 1];
      if (!a || !b || !c) continue;
      if (b.high > a.high && b.high > c.high && b.high < ce) {
        sidm = { level: b.high, index: i, epoch: b.epoch }; break;
      }
    }
  }

  // 5. MSS + displacement
  let mss = null, displacement = null;
  if (sweep && sweep.side === "bearish") {
    const refLow = sidm ? sidm.level : rangeLow;
    for (let i = sweep.index + 1; i < ltf.length; i++) {
      if (ltf[i].close < refLow) {
        mss = { index: i, level: refLow, epoch: ltf[i].epoch };
        displacement = {
          index: i,
          body: Math.abs(ltf[i].close - ltf[i].open),
          open: ltf[i].open, close: ltf[i].close,
          high: ltf[i].high, low: ltf[i].low,
        };
        break;
      }
    }
  }
  if (sweep && sweep.side === "bullish") {
    const refHigh = ridm ? ridm.level : rangeHigh;
    for (let i = sweep.index + 1; i < ltf.length; i++) {
      if (ltf[i].close > refHigh) {
        mss = { index: i, level: refHigh, epoch: ltf[i].epoch };
        displacement = {
          index: i,
          body: Math.abs(ltf[i].close - ltf[i].open),
          open: ltf[i].open, close: ltf[i].close,
          high: ltf[i].high, low: ltf[i].low,
        };
        break;
      }
    }
  }

  // 6. FVG
  let fvg = null;
  if (mss) {
    for (let j = mss.index; j < Math.min(mss.index + 5, ltf.length); j++) {
      if (j >= 2 && ltf[j] && ltf[j - 2]) {
        if (sweep.side === "bearish" && ltf[j - 2].low > ltf[j].high) {
          fvg = { high: ltf[j - 2].low, low: ltf[j].high, epoch: ltf[j].epoch }; break;
        }
        if (sweep.side === "bullish" && ltf[j - 2].high < ltf[j].low) {
          fvg = { high: ltf[j].low, low: ltf[j - 2].high, epoch: ltf[j].epoch }; break;
        }
      }
    }
  }

  // 7. Entry
  let entry = null;
  if (fvg) {
    const hit = sweep.side === "bearish" ? currentPrice >= fvg.low : currentPrice <= fvg.high;
    if (hit) entry = { price: currentPrice, epoch: last.epoch, ready: true };
  }

  // 8. Target
  let target = null;
  if (sweep) {
    if (sweep.side === "bearish") {
      const untouched = sslPools.filter((l) => l.price < currentPrice);
      target = untouched.length ? untouched[0].price : (bottomPool ? bottomPool.price : rangeLow);
    } else {
      const untouched = bslPools.filter((h) => h.price > currentPrice);
      target = untouched.length ? untouched[0].price : (topPool ? topPool.price : rangeHigh);
    }
  }

  // Build steps
  const steps = [
    {
      key: "pool", label: "1. Liquidity Pool",
      state: topPool || bottomPool ? "DONE" : "PENDING",
      detail: `BSL ${topPool ? topPool.price.toFixed(5) : "—"} · SSL ${bottomPool ? bottomPool.price.toFixed(5) : "—"}`,
      level: topPool?.price ?? bottomPool?.price ?? null,
    },
    {
      key: "sweep", label: "2. Sweep (close back inside)",
      state: sweep ? "DONE" : (topPool || bottomPool ? "ACTIVE" : "PENDING"),
      detail: sweep ? `${sweep.side.toUpperCase()} sweep @ ${sweep.extreme.toFixed(5)} (pool ${sweep.level.toFixed(5)})` : "Waiting for M15 close-back-inside sweep",
      level: sweep?.extreme ?? null,
    },
    {
      key: "ridm", label: "3. Resistance Inducement (RIDM)",
      state: ridm ? "DONE" : (sweep ? "ACTIVE" : "PENDING"),
      detail: ridm ? `RIDM @ ${ridm.level.toFixed(5)}` : "Waiting for resistance inducement",
      level: ridm?.level ?? null,
    },
    {
      key: "sidm", label: "4. Support Inducement / Trap (SIDM)",
      state: sidm ? "DONE" : (ridm ? "ACTIVE" : "PENDING"),
      detail: sidm ? `SIDM @ ${sidm.level.toFixed(5)}` : "Waiting for support trap",
      level: sidm?.level ?? null,
    },
    {
      key: "mss", label: "5. MSS + Displacement",
      state: mss ? "DONE" : (sidm ? "ACTIVE" : "PENDING"),
      detail: mss ? `Break @ ${mss.level.toFixed(5)} · body ${displacement.body.toFixed(5)}` : "Waiting for displacement close",
      level: mss?.level ?? null,
    },
    {
      key: "fvg", label: "6. FVG (POI)",
      state: fvg ? "DONE" : (mss ? "ACTIVE" : "PENDING"),
      detail: fvg ? `${fvg.low.toFixed(5)} – ${fvg.high.toFixed(5)}` : "Waiting for Fair Value Gap",
      level: fvg ? (fvg.high + fvg.low) / 2 : null,
    },
    {
      key: "entry", label: "7. Entry (pullback into FVG)",
      state: entry ? "DONE" : (fvg ? "ACTIVE" : "PENDING"),
      detail: entry ? `Entry @ ${entry.price.toFixed(5)}` : "Waiting for pullback",
      level: entry?.price ?? null,
    },
    {
      key: "target", label: "8. Target (opposite liquidity)",
      state: target ? (entry ? "DONE" : "ACTIVE") : "PENDING",
      detail: target ? `TP @ ${target.toFixed(5)}` : "—",
      level: target ?? null,
    },
  ];

  const doneCount = steps.filter((s) => s.state === "DONE").length;
  const overallState =
    doneCount === steps.length ? "ALL ALIGNED" :
    doneCount === 0 ? "WAITING" : `STEP ${doneCount}/8`;

  return {
    warming: false,
    currentPrice, session,
    rangeHigh, rangeLow, ce, rangeSource, inPremium,
    sweep, ridm, sidm, mss, displacement, fvg, entry, target,
    steps, overallState,
    topPool: topPool?.price ?? null,
    bottomPool: bottomPool?.price ?? null,
  };
}