// ============================================================
// SMC + CRT HYBRID ENGINE (SMART MONEY + CANDLE RANGE THEORY)
// ============================================================

export function evaluateSmcCrtBot({ htfCandles, ltfCandles }) {
  const htf = htfCandles.filter(c => c && c.high && c.low && c.close);
  const ltf = ltfCandles.filter(c => c && c.high && c.low && c.close);

  if (htf.length < 20 || ltf.length < 50) {
    return { warming: true, reason: "Warming up: Need more HTF and LTF data." };
  }

  // 1. CRT RANGE (HTF High / Low / EQ)
  const htfHigh = Math.max(...htf.slice(-20).map(c => c.high));
  const htfLow = Math.min(...htf.slice(-20).map(c => c.low));
  const htfEQ = (htfHigh + htfLow) / 2;

  // 2. FIND THE SWEEP (Manipulation)
  let sweep = null;
  for (let i = ltf.length - 1; i > ltf.length - 40; i--) {
    const c = ltf[i];
    if (c.high > htfHigh && c.close < htfHigh) {
      sweep = { index: i, side: "bearish", extreme: c.high, level: htfHigh };
      break;
    }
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

  // 3. FIND THE IDM (Inducement / Bait)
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

  // 4. FIND MSS & FVG (SMC Confirmation)
  let mss = null;
  let fvg = null;
  
  if (sweep.side === "bearish") {
    // Find a swing low before the sweep to break for MSS
    let refLow = null;
    for (let i = sweep.index - 1; i > sweep.index - 15; i--) {
      if (ltf[i].low < ltf[i-1].low && ltf[i].low < ltf[i+1].low) {
        refLow = ltf[i].low;
        break;
      }
    }
    if (refLow) {
      for (let i = sweep.index + 1; i < ltf.length; i++) {
        if (ltf[i].close < refLow) {
          mss = { index: i, level: refLow };
          // Find FVG after MSS
          for (let j = i; j < i + 5; j++) {
            if (ltf[j] && ltf[j-2] && ltf[j-2].low > ltf[j].high) {
              fvg = { high: ltf[j-2].low, low: ltf[j].high };
              break;
            }
          }
          break;
        }
      }
    }
  } else {
    // Find a swing high before the sweep to break for MSS
    let refHigh = null;
    for (let i = sweep.index - 1; i > sweep.index - 15; i--) {
      if (ltf[i].high > ltf[i-1].high && ltf[i].high > ltf[i+1].high) {
        refHigh = ltf[i].high;
        break;
      }
    }
    if (refHigh) {
      for (let i = sweep.index + 1; i < ltf.length; i++) {
        if (ltf[i].close > refHigh) {
          mss = { index: i, level: refHigh };
          // Find FVG after MSS
          for (let j = i; j < i + 5; j++) {
            if (ltf[j] && ltf[j-2] && ltf[j-2].high < ltf[j].low) {
              fvg = { high: ltf[j].low, low: ltf[j-2].high };
              break;
            }
          }
          break;
        }
      }
    }
  }

  // 5. WAIT FOR ENTRY TRIGGER
  const currentPrice = ltf[ltf.length - 1].close;
  
  // Entry logic: We want price to pull back into the FVG or IDM
  let isAtEntry = false;
  let entryPrice = null;

  if (fvg) {
    if (sweep.side === "bearish" && currentPrice >= fvg.low) {
      isAtEntry = true;
      entryPrice = currentPrice;
    } else if (sweep.side === "bullish" && currentPrice <= fvg.high) {
      isAtEntry = true;
      entryPrice = currentPrice;
    }
  } else if (idm) {
    if (sweep.side === "bearish" && currentPrice >= idm.level) {
      isAtEntry = true;
      entryPrice = currentPrice;
    } else if (sweep.side === "bullish" && currentPrice <= idm.level) {
      isAtEntry = true;
      entryPrice = currentPrice;
    }
  }

  if (!isAtEntry) {
    return {
      warming: false,
      ready: false,
      state: mss ? "WAITING_FOR_ENTRY" : "WAITING_FOR_MSS",
      reason: mss 
        ? `MSS confirmed at ${mss.level}. Waiting for price to pull back to FVG/IDM.`
        : `Sweep & IDM found. Waiting for MSS confirmation.`,
      sweep, idm, mss, fvg, htfHigh, htfLow, htfEQ
    };
  }

  // 6. DELIVER SIGNAL
  const range = htfHigh - htfLow;
  const buffer = range * 0.1;
  
  const sl = sweep.side === "bearish" ? sweep.extreme + buffer : sweep.extreme - buffer;
  const tp1 = htfEQ;
  const tp2 = sweep.side === "bearish" ? htfLow : htfHigh;
  
  const risk = Math.abs(entryPrice - sl);
  const reward = Math.abs(tp2 - entryPrice);
  const rr = risk > 0 ? (reward / risk).toFixed(2) : "0";

  return {
    warming: false,
    ready: true,
    state: "SIGNAL_READY",
    signal: {
      direction: sweep.side === "bearish" ? "SELL" : "BUY",
      entry: entryPrice,
      sl: sl,
      tp1: tp1,
      tp2: tp2,
      idm: idm ? idm.level : null,
      fvg: fvg,
      rr: rr,
      sweepLevel: sweep.level
    },
    sweep, idm, mss, fvg, htfHigh, htfLow, htfEQ
  };
}