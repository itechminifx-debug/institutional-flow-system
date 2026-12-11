// ============================================================
// SMART MONEY IDM ENGINE (STRICT LIQUIDITY & INDUCEMENT)
// ============================================================

export function evaluateSmartMoneyBot({ htfCandles, ltfCandles }) {
  const htf = htfCandles.filter(c => c && c.high && c.low && c.close);
  const ltf = ltfCandles.filter(c => c && c.high && c.low && c.close);

  if (htf.length < 20 || ltf.length < 50) {
    return { warming: true, reason: "Warming up: Need more HTF and LTF data." };
  }

  // 2. HTF RANGE (The Draw on Liquidity)
  const htfHigh = Math.max(...htf.slice(-20).map(c => c.high));
  const htfLow = Math.min(...htf.slice(-20).map(c => c.low));
  const htfEQ = (htfHigh + htfLow) / 2;

  // 3. FIND THE SWEEP (LTF taking out HTF High/Low)
  let sweep = null;
  for (let i = ltf.length - 1; i > ltf.length - 40; i--) {
    const c = ltf[i];
    // Swept HTF High and closed back inside
    if (c.high > htfHigh && c.close < htfHigh) {
      sweep = { index: i, side: "bearish", extreme: c.high, level: htfHigh };
      break;
    }
    // Swept HTF Low and closed back inside
    if (c.low < htfLow && c.close > htfLow) {
      sweep = { index: i, side: "bullish", extreme: c.low, level: htfLow };
      break;
    }
  }

  if (!sweep) {
    return { 
      warming: false, 
      ready: false, 
      state: "WAITING_FOR_SWEEP", 
      reason: `Waiting for price to sweep the HTF High (${htfHigh}) or Low (${htfLow}).`,
      htfHigh, htfLow, htfEQ
    };
  }

  // 4. FIND THE IDM (The minor swing AFTER the sweep)
  let idm = null;
  if (sweep.side === "bearish") {
    for (let i = ltf.length - 1; i > sweep.index; i--) {
      if (ltf[i].high > ltf[i-1].high && ltf[i].high > ltf[i+1].high) {
        idm = { level: ltf[i].high, index: i };
        break;
      }
    }
  } else {
    for (let i = ltf.length - 1; i > sweep.index; i--) {
      if (ltf[i].low < ltf[i-1].low && ltf[i].low < ltf[i+1].low) {
        idm = { level: ltf[i].low, index: i };
        break;
      }
    }
  }

  if (!idm) {
    return { 
      warming: false, 
      ready: false, 
      state: "WAITING_FOR_IDM", 
      reason: `Sweep at ${sweep.extreme}. Waiting for the IDM pullback trap to form.`,
      sweep, htfHigh, htfLow, htfEQ
    };
  }

  // 5. WAIT FOR ENTRY TRIGGER (Price returns to IDM)
  const currentPrice = ltf[ltf.length - 1].close;
  const isAtIdm = sweep.side === "bearish" ? currentPrice >= idm.level : currentPrice <= idm.level;

  if (!isAtIdm) {
    return {
      warming: false,
      ready: false,
      state: "WAITING_FOR_ENTRY",
      reason: `IDM formed at ${idm.level}. Waiting for price to pull back into the IDM.`,
      sweep, idm, htfHigh, htfLow, htfEQ
    };
  }

  // 6. DELIVER SIGNAL (Calculated with Raw Precision)
  // SL is placed just beyond the sweep extreme (plus a small buffer of 10% of the HTF range)
  const range = htfHigh - htfLow;
  const buffer = range * 0.1; // 10% buffer
  
  const sl = sweep.side === "bearish" ? sweep.extreme + buffer : sweep.extreme - buffer;
  const tp1 = htfEQ;
  const tp2 = sweep.side === "bearish" ? htfLow : htfHigh;
  
  // Calculate RR
  const risk = Math.abs(currentPrice - sl);
  const reward = Math.abs(tp2 - currentPrice);
  const rr = risk > 0 ? (reward / risk).toFixed(2) : "0";

  return {
    warming: false,
    ready: true,
    state: "SIGNAL_READY",
    signal: {
      direction: sweep.side === "bearish" ? "SELL" : "BUY",
      entry: currentPrice, // Exact current price
      sl: sl,              // Exact calculated SL
      tp1: tp1,            // Exact EQ
      tp2: tp2,            // Exact HTF Extreme
      idm: idm.level,      // Exact IDM
      rr: rr,
      sweepLevel: sweep.level
    },
    htfHigh, htfLow, htfEQ
  };
}