// ============================================================
// LIQUIDITY + INDUCEMENT ENGINE (Standalone System)
// ============================================================

function num(v) {
  const n = parseFloat(v);
  return isNaN(n) ? null : n;
}

export function calculateIdmModel({
  h4High,
  h4Low,
  idmLevel,
  arrayHigh,
  arrayLow,
  dolLevel,
}) {
  const h = num(h4High);
  const l = num(h4Low);
  const idm = num(idmLevel);
  const aHigh = num(arrayHigh);
  const aLow = num(arrayLow);
  const dol = num(dolLevel);

  if (h === null || l === null || idm === null) return null;

  const equilibrium = (h + l) / 2;
  
  // 1. Determine Direction based on IDM location vs Equilibrium (50% of 4H range)
  const direction = idm > equilibrium ? "short" : "long";

  // 2. Entry (Use Array if provided, else IDM level)
  let entry = idm;
  if (aHigh !== null && aLow !== null) {
    entry = direction === "short" ? aHigh : aLow;
  }

  // 3. Stop Loss (Beyond the IDM sweep, with a small buffer)
  const buffer = (h - l) * 0.05; // 5% of the 4H range
  const stopLoss = direction === "short" ? idm + buffer : idm - buffer;

  // 4. Take Profit (DOL)
  const takeProfit = dol !== null ? dol : (direction === "short" ? l : h);

  // 5. Calculate R:R
  let rr = null;
  if (entry && stopLoss && takeProfit) {
    const risk = Math.abs(entry - stopLoss);
    const reward = Math.abs(takeProfit - entry);
    if (risk > 0) rr = reward / risk;
  }

  return {
    direction,
    equilibrium,
    entry,
    stopLoss,
    takeProfit,
    rr,
    isValid: rr !== null && rr > 1.5, // Flag if the setup is mathematically viable
  };
}