"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import PairPicker from "@/components/PairPicker";
import { toDerivSymbol } from "@/lib/derivSymbols";
import { subscribeCandles } from "@/lib/derivCandles";
import { subscribeMt5Candles, fetchSymbols, bridgeConfigured } from "@/lib/mt5Feed";
import { evaluateSrFlipBot } from "@/lib/srFlipEngine";

const exactPrice = (val) => {
  if (val == null) return "—";
  return Number(val).toFixed(5).replace(/\.?0+$/, "");
};

const STATUS = {
  idle: { label: "Idle", color: "text-gray-400", dot: "bg-gray-600" },
  connecting: { label: "Connecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  open: { label: "Live", color: "text-green-300", dot: "bg-green-500" },
  error: { label: "Error", color: "text-red-300", dot: "bg-red-500" },
};

const HTF_OPTIONS = [
  { key: "H4", label: "4 Hour (H4)", granularity: 14400 },
  { key: "H1", label: "1 Hour (H1)", granularity: 3600 },
];

const LTF_OPTIONS = [
  { key: "M15", label: "15 Minute (M15)", granularity: 900 },
  { key: "M5", label: "5 Minute (M5)", granularity: 300 },
];

export default function SrFlipPage() {
  const [feed, setFeed] = useState("mt5");
  const [pair, setPair] = useState("Volatility 80");
  const [symbol, setSymbol] = useState("VOL_88");
  
  const [htfKey, setHtfKey] = useState("H1");
  const [ltfKey, setLtfKey] = useState("M15");

  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [running, setRunning] = useState(false);
  const [conn, setConn] = useState({ state: "idle" });
  
  const [htfCandles, setHtfCandles] = useState([]);
  const [ltfCandles, setLtfCandles] = useState([]);

  const htfDisconnectRef = useRef(null);
  const ltfDisconnectRef = useRef(null);

  const activeHtf = HTF_OPTIONS.find((o) => o.key === htfKey);
  const activeLtf = LTF_OPTIONS.find((o) => o.key === ltfKey);

  useEffect(() => {
    return () => {
      if (htfDisconnectRef.current) htfDisconnectRef.current();
      if (ltfDisconnectRef.current) ltfDisconnectRef.current();
    };
  }, []);

  useEffect(() => {
    if (feed !== "mt5") return;
    async function load() {
      if (!bridgeConfigured()) return;
      try { setMt5Symbols(await fetchSymbols()); } catch (e) {}
    }
    load();
  }, [feed]);

  const handlePairChange = useCallback((p) => {
    setPair(p);
    const s = toDerivSymbol(p);
    if (s) setSymbol(s);
  }, []);

  const stop = useCallback(() => {
    if (htfDisconnectRef.current) { htfDisconnectRef.current(); htfDisconnectRef.current = null; }
    if (ltfDisconnectRef.current) { ltfDisconnectRef.current(); ltfDisconnectRef.current = null; }
    setRunning(false);
    setConn({ state: "idle" });
  }, []);

  const start = useCallback(() => {
    if (running) return;
    setHtfCandles([]);
    setLtfCandles([]);
    setRunning(true);

    const sym = symbol.trim();
    const onHtf = (c) => setHtfCandles(c);
    const onLtf = (c) => setLtfCandles(c);
    const onStatus = (s) => setConn(s);

    if (feed === "mt5") {
      htfDisconnectRef.current = subscribeMt5Candles({ symbol: sym, timeframe: activeHtf.key, count: 100, onCandles: onHtf, onStatus });
      ltfDisconnectRef.current = subscribeMt5Candles({ symbol: sym, timeframe: activeLtf.key, count: 300, onCandles: onLtf, onStatus });
      return;
    }
    htfDisconnectRef.current = subscribeCandles({ symbol: sym, granularity: activeHtf.granularity, count: 100, onCandles: onHtf, onStatus });
    ltfDisconnectRef.current = subscribeCandles({ symbol: sym, granularity: activeLtf.granularity, count: 300, onCandles: onLtf, onStatus });
  }, [running, symbol, feed, activeHtf, activeLtf]);

  const evaluation = useMemo(() => {
    if (htfCandles.length === 0 || ltfCandles.length === 0) return null;
    return evaluateSrFlipBot({ htfCandles, ltfCandles });
  }, [htfCandles, ltfCandles]);

  const price = evaluation?.signal?.entry ?? (ltfCandles.length ? ltfCandles[ltfCandles.length - 1].close : null);
  const statusInfo = STATUS[conn.state] || STATUS.idle;

  return (
    <main className="min-h-screen p-4 md:p-6 bg-black text-white font-sans">
      <div className="max-w-5xl mx-auto space-y-5">
        
        <div className="flex justify-between items-end border-b border-gray-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-purple-400">🔄 SR Flip + Divergence Bot</h1>
            <p className="text-gray-400 text-sm mt-1">
              H1 Zone Flip → M15 RSI Divergence → Entry
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-500">Current Price</p>
            <p className="text-xl font-mono font-bold text-yellow-400">{exactPrice(price)}</p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-gray-900 border border-gray-800 grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs mb-1 text-gray-400">Data Feed</label>
            <div className="flex gap-1">
              <button onClick={() => setFeed("mt5")} className={`flex-1 text-xs px-2 py-2 rounded-lg border ${feed === "mt5" ? "bg-lime-600 border-lime-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"}`}>MT5</button>
              <button onClick={() => setFeed("deriv")} className={`flex-1 text-xs px-2 py-2 rounded-lg border ${feed === "deriv" ? "bg-rose-700 border-rose-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"}`}>Deriv</button>
            </div>
          </div>
          <div>
            <label className="block text-xs mb-1 text-gray-400">Instrument</label>
            {feed === "mt5" ? (
              mt5Symbols.length > 0 ? (
                <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono">
                  {mt5Symbols.map((s) => (<option key={s.name} value={s.name}>{s.name}</option>))}
                </select>
              ) : (
                <input type="text" value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono" />
              )
            ) : (
              <PairPicker value={pair} onChange={handlePairChange} />
            )}
          </div>
          <div>
            <label className="block text-xs mb-1 text-gray-400">HTF (Major Zone)</label>
            <select value={htfKey} onChange={(e) => setHtfKey(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {HTF_OPTIONS.map((o) => (<option key={o.key} value={o.key}>{o.label}</option>))}
            </select>
          </div>
          <div>
            <label className="block text-xs mb-1 text-gray-400">LTF (Entry)</label>
            <select value={ltfKey} onChange={(e) => setLtfKey(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {LTF_OPTIONS.map((o) => (<option key={o.key} value={o.key}>{o.label}</option>))}
            </select>
          </div>
          <div className="md:col-span-4 flex items-center justify-between pt-2 border-t border-gray-800">
            <div className="flex items-center gap-2">
              <span className={`inline-block w-2 h-2 rounded-full ${statusInfo.dot}`} />
              <span className={`text-xs font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
            </div>
            {running ? (
              <button onClick={stop} className="text-sm px-4 py-2 rounded-lg font-bold bg-red-800 hover:bg-red-700">■ Stop Bot</button>
            ) : (
              <button onClick={start} className="text-sm px-4 py-2 rounded-lg font-bold bg-purple-600 hover:bg-purple-500 text-white">▶ Start Bot</button>
            )}
          </div>
        </div>

        {evaluation && !evaluation.warming && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl space-y-3">
              <h3 className="text-xs uppercase text-gray-400 font-bold tracking-wider">Major Zones ({activeHtf.key})</h3>
              <div className="flex justify-between items-center bg-gray-950 p-2 rounded border border-gray-800">
                <span className="text-xs text-purple-400">Major High (Resistance)</span>
                <span className="font-mono text-white">{exactPrice(evaluation.htfHigh)}</span>
              </div>
              <div className="flex justify-between items-center bg-gray-950 p-2 rounded border border-gray-800">
                <span className="text-xs text-purple-400">Major Low (Support)</span>
                <span className="font-mono text-white">{exactPrice(evaluation.htfLow)}</span>
              </div>
              <div className="flex justify-between items-center bg-gray-950 p-2 rounded border border-gray-800 mt-4">
                <span className="text-xs text-gray-400">Current RSI (14)</span>
                <span className={`font-mono font-bold ${evaluation.currentRsi > 70 ? "text-red-400" : evaluation.currentRsi < 30 ? "text-green-400" : "text-gray-300"}`}>
                  {evaluation.currentRsi}
                </span>
              </div>
            </div>

            <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl space-y-3">
              <h3 className="text-xs uppercase text-gray-400 font-bold tracking-wider">Status</h3>
              <div className={`p-3 rounded-lg border ${evaluation.ready ? "bg-green-950/30 border-green-700 text-green-300" : "bg-gray-950 border-gray-800 text-gray-400"}`}>
                <p className="text-sm font-bold">{evaluation.state.replace(/_/g, " ")}</p>
                <p className="text-xs mt-1 opacity-80">{evaluation.reason}</p>
              </div>

              {evaluation.ready && evaluation.signal && (
                <div className="p-4 bg-purple-950/20 border-2 border-purple-600 rounded-xl space-y-3 mt-4">
                  <div className="flex justify-between items-center border-b border-purple-800/50 pb-2">
                    <h2 className="text-lg font-bold text-purple-400">🎯 SR FLIP SIGNAL</h2>
                    <span className={`px-3 py-1 font-bold text-sm rounded ${evaluation.signal.direction === "BUY" ? "bg-green-600 text-black" : "bg-red-600 text-white"}`}>
                      {evaluation.signal.direction}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-xs text-green-500 font-bold mb-1">ENTRY</p>
                      <p className="text-lg font-mono text-white">{exactPrice(evaluation.signal.entry)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-red-500 font-bold mb-1">STOP LOSS</p>
                      <p className="text-lg font-mono text-white">{exactPrice(evaluation.signal.sl)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 font-bold mb-1">TAKE PROFIT</p>
                      <p className="text-lg font-mono text-gray-200">{exactPrice(evaluation.signal.tp)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 font-bold mb-1">RISK:REWARD</p>
                      <p className="text-lg font-mono text-blue-300">1:{evaluation.signal.rr}</p>
                    </div>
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