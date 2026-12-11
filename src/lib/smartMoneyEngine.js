// ============================================================
// SMART MONEY IDM ENGINE (STRICT LIQUIDITY & INDUCEMENT)
// ============================================================

export function evaluateSmartMoneyBot({ htfCandles, ltfCandles }) {
  // 1. CLEAN DATA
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
      reason: "Waiting for price to sweep the HTF High or Low.",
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
      reason: "Sweep found. Waiting for the IDM (pullback trap) to form.",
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
      reason: `IDM found at ${idm.level}. Waiting for price to pull back.`,
      sweep, idm, htfHigh, htfLow, htfEQ
    };
  }

  // 6. DELIVER SIGNAL
  const sl = sweep.side === "bearish" ? sweep.extreme + 2 : sweep.extreme - 2;
  const tp1 = htfEQ;
  const tp2 = sweep.side === "bearish" ? htfLow : htfHigh;
  
  return {
    warming: false,
    ready: true,
    state: "SIGNAL_READY",
    signal: {
      direction: sweep.side === "bearish" ? "SELL" : "BUY",
      entry: currentPrice,
      sl: sl,
      tp1: tp1,
      tp2: tp2,
      idm: idm.level,
      sweepLevel: sweep.level
    },
    htfHigh, htfLow, htfEQ
  };
}