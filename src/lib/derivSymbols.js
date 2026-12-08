// ============================================================
// DERIV SYMBOL MAP
// ============================================================
// Maps IFS pair-catalog names → Deriv WebSocket symbol codes.
// Anything not listed here has no reliable Deriv feed; the bot
// UI lets you type the exact symbol code manually.
// ============================================================

export const DERIV_SYMBOL_MAP = {
  // Volatility indices
  "Volatility 10": "R_10",
  "Volatility 25": "R_25",
  "Volatility 50": "R_50",
  "Volatility 75": "R_75",
  "Volatility 80": "R_80",
  "Volatility 100": "R_100",

  // Volatility (1s)
  "Volatility 10 (1s)": "1HZ10V",
  "Volatility 25 (1s)": "1HZ25V",
  "Volatility 50 (1s)": "1HZ50V",
  "Volatility 75 (1s)": "1HZ75V",
  "Volatility 100 (1s)": "1HZ100V",

  // Spikes
  "Boom 500": "BOOM500",
  "Boom 1000": "BOOM1000",
  "Crash 500": "CRASH500",
  "Crash 1000": "CRASH1000",

  // Step
  "Step Index": "stpRNG",
  "Step Index 200": "stpRNG2",
  "Step Index 300": "stpRNG3",

  // Jump
  "Jump 10": "JD10",
  "Jump 25": "JD25",
  "Jump 50": "JD50",
  "Jump 75": "JD75",
  "Jump 100": "JD100",

  // Metals / Forex (Deriv frx feed)
  XAUUSD: "frxXAUUSD",
  XAGUSD: "frxXAGUSD",
  EURUSD: "frxEURUSD",
  GBPUSD: "frxGBPUSD",
  USDJPY: "frxUSDJPY",
  USDCHF: "frxUSDCHF",
  AUDUSD: "frxAUDUSD",
  USDCAD: "frxUSDCAD",
  NZDUSD: "frxNZDUSD",
};

export function toDerivSymbol(pair) {
  if (!pair) return null;
  return DERIV_SYMBOL_MAP[pair] || null;
}
