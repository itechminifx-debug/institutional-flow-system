"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { subscribeCandles } from "@/lib/derivCandles";
import { subscribeMt5Candles } from "@/lib/mt5Feed";
import { evaluateOracleBot } from "@/lib/oracleEngine";

const exactPrice = (val) => {
  if (val == null) return "—";
  return Number(val).toFixed(5).replace(/\.?0+$/, "");
};

export default function OracleMasterPage() {
  const [feed, setFeed] = useState("mt5");
  const [symbol, setSymbol] = useState("VOL_88");
  const [timeframe, setTimeframe] = useState("M15");
  const [running, setRunning] = useState(false);
  const [candles, setCandles] = useState([]);
  const disconnectRef = useRef(null);

  useEffect(() => {
    return () => { if (disconnectRef.current) disconnectRef.current(); };
  }, []);

  const start = useCallback(() => {
    if (running) return;
    setCandles([]);
    setRunning(true);

    if (feed === "mt5") {
      disconnectRef.current = subscribeMt5Candles({
        symbol: symbol, timeframe: timeframe, count: 300,
        onCandles: (c) => setCandles(c),
        onStatus: () => {},
      });
    } else {
      disconnectRef.current = subscribeCandles({
        symbol: symbol, granularity: 900, count: 300,
        onCandles: (c) => setCandles(c),
        onStatus: () => {},
      });
    }
  }, [running, symbol, feed, timeframe]);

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
        <div className="bg-gray-900 border border-gray-800 p-4 rounded-xl flex flex-wrap gap-4 items-end">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Symbol</label>
            <input type="text" value={symbol} onChange={(e) => setSymbol(e.target.value)} className="bg-black border border-gray-700 rounded px-3 py-2 text-sm font-mono" />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1">Timeframe</label>
            <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className="bg-black border border-gray-700 rounded px-3 py-2 text-sm">
              <option value="M15">M15</option>
              <option value="M5">M5</option>
              <option value="H1">H1</option>
            </select>
          </div>
          {running ? (
            <button onClick={() => { disconnectRef.current(); setRunning(false); }} className="ml-auto px-4 py-2 bg-red-700 rounded font-bold text-sm">Stop</button>
          ) : (
            <button onClick={start} className="ml-auto px-4 py-2 bg-amber-600 rounded font-bold text-sm text-black">Analyze Market</button>
          )}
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
                    <span className="font-mono text-yellow-400">{exactPrice(evaluation.signal.entry)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Stop Loss</span>
                    <span className="font-mono text-red-400">{exactPrice(evaluation.signal.sl)}</span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Take Profit</span>
                    <span className="font-mono text-green-400">{exactPrice(evaluation.signal.tp)}</span>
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