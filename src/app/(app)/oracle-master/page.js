"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { subscribeCandles } from "@/lib/derivCandles";
import { subscribeMt5Candles, fetchSymbols, bridgeConfigured } from "@/lib/mt5Feed";
import { evaluateOracleBot } from "@/lib/oracleEngine";
import { formatPrice } from "@/lib/formatNumbers";

const exactPrice = (val) => {
  if (val == null) return "—";
  return Number(val).toFixed(5).replace(/\.?0+$/, "");
};

// Helper to categorize symbols dynamically
const categorizeSymbols = (symbols) => {
  const groups = {
    "Forex Majors": [],
    "Forex Crosses": [],
    "Metals": [],
    "Indices & Synthetics": [],
    "Crypto": [],
    "Other": [],
  };

  symbols.forEach((sym) => {
    const name = (sym.name || "").toUpperCase();
    const desc = (sym.description || "").toUpperCase();
    
    if (name.includes("XAU") || name.includes("XAG") || desc.includes("GOLD") || desc.includes("SILVER")) {
      groups["Metals"].push(sym);
    } else if (name.includes("BTC") || name.includes("ETH") || desc.includes("BITCOIN") || desc.includes("CRYPTO")) {
      groups["Crypto"].push(sym);
    } else if (name.includes("VOL") || name.includes("BOOM") || name.includes("CRASH") || name.includes("STEP") || name.includes("RANGE") || desc.includes("INDEX")) {
      groups["Indices & Synthetics"].push(sym);
    } else if (["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"].includes(name.slice(0, 3)) && name.length >= 6) {
      const isMajor = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF"].filter(base => name.includes(base)).length >= 2;
      if (isMajor && (name.startsWith("EURUSD") || name.startsWith("GBPUSD") || name.startsWith("USDJPY") || name.startsWith("USDCHF") || name.startsWith("AUDUSD") || name.startsWith("USDCAD") || name.startsWith("NZDUSD"))) {
        groups["Forex Majors"].push(sym);
      } else {
        groups["Forex Crosses"].push(sym);
      }
    } else {
      groups["Other"].push(sym);
    }
  });

  Object.keys(groups).forEach(key => {
    if (groups[key].length === 0) delete groups[key];
  });

  return groups;
};

