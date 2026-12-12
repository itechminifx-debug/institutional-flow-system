// ============================================================
// ORACLE MASTER AI — INSTITUTIONAL CONFLUENCE ENGINE
// ============================================================

export function evaluateOracleBot({ candles, killzonesEnabled = true }) {
  const bars = candles.filter(c => c && c.high && c.low && c.close && c.open);
  
  if (bars.length < 200) {
    return { warming: true, reason: "Warming up: Need 200 candles to calculate Trend & Confluence." };
  }

  // 1. TREND DIRECTION (EMA 50 & 200)
  const calculateEma = (data, period) => {
    const k = 2 / (period + 1);
    let ema = data[0].close;
    for (let i = 1; i < data.length; i++) {
      ema = (data[i].close * k) + (ema * (1 - k));
    }
    return ema;
  };

  const ema50 = calculateEma(bars.slice(-50), 50);
  const ema200 = calculateEma(bars.slice(-200), 200);
  const isBullishTrend = ema50 > ema200;
  const isBearishTrend = ema50 < ema200;

  // 2. MARKET STRUCTURE (MSS & Swings)
  const currentPrice = bars[bars.length - 1].close;
  const recentHigh = Math.max(...bars.slice(-20).map(c => c.high));
  const recentLow = Math.min(...bars.slice(-20).map(c => c.low));
  
  // 3. LIQUIDITY SWEEP (Trap Detection)
  let sweep = null;
  for (let i = bars.length - 1; i > bars.length - 20; i--) {
    const c = bars[i];
    if (c.high > recentHigh && c.close < recentHigh) {
      sweep = { side: "bearish", extreme: c.high };
      break;
    }
    if (c.low < recentLow && c.close > recentLow) {
      sweep = { side: "bullish", extreme: c.low };
      break;
    }
  }

  // 4. FAIR VALUE GAP (FVG)
  let fvg = null;
  for (let i = bars.length - 1; i > bars.length - 15; i--) {
    const c1 = bars[i - 2];
    const c3 = bars[i];
    if (c1.low > c3.high) { fvg = { high: c1.low, low: c3.high, side: "bearish" }; break; }
    if (c1.high < c3.low) { fvg = { high: c3.low, low: c1.high, side: "bullish" }; break; }
  }

  // 5. KILLZONE / TIME
  const hour = new Date(bars[bars.length - 1].epoch * 1000).getUTCHours();
  const isLondon = hour >= 7 && hour <= 10;
  const isNY = hour >= 12 && hour <= 15;
  const isKillzone = !killzonesEnabled || isLondon || isNY; // If disabled, always true

  // 6. ORACLE CONFLUENCE CHECK
  const reasons = [];
  let score = 0;

  if (isBullishTrend) { reasons.push("Trend: BULLISH (EMA 50 > 200)"); score += 25; }
  else if (isBearishTrend) { reasons.push("Trend: BEARISH (EMA 50 < 200)"); score += 25; }
  else { reasons.push("Trend: RANGING / CHOPPY"); }

  if (sweep) { reasons.push(`Liquidity: ${sweep.side.toUpperCase()} Sweep at ${sweep.extreme}`); score += 25; }
  else { reasons.push("Liquidity: No recent sweep detected."); }

  if (fvg) { reasons.push(`FVG: ${fvg.side.toUpperCase()} gap at ${fvg.high} - ${fvg.low}`); score += 25; }
  else { reasons.push("FVG: No unfilled gaps near price."); }

  if (isKillzone) { reasons.push(`Session: Inside Killzone (${hour}:00 UTC)`); score += 25; }
  else { reasons.push(`Session: Off-session (${hour}:00 UTC). Institutions are asleep.`); }

  // 7. FINAL DECISION
  let signal = null;
  let status = "WAITING";

  if (score === 100) {
    // ALL ALIGNED: Trend + Sweep + FVG + Killzone
    if (isBullishTrend && sweep?.side === "bullish" && fvg?.side === "bullish") {
      signal = {
        direction: "BUY",
        entry: currentPrice,
        sl: sweep.extreme - (recentHigh * 0.001),
        tp: recentHigh,
      };
      status = "MASTER_BUY_SIGNAL";
    } else if (isBearishTrend && sweep?.side === "bearish" && fvg?.side === "bearish") {
      signal = {
        direction: "SELL",
        entry: currentPrice,
        sl: sweep.extreme + (recentHigh * 0.001),
        tp: recentLow,
      };
      status = "MASTER_SELL_SIGNAL";
    }
  } else if (score >= 50 && !isKillzone) {
    status = "WAITING_FOR_KILLZONE";
  } else if (score >= 50) {
    status = "CONFLUENCE_PARTIAL";
  }

  if (signal) {
    const risk = Math.abs(signal.entry - signal.sl);
    const reward = Math.abs(signal.tp - signal.entry);
    signal.rr = risk > 0 ? (reward / risk).toFixed(2) : "0";
  }

  return {
    warming: false,
    status,
    score,
    reasons,
    ema50,
    ema200,
    sweep,
    fvg,
    killzone: { hour, isLondon, isNY, isKillzone },
    signal,
    currentPrice,
  };
}