"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import PairPicker from "@/components/PairPicker";
import { toDerivSymbol } from "@/lib/derivSymbols";
import { subscribeCandles } from "@/lib/derivCandles";
import {
  subscribeMt5Candles,
  fetchSymbols,
  bridgeConfigured,
} from "@/lib/mt5Feed";
import { evaluateSmartMoneyBot } from "@/lib/smartMoneyEngine";

// Custom exact price formatter (shows up to 5 decimals, removing trailing zeros)
const exactPrice = (val) => {
  if (val == null) return "—";
  return Number(val).toFixed(5).replace(/\.?0+$/, "");
};

const STATUS = {
  idle: { label: "Idle", color: "text-gray-400", dot: "bg-gray-600" },
  connecting: { label: "Connecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  open: { label: "Live", color: "text-green-300", dot: "bg-green-500" },
  reconnecting: { label: "Reconnecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  error: { label: "Error", color: "text-red-300", dot: "bg-red-500" },
};

const HTF_OPTIONS = [
  { key: "D1", label: "Daily (D1)", granularity: 86400 },
  { key: "H4", label: "4 Hour (H4)", granularity: 14400 },
  { key: "H1", label: "1 Hour (H1)", granularity: 3600 },
];

const LTF_OPTIONS = [
  { key: "M15", label: "15 Minute (M15)", granularity: 900 },
  { key: "M5", label: "5 Minute (M5)", granularity: 300 },
  { key: "M1", label: "1 Minute (M1)", granularity: 60 },
];

export default function SmartMoneyPage() {
  const [feed, setFeed] = useState("mt5");
  const [pair, setPair] = useState("Volatility 80");
  const [symbol, setSymbol] = useState("VOL_80");
  
  const [htfKey, setHtfKey] = useState("H4");
  const [ltfKey, setLtfKey] = useState("M15");

  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [symbolsMsg, setSymbolsMsg] = useState("");

  const [running, setRunning] = useState(false);
  const [conn, setConn] = useState({ state: "idle" });
  
  const [htfCandles, setHtfCandles] = useState([]);
  const [ltfCandles, setLtfCandles] = useState([]);
  const [lastUpdate, setLastUpdate] = useState(null);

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
    let cancelled = false;
    async function loadSymbols() {
      if (!bridgeConfigured()) {
        setSymbolsMsg("Bridge URL not set — add NEXT_PUBLIC_MT5_BRIDGE_URL to your env.");
        return;
      }
      setSymbolsMsg("Loading Headway instruments…");
      try {
        const list = await fetchSymbols();
        if (cancelled) return;
        setMt5Symbols(list);
        setSymbolsMsg(
          list.length
            ? `${list.length} instruments available from MT5.`
            : "Bridge returned no instruments."
        );
      } catch (e) {
        if (cancelled) return;
        setSymbolsMsg(`Could not load instruments: ${e.message}`);
      }
    }
    loadSymbols();
    return () => { cancelled = true; };
  }, [feed]);

  const selectedMeta = useMemo(
    () => mt5Symbols.find((s) => s.name === symbol) || null,
    [mt5Symbols, symbol]
  );

  useEffect(() => {
    if (feed !== "mt5" || mt5Symbols.length === 0) return;
    if (mt5Symbols.some((s) => s.name === symbol)) return;
    const preferred = mt5Symbols.find((s) => /^VOL/i.test(s.name)) || mt5Symbols[0];
    setSymbol(preferred.name);
  }, [feed, mt5Symbols, symbol]);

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
    if (!symbol || !symbol.trim()) {
      setConn({ state: "error", error: "Pick an instrument first." });
      return;
    }

    setHtfCandles([]);
    setLtfCandles([]);
    setRunning(true);

    const sym = symbol.trim();
    const onHtf = (c) => { setHtfCandles(c); setLastUpdate(new Date()); };
    const onLtf = (c) => { setLtfCandles(c); setLastUpdate(new Date()); };
    const onStatus = (s) => setConn(s);

    if (feed === "mt5") {
      htfDisconnectRef.current = subscribeMt5Candles({
        symbol: sym, timeframe: activeHtf.key, count: 100, onCandles: onHtf, onStatus,
      });
      ltfDisconnectRef.current = subscribeMt5Candles({
        symbol: sym, timeframe: activeLtf.key, count: 300, onCandles: onLtf, onStatus,
      });
      return;
    }

    htfDisconnectRef.current = subscribeCandles({
      symbol: sym, granularity: activeHtf.granularity, count: 100, onCandles: onHtf, onStatus,
    });
    ltfDisconnectRef.current = subscribeCandles({
      symbol: sym, granularity: activeLtf.granularity, count: 300, onCandles: onLtf, onStatus,
    });
  }, [running, symbol, feed, activeHtf, activeLtf]);

  const evaluation = useMemo(() => {
    if (htfCandles.length === 0 && ltfCandles.length === 0) return null;
    return evaluateSmartMoneyBot({ htfCandles, ltfCandles });
  }, [htfCandles, ltfCandles]);

  const price = evaluation?.signal?.entry ?? (ltfCandles.length ? ltfCandles[ltfCandles.length - 1].close : null);
  const statusInfo = STATUS[conn.state] || STATUS.idle;

  const hasSweep = !!evaluation?.sweep;
  const hasIdm = !!evaluation?.idm;
  const isReady = evaluation?.state === "SIGNAL_READY";

  return (
    <main className="min-h-screen p-4 md:p-6 bg-black text-white font-sans">
      <div className="max-w-5xl mx-auto space-y-5">
        
        {/* Header */}
        <div className="flex justify-between items-end border-b border-gray-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-amber-400">🏦 Smart Money IDM Bot</h1>
            <p className="text-gray-400 text-sm mt-1">
              Strict Liquidity Sequence: {activeHtf.key} Range → {activeLtf.key} Sweep → IDM → Trigger
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-500">Current Price</p>
            <p className="text-xl font-mono font-bold text-yellow-400">{exactPrice(price)}</p>
          </div>
        </div>

        {/* Configuration Panel */}
        <div className="p-4 rounded-xl bg-gray-900 border border-gray-800 grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs mb-1 text-gray-400">Data Feed</label>
            <div className="flex gap-1">
              <button
                type="button" onClick={() => setFeed("mt5")}
                className={`flex-1 text-xs px-2 py-2 rounded-lg border ${
                  feed === "mt5" ? "bg-lime-600 border-lime-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"
                }`}
              >MT5</button>
              <button
                type="button" onClick={() => setFeed("deriv")}
                className={`flex-1 text-xs px-2 py-2 rounded-lg border ${
                  feed === "deriv" ? "bg-rose-700 border-rose-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"
                }`}
              >Deriv</button>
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
            <label className="block text-xs mb-1 text-gray-400">HTF Range (Liquidity)</label>
            <select value={htfKey} onChange={(e) => setHtfKey(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {HTF_OPTIONS.map((o) => (<option key={o.key} value={o.key}>{o.label}</option>))}
            </select>
          </div>

          <div>
            <label className="block text-xs mb-1 text-gray-400">LTF Entry (Sweep/MSS)</label>
            <select value={ltfKey} onChange={(e) => setLtfKey(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {LTF_OPTIONS.map((o) => (<option key={o.key} value={o.key}>{o.label}</option>))}
            </select>
          </div>

          <div className="md:col-span-4 flex items-center justify-between pt-2 border-t border-gray-800">
            <div className="flex items-center gap-2">
              <span className={`inline-block w-2 h-2 rounded-full ${statusInfo.dot}`} />
              <span className={`text-xs font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
              <span className="text-xs text-gray-500 ml-2">| HTF Bars: {htfCandles.length} | LTF Bars: {ltfCandles.length}</span>
            </div>
            {running ? (
              <button type="button" onClick={stop} className="text-sm px-4 py-2 rounded-lg font-bold bg-red-800 hover:bg-red-700">■ Stop Bot</button>
            ) : (
              <button type="button" onClick={start} className="text-sm px-4 py-2 rounded-lg font-bold bg-amber-600 hover:bg-amber-500 text-black">▶ Start Bot</button>
            )}
          </div>
        </div>

        {/* Live Dashboard */}
        {evaluation && !evaluation.warming && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            
            {/* Left Column: Market Structure */}
            <div className="space-y-4">
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                <h3 className="text-xs uppercase text-gray-400 font-bold mb-3 tracking-wider">Liquidity Map ({activeHtf.key})</h3>
                <div className="space-y-3">
                  <div className="flex justify-between items-center bg-red-950/20 p-2 rounded border border-red-900/30">
                    <span className="text-xs text-red-400">Buy-side Liquidity (BSL)</span>
                    <span className="font-mono text-red-300">{exactPrice(evaluation.htfHigh)}</span>
                  </div>
                  <div className="flex justify-between items-center bg-blue-950/20 p-2 rounded border border-blue-900/30">
                    <span className="text-xs text-blue-400">Equilibrium (EQ)</span>
                    <span className="font-mono text-blue-300">{exactPrice(evaluation.htfEQ)}</span>
                  </div>
                  <div className="flex justify-between items-center bg-green-950/20 p-2 rounded border border-green-900/30">
                    <span className="text-xs text-green-400">Sell-side Liquidity (SSL)</span>
                    <span className="font-mono text-green-300">{exactPrice(evaluation.htfLow)}</span>
                  </div>
                </div>
              </div>

              <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                <h3 className="text-xs uppercase text-gray-400 font-bold mb-3 tracking-wider">Sequence Progress</h3>
                <div className="space-y-2 relative before:absolute before:inset-0 before:ml-2 before:-translate-x-px before:h-full before:w-0.5 before:bg-gray-800">
                  <div className={`relative flex items-center gap-3 ${hasSweep ? "text-amber-400" : "text-gray-500"}`}>
                    <div className={`h-4 w-4 rounded-full border-2 bg-black ${hasSweep ? "border-amber-400" : "border-gray-700"}`} />
                    <span className="text-xs font-bold">1. Sweep Detected</span>
                  </div>
                  <div className={`relative flex items-center gap-3 ${hasIdm ? "text-purple-400" : "text-gray-500"}`}>
                    <div className={`h-4 w-4 rounded-full border-2 bg-black ${hasIdm ? "border-purple-400" : "border-gray-700"}`} />
                    <span className="text-xs font-bold">2. IDM Formed</span>
                  </div>
                  <div className={`relative flex items-center gap-3 ${isReady ? "text-green-400" : "text-gray-500"}`}>
                    <div className={`h-4 w-4 rounded-full border-2 bg-black ${isReady ? "border-green-400" : "border-gray-700"}`} />
                    <span className="text-xs font-bold">3. Entry Triggered</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Center/Right Column: Details & Status */}
            <div className="md:col-span-2 space-y-4">
              
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                <h3 className="text-xs uppercase text-gray-400 font-bold mb-3 tracking-wider">Current Bot Status</h3>
                <div className={`p-3 rounded-lg border ${
                  evaluation.state === "SIGNAL_READY" ? "bg-green-950/30 border-green-700 text-green-300" :
                  evaluation.state === "WAITING_FOR_ENTRY" ? "bg-yellow-950/30 border-yellow-700 text-yellow-300" :
                  "bg-gray-950 border-gray-800 text-gray-400"
                }`}>
                  <p className="text-sm font-bold">{evaluation.state.replace(/_/g, " ")}</p>
                  <p className="text-xs mt-1 opacity-80">{evaluation.reason}</p>
                </div>
              </div>

              {evaluation.sweep && (
                <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl grid grid-cols-1 md:grid-cols-2 gap-4">
                  
                  <div className="space-y-3 border-r border-gray-800 pr-2">
                    <h3 className="text-xs uppercase text-amber-400 font-bold tracking-wider">Sweep ({activeLtf.key})</h3>
                    <div>
                      <p className="text-xs text-gray-500">Side</p>
                      <p className="font-mono text-white">{evaluation.sweep.side.toUpperCase()}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500">Exact Stripped Price</p>
                      <p className="font-mono text-red-400 text-lg">{exactPrice(evaluation.sweep.extreme)}</p>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <h3 className="text-xs uppercase text-purple-400 font-bold tracking-wider">Inducement (IDM)</h3>
                    {evaluation.idm ? (
                      <div>
                        <p className="text-xs text-gray-500">Formed At</p>
                        <p className="font-mono text-purple-300 text-lg">{exactPrice(evaluation.idm.level)}</p>
                        <p className="text-[10px] text-gray-500 mt-1 italic">Waiting for price to pull back here</p>
                      </div>
                    ) : (
                      <p className="text-xs text-gray-600 italic">Waiting for IDM to form...</p>
                    )}
                  </div>
                </div>
              )}

              {/* Full Signal Ticket */}
              {isReady && evaluation.signal && (
                <div className="p-5 bg-green-950/20 border-2 border-green-600 rounded-xl space-y-3">
                  <div className="flex justify-between items-center border-b border-green-800/50 pb-2">
                    <h2 className="text-lg font-bold text-green-400">🎯 FULL SIGNAL TICKET</h2>
                    <span className={`px-3 py-1 font-bold text-sm rounded ${evaluation.signal.direction === "BUY" ? "bg-green-600 text-black" : "bg-red-600 text-white"}`}>
                      {evaluation.signal.direction}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    <div>
                      <p className="text-xs text-green-500 font-bold mb-1">ENTRY PRICE</p>
                      <p className="text-lg font-mono text-white">{exactPrice(evaluation.signal.entry)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-red-500 font-bold mb-1">STOP LOSS</p>
                      <p className="text-lg font-mono text-white">{exactPrice(evaluation.signal.sl)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 font-bold mb-1">RISK:REWARD</p>
                      <p className="text-lg font-mono text-blue-300">1:{evaluation.signal.rr}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 font-bold mb-1">TP1 (EQ)</p>
                      <p className="text-lg font-mono text-gray-200">{exactPrice(evaluation.signal.tp1)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-400 font-bold mb-1">TP2 (Opposite)</p>
                      <p className="text-lg font-mono text-gray-200">{exactPrice(evaluation.signal.tp2)}</p>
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