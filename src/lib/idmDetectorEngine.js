// ============================================================
// IDM DETECTOR — LISTS ALL PREVIOUS + CURRENT INDUCEMENTS
// RIDM (resistance inducement, traps shorts)
// SIDM (support inducement, traps longs)
// Twin / Double-Flip detection
// Swept status using the CLOSE-BACK-INSIDE rule
// ============================================================

function findSwings(candles, k = 2) {
  const highs = [], lows = [];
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

// Detect all inducement swings and classify them
export function detectAllIdms(candles, swingK = 2) {
  const bars = (candles || []).filter((c) => c && c.high != null && c.low != null && c.close != null);
  if (bars.length < 20) return { warming: true, reason: "Need more candles." };

  const { highs, lows } = findSwings(bars, swingK);
  const rangeHigh = Math.max(...bars.map((c) => c.high));
  const rangeLow = Math.min(...bars.map((c) => c.low));
  const ce = (rangeHigh + rangeLow) / 2;

  const idms = [];

  // RIDM — swing high in Premium (above CE)
  highs.forEach((h) => {
    // Was this high swept? (wick past + close back inside)
    let swept = false, sweptAt = null;
    for (let i = h.index + 2; i < bars.length; i++) {
      if (bars[i].high > h.price && bars[i].close < h.price) {
        swept = true; sweptAt = bars[i].epoch; break;
      }
    }
    idms.push({
      type: "RIDM",
      side: "bearish",
      level: h.price,
      index: h.index,
      epoch: h.epoch,
      zone: h.price > ce ? "PREMIUM" : "DISCOUNT",
      swept,
      sweptAt,
      status: swept ? "SWEPT" : "ACTIVE",
    });
  });

  // SIDM — swing low in Discount (below CE)
  lows.forEach((l) => {
    let swept = false, sweptAt = null;
    for (let i = l.index + 2; i < bars.length; i++) {
      if (bars[i].low < l.price && bars[i].close > l.price) {
        swept = true; sweptAt = bars[i].epoch; break;
      }
    }
    idms.push({
      type: "SIDM",
      side: "bullish",
      level: l.price,
      index: l.index,
      epoch: l.epoch,
      zone: l.price < ce ? "DISCOUNT" : "PREMIUM",
      swept,
      sweptAt,
      status: swept ? "SWEPT" : "ACTIVE",
    });
  });

  // Detect Twin / Double-Flip IDMs
  for (let i = 0; i < idms.length; i++) {
    const a = idms[i];
    if (a.twin) continue;
    for (let j = i + 1; j < idms.length; j++) {
      const b = idms[j];
      if (b.twin) continue;
      const nearPrice = Math.abs(a.level - b.level) / a.level < 0.003; // 0.3%
      const nearTime = Math.abs(a.index - b.index) <= 5;
      if (nearPrice && nearTime) {
        a.twin = true;
        b.twin = true;
        a.twinWith = b.index;
        b.twinWith = a.index;
        a.twinLevel = (a.level + b.level) / 2;
        b.twinLevel = (a.level + b.level) / 2;
        break;
      }
    }
  }

  // Also detect Double-Flip: an IDM that flipped Resistance→Support→Resistance
  // (a RIDM and SIDM at almost the same price)
  for (let i = 0; i < idms.length; i++) {
    const a = idms[i];
    if (a.doubleFlip) continue;
    for (let j = 0; j < idms.length; j++) {
      if (i === j) continue;
      const b = idms[j];
      if (a.type === b.type) continue;
      if (Math.abs(a.level - b.level) / a.level < 0.003 && Math.abs(a.index - b.index) <= 10) {
        a.doubleFlip = true;
        a.doubleFlipWith = b.index;
      }
    }
  }

  // Split into previous (swept) and current (active)
  const current = idms.filter((x) => !x.swept).sort((a, b) => b.index - a.index);
  const previous = idms.filter((x) => x.swept).sort((a, b) => b.index - a.index);

  return {
    warming: false,
    rangeHigh,
    rangeLow,
    ce,
    currentPrice: bars[bars.length - 1].close,
    current,
    previous,
    total: idms.length,
  };
}