export default function OracleMasterPage() {
  const [feed, setFeed] = useState("mt5");
  const [symbol, setSymbol] = useState("VOL_88");
  const [timeframe, setTimeframe] = useState("M15");
  const [running, setRunning] = useState(false);
  const [candles, setCandles] = useState([]);
  
  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [symbolsMsg, setSymbolsMsg] = useState("");
  
  const disconnectRef = useRef(null);

  // Load MT5 Symbols
  useEffect(() => {
    if (feed !== "mt5") return;
    let cancelled = false;
    async function loadSymbols() {
      if (!bridgeConfigured()) {
        setSymbolsMsg("Bridge URL not set.");
        return;
      }
      setSymbolsMsg("Loading Headway instruments…");
      try {
        const list = await fetchSymbols();
        if (cancelled) return;
        setMt5Symbols(list);
        setSymbolsMsg(list.length ? `${list.length} instruments available.` : "No instruments found.");
      } catch (e) {
        if (cancelled) return;
        setSymbolsMsg(`Error loading instruments: ${e.message}`);
      }
    }
    loadSymbols();
    return () => { cancelled = true; };
  }, [feed]);

  const groupedSymbols = useMemo(() => categorizeSymbols(mt5Symbols), [mt5Symbols]);

  useEffect(() => {
    return () => { if (disconnectRef.current) disconnectRef.current(); };
  }, []);

  const start = useCallback(() => {
    if (running) return;
    if (!symbol || !symbol.trim()) {
      setSymbolsMsg("Select a valid symbol first.");
      return;
    }

    setCandles([]);
    setRunning(true);

    if (feed === "mt5") {
      disconnectRef.current = subscribeMt5Candles({
        symbol: symbol.trim(), timeframe: timeframe, count: 300,
        onCandles: (c) => setCandles(c),
        onStatus: () => {},
      });
    } else {
      disconnectRef.current = subscribeCandles({
        symbol: symbol.trim(), granularity: 900, count: 300,
        onCandles: (c) => setCandles(c),
        onStatus: () => {},
      });
    }
  }, [running, symbol, feed, timeframe]);

  const stop = useCallback(() => {
    if (disconnectRef.current) { disconnectRef.current(); disconnectRef.current = null; }
    setRunning(false);
    setCandles([]);
  }, []);

  const evaluation = useMemo(() => {
    if (candles.length === 0) return null;
    return evaluateOracleBot({ candles });
  }, [candles]);

  return (
    <main className="min-h-screen bg-black text-white p-6 font-sans">
      <div className="max-w-4xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="border-b border-gray-800 pb-4 flex justify-between items-end">
          <div>
            <h1 className="text-2xl font-bold text-amber-500">🧠 Oracle Master AI</h1>
            <p className="text-gray-400 text-sm mt-1">Institutional Confluence & Market Engine</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-500">Current Price</p>
            <p className="text-xl font-mono font-bold text-yellow-400">
              {candles.length ? exactPrice(candles[candles.length - 1].close) : "—"}
            </p>
          </div>
        </div>

        {/* Controls */}
        <div className="bg-gray-900 border border-gray-800 p-4 rounded-xl space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            
            <div>
              <label className="block text-xs text-gray-400 mb-1">Data Feed</label>
              <div className="flex gap-1">
                <button onClick={() => setFeed("mt5")} className={`flex-1 text-xs px-2 py-2 rounded-lg border ${feed === "mt5" ? "bg-lime-600 border-lime-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"}`}>MT5</button>
                <button onClick={() => setFeed("deriv")} className={`flex-1 text-xs px-2 py-2 rounded-lg border ${feed === "deriv" ? "bg-rose-700 border-rose-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"}`}>Deriv</button>
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs text-gray-400 mb-1">Symbol (Categorized)</label>
              {feed === "mt5" ? (
                mt5Symbols.length > 0 ? (
                  <select
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
                  >
                    {Object.entries(groupedSymbols).map(([groupName, syms]) => (
                      <optgroup key={groupName} label={groupName}>
                        {syms.map((s) => (
                          <option key={s.name} value={s.name}>
                            {s.name} {s.description ? `— ${s.description}` : ""}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    placeholder="e.g. VOL_88 or EURUSD"
                    className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
                  />
                )
              ) : (
                <input
                  type="text"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  placeholder="e.g. R_75, frxXAUUSD"
                  className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
                />
              )}
            </div>

            <div>
              <label className="block text-xs text-gray-400 mb-1">Timeframe</label>
              <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className="w-full bg-black border border-gray-700 rounded px-3 py-2 text-sm">
                <option value="M15">M15</option>
                <option value="M5">M5</option>
                <option value="H1">H1</option>
              </select>
            </div>
          </div>

          <div className="flex justify-between items-center pt-2 border-t border-gray-800">
            <p className="text-xs text-gray-500">{symbolsMsg}</p>
            {running ? (
              <button onClick={stop} className="px-4 py-2 bg-red-700 rounded font-bold text-sm">■ Stop Oracle</button>
            ) : (
              <button onClick={start} className="px-4 py-2 bg-amber-600 rounded font-bold text-sm text-black hover:bg-amber-500">▶ Run Analysis</button>
            )}
          </div>
        </div>

        {/* Dashboard */}
        {evaluation && !evaluation.warming && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* Left: The Checklist */}
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-2">
              <h3 className="text-sm font-bold text-amber-400 border-b border-gray-800 pb-2 mb-2">Institutional Checklist ({evaluation.score}/100)</h3>
              {evaluation.reasons.map((r, i) => (
                <div key={i} className="text-xs text-gray-300 flex items-center gap-2 bg-black/40 p-2 rounded">
                  <span className="text-green-500">✔</span> {r}
                </div>
              ))}
            </div>

            {/* Right: The Verdict */}
            <div className="space-y-4">
              <div className={`p-4 rounded-xl border text-center ${
                evaluation.signal ? "bg-green-950/30 border-green-600" : "bg-gray-900 border-gray-800"
              }`}>
                <h3 className="text-xs text-gray-400 uppercase tracking-wider font-bold mb-2">Oracle Verdict</h3>
                <p className={`text-2xl font-bold ${evaluation.signal ? "text-green-400" : "text-gray-500"}`}>
                  {evaluation.status.replace(/_/g, " ")}
                </p>
              </div>

              {evaluation.signal && (
                <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 space-y-3">
                  <h3 className="text-sm font-bold text-green-400">🎯 Execution Plan</h3>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Direction</span>
                    <span className="font-bold text-white">{evaluation.signal.direction}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Entry</span>
                    <span className="font-mono text-yellow-400">{formatPrice(evaluation.signal.entry)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Stop Loss</span>
                    <span className="font-mono text-red-400">{formatPrice(evaluation.signal.sl)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Take Profit</span>
                    <span className="font-mono text-green-400">{formatPrice(evaluation.signal.tp)}</span>
                  </div>
                  <div className="flex justify-between text-xs border-t border-gray-800 pt-2 mt-2">
                    <span className="text-gray-400">Risk / Reward</span>
                    <span className="font-mono text-blue-400">1:{evaluation.signal.rr}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}