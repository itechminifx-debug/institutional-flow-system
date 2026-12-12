// ============================================================
// SR FLIP + DIVERGENCE ENGINE
// ============================================================

// Helper: Calculate RSI
function calculateRsi(candles, period = 14) {
  if (candles.length < period) return null;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  
  const rsiValues = [];
  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) {
      avgGain = ((avgGain * (period - 1)) + diff) / period;
      avgLoss = ((avgLoss * (period - 1)) + 0) / period;
    } else {
      avgGain = ((avgGain * (period - 1)) + 0) / period;
      avgLoss = ((avgLoss * (period - 1)) + (-diff)) / period;
    }
    const rs = avgGain / (avgLoss || 1);
    rsiValues.push({ index: i, val: 100 - (100 / (1 + rs)), close: candles[i].close });
  }
  return rsiValues;
}

export function evaluateSrFlipBot({ htfCandles, ltfCandles }) {
  const htf = htfCandles.filter(c => c && c.high && c.low && c.close);
  const ltf = ltfCandles.filter(c => c && c.high && c.low && c.close);

  if (htf.length < 50 || ltf.length < 50) {
    return { warming: true, reason: "Warming up: Need more candles for SR Flip & RSI." };
  }

  // 1. Find Major H1 Swings (Last 50 candles)
  const recentHtf = htf.slice(-50);
  const htfHigh = Math.max(...recentHtf.map(c => c.high));
  const htfLow = Math.min(...recentHtf.map(c => c.low));

  // 2. Calculate RSI on LTF
  const rsiData = calculateRsi(ltf, 14);
  if (!rsiData || rsiData.length < 5) return { warming: true, reason: "Calculating RSI..." };

  const currentRsi = rsiData[rsiData.length - 1].val;
  const currentPrice = ltf[ltf.length - 1].close;

  // 3. Detect SR Flip (Support -> Resistance or Resistance -> Support)
  let signal = null;
  let state = "WAITING_FOR_SR_FLIP";

  // Check if price broke above HTF High recently, but failed to hold (Bearish Flip)
  const brokeAbove = ltf.some(c => c.high > htfHigh);
  const isBearishFlip = brokeAbove && currentPrice < htfHigh;

  // Check if price broke below HTF Low recently, but failed to hold (Bullish Flip)
  const brokeBelow = ltf.some(c => c.low < htfLow);
  const isBullishFlip = brokeBelow && currentPrice > htfLow;

  // 4. Check Divergence
  if (isBearishFlip) {
    // Look for recent RSI divergence (Price making higher highs, RSI making lower highs)
    const recentPeaks = rsiData.filter(r => r.val > 65).slice(-2);
    if (recentPeaks.length === 2) {
      const [peak1, peak2] = recentPeaks;
      if (peak2.close > peak1.close && peak2.val < peak1.val && currentRsi < 50) {
        signal = {
          direction: "SELL",
          entry: currentPrice,
          sl: htfHigh + (htfHigh * 0.001), // SL above the flip zone
          tp: htfLow + ((htfHigh - htfLow) * 0.5), // TP at 50% of the range
        };
        state = "SIGNAL_READY";
      }
    }
  }

  if (isBullishFlip) {
    // Look for recent RSI divergence (Price making lower lows, RSI making higher lows)
    const recentTroughs = rsiData.filter(r => r.val < 35).slice(-2);
    if (recentTroughs.length === 2) {
      const [trough1, trough2] = recentTroughs;
      if (trough2.close < trough1.close && trough2.val > trough1.val && currentRsi > 50) {
        signal = {
          direction: "BUY",
          entry: currentPrice,
          sl: htfLow - (htfLow * 0.001), // SL below the flip zone
          tp: htfHigh - ((htfHigh - htfLow) * 0.5), // TP at 50% of the range
        };
        state = "SIGNAL_READY";
      }
    }
  }

  // Calculate RR if signal exists
  if (signal) {
    const risk = Math.abs(signal.entry - signal.sl);
    const reward = Math.abs(signal.tp - signal.entry);
    signal.rr = risk > 0 ? (reward / risk).toFixed(2) : "0";
  }

  return {
    warming: false,
    ready: !!signal,
    state: state,
    reason: signal 
      ? `Confirmed ${signal.direction} signal with RSI Divergence!`
      : `Waiting for price to flip the HTF zone and show RSI divergence.`,
    htfHigh,
    htfLow,
    currentRsi: currentRsi.toFixed(2),
    signal: signal,
  };
}