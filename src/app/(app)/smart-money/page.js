"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { createClient } from "@/lib/supabaseClient";
import { formatPrice } from "@/lib/formatNumbers";
import PairPicker from "@/components/PairPicker";
import { toDerivSymbol } from "@/lib/derivSymbols";
import { subscribeCandles } from "@/lib/derivCandles";
import {
  subscribeMt5Candles,
  fetchSymbols,
  bridgeConfigured,
} from "@/lib/mt5Feed";
import { evaluateSmartMoneyBot } from "@/lib/smartMoneyEngine";

const STATUS = {
  idle: { label: "Idle", color: "text-gray-400", dot: "bg-gray-600" },
  connecting: { label: "Connecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  open: { label: "Live", color: "text-green-300", dot: "bg-green-500" },
  reconnecting: { label: "Reconnecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  error: { label: "Error", color: "text-red-300", dot: "bg-red-500" },
};

// HTF = H4 (14400s), LTF = M15 (900s)
const HTF_CONFIG = { key: "H4", granularity: 14400 };
const LTF_CONFIG = { key: "M15", granularity: 900 };

export default function SmartMoneyPage() {
  const supabase = createClient();

  const [feed, setFeed] = useState("mt5");
  const [pair, setPair] = useState("Volatility 80");
  const [symbol, setSymbol] = useState("VOL_80");

  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [symbolsMsg, setSymbolsMsg] = useState("");

  const [running, setRunning] = useState(false);
  const [conn, setConn] = useState({ state: "idle" });
  
  const [htfCandles, setHtfCandles] = useState([]);
  const [ltfCandles, setLtfCandles] = useState([]);
  const [lastUpdate, setLastUpdate] = useState(null);

  const htfDisconnectRef = useRef(null);
  const ltfDisconnectRef = useRef(null);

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
        symbol: sym, timeframe: HTF_CONFIG.key, count: 100, onCandles: onHtf, onStatus,
      });
      ltfDisconnectRef.current = subscribeMt5Candles({
        symbol: sym, timeframe: LTF_CONFIG.key, count: 300, onCandles: onLtf, onStatus,
      });
      return;
    }

    htfDisconnectRef.current = subscribeCandles({
      symbol: sym, granularity: HTF_CONFIG.granularity, count: 100, onCandles: onHtf, onStatus,
    });
    ltfDisconnectRef.current = subscribeCandles({
      symbol: sym, granularity: LTF_CONFIG.granularity, count: 300, onCandles: onLtf, onStatus,
    });
  }, [running, symbol, feed]);

  const evaluation = useMemo(() => {
    if (htfCandles.length === 0 && ltfCandles.length === 0) return null;
    return evaluateSmartMoneyBot({ htfCandles, ltfCandles });
  }, [htfCandles, ltfCandles]);

  const price = evaluation?.signal?.entry ?? (ltfCandles.length ? ltfCandles[ltfCandles.length - 1].close : null);
  const statusInfo = STATUS[conn.state] || STATUS.idle;
  const mappedSymbol = feed === "deriv" ? toDerivSymbol(pair) : null;

  return (
    <main className="min-h-screen p-4 md:p-6 bg-black text-white">
      <div className="max-w-3xl mx-auto space-y-5">
        
        <div>
          <h1 className="text-2xl font-bold text-amber-400">🏦 Smart Money IDM Bot</h1>
          <p className="text-gray-400 text-sm">
            Strict H4 Range → M15 Sweep → IDM → Trigger
          </p>
        </div>

        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 space-y-3">
          <div>
            <label className="block text-xs mb-1 text-gray-400">Feed</label>
            <div className="flex gap-2">
              <button
                type="button" onClick={() => setFeed("mt5")}
                className={`text-xs px-3 py-2 rounded-lg border ${
                  feed === "mt5" ? "bg-lime-600 border-lime-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"
                }`}
              >
                Headway (MT5)
              </button>
              <button
                type="button" onClick={() => setFeed("deriv")}
                className={`text-xs px-3 py-2 rounded-lg border ${
                  feed === "deriv" ? "bg-rose-700 border-rose-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"
                }`}
              >
                Deriv
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            {feed === "mt5" ? (
              <div>
                <label className="block text-xs mb-1 text-gray-400">Headway instrument</label>
                {mt5Symbols.length > 0 ? (
                  <select
                    value={symbol} onChange={(e) => setSymbol(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
                  >
                    {!mt5Symbols.some((s) => s.name === symbol) && symbol && (
                      <option value={symbol}>{symbol}</option>
                    )}
                    {mt5Symbols.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} {s.description ? `— ${s.description}` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text" value={symbol} onChange={(e) => setSymbol(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
                  />
                )}
              </div>
            ) : (
              <PairPicker value={pair} onChange={handlePairChange} label="Pair" />
            )}
          </div>

          {feed === "deriv" && (
            <div>
              <label className="block text-xs mb-1 text-gray-400">
                Deriv symbol {mappedSymbol ? <span className="text-gray-600">(auto)</span> : <span className="text-yellow-500">(not mapped)</span>}
              </label>
              <input
                type="text" value={symbol} onChange={(e) => setSymbol(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
              />
            </div>
          )}

          <div className="flex items-center justify-between flex-wrap gap-3 pt-2">
            <div className="flex gap-2">
              {running ? (
                <button
                  type="button" onClick={stop}
                  className="text-sm px-4 py-2 rounded-lg font-bold bg-red-800 hover:bg-red-700"
                >
                  ■ Stop Bot
                </button>
              ) : (
                <button
                  type="button" onClick={start}
                  className="text-sm px-4 py-2 rounded-lg font-bold bg-amber-600 hover:bg-amber-500 text-black"
                >
                  ▶ Start Bot
                </button>
              )}
            </div>
          </div>
          
          {symbolsMsg && feed === "mt5" && <p className="text-[11px] text-gray-500">{symbolsMsg}</p>}
        </div>

        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div>
              <p className="text-xs text-gray-500">Feed</p>
              <p className={`font-bold flex items-center gap-1.5 ${statusInfo.color}`}>
                <span className={`inline-block w-2 h-2 rounded-full ${statusInfo.dot}`} />
                {statusInfo.label}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Price</p>
              <p className="font-bold tabular-nums text-yellow-400">{formatPrice(price)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Candles (H4 / M15)</p>
              <p className="font-bold tabular-nums">{htfCandles.length} / {ltfCandles.length}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Last Update</p>
              <p className="font-bold text-gray-300">{lastUpdate ? lastUpdate.toLocaleTimeString() : "—"}</p>
            </div>
          </div>
        </div>

        {evaluation && !evaluation.warming && (
          <div className="space-y-4">
            <div className="p-6 rounded-xl border border-gray-800 bg-gray-900 text-center space-y-2">
              <h2 className="text-gray-400 text-sm uppercase tracking-wider">Current Status</h2>
              <p className={`text-2xl font-bold ${
                evaluation.state === "SIGNAL_READY" ? "text-green-400" :
                evaluation.state === "WAITING_FOR_ENTRY" ? "text-yellow-400" : "text-gray-500"
              }`}>
                {evaluation.state.replace(/_/g, " ")}
              </p>
              <p className="text-gray-400 text-sm">{evaluation.reason}</p>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-lg">
                <p className="text-xs text-gray-500">HTF High (BSL)</p>
                <p className="text-lg font-mono text-red-400">{formatPrice(evaluation.htfHigh)}</p>
              </div>
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-lg">
                <p className="text-xs text-gray-500">Equilibrium (EQ)</p>
                <p className="text-lg font-mono text-blue-400">{formatPrice(evaluation.htfEQ)}</p>
              </div>
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-lg">
                <p className="text-xs text-gray-500">HTF Low (SSL)</p>
                <p className="text-lg font-mono text-green-400">{formatPrice(evaluation.htfLow)}</p>
              </div>
            </div>

            {evaluation.sweep && (
              <div className="p-4 bg-gray-900 border border-amber-900/50 rounded-lg space-y-4">
                <h3 className="text-amber-400 font-bold border-b border-amber-900/50 pb-2">Liquidity Sweep</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500">Swept Level</p>
                    <p className="font-mono text-white">{formatPrice(evaluation.sweep.level)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Extreme Reached</p>
                    <p className="font-mono text-red-400">{formatPrice(evaluation.sweep.extreme)}</p>
                  </div>
                </div>

                {evaluation.idm && (
                  <div className="pt-4 border-t border-gray-800">
                    <h3 className="text-purple-400 font-bold mb-2">Inducement (IDM)</h3>
                    <p className="text-xs text-gray-500 mb-1">The pullback level we are waiting for:</p>
                    <p className="font-mono text-xl text-purple-300">{formatPrice(evaluation.idm.level)}</p>
                  </div>
                )}
              </div>
            )}

            {evaluation.ready && evaluation.signal && (
              <div className="p-6 bg-green-950/30 border-2 border-green-600 rounded-xl space-y-4">
                <div className="flex justify-between items-center">
                  <h2 className="text-xl font-bold text-green-400">🎯 ENTRY SIGNAL</h2>
                  <span className={`px-3 py-1 font-bold rounded ${evaluation.signal.direction === "BUY" ? "bg-green-600 text-black" : "bg-red-600 text-white"}`}>
                    {evaluation.signal.direction}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div>
                    <p className="text-xs text-green-600 font-bold">ENTRY</p>
                    <p className="text-lg font-mono text-white">{formatPrice(evaluation.signal.entry)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-red-500 font-bold">STOP LOSS</p>
                    <p className="text-lg font-mono text-white">{formatPrice(evaluation.signal.sl)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 font-bold">TP1 (EQ)</p>
                    <p className="text-lg font-mono text-white">{formatPrice(evaluation.signal.tp1)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-400 font-bold">TP2 (Opposite)</p>
                    <p className="text-lg font-mono text-white">{formatPrice(evaluation.signal.tp2)}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}