"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { subscribeCandles } from "@/lib/derivCandles";
import { subscribeMt5Candles, fetchSymbols, bridgeConfigured } from "@/lib/mt5Feed";
import { evaluateSequenceBoard } from "@/lib/sequenceBoardEngine";

const exactPrice = (v) => (v == null ? "—" : Number(v).toFixed(5).replace(/\.?0+$/, ""));

const STATUS = {
  idle: { label: "Idle", color: "text-gray-400", dot: "bg-gray-600" },
  connecting: { label: "Connecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  open: { label: "Live", color: "text-green-300", dot: "bg-green-500" },
  error: { label: "Error", color: "text-red-300", dot: "bg-red-500" },
};

const LTF_TFS = [
  { key: "M1", gran: 60 },
  { key: "M5", gran: 300 },
  { key: "M15", gran: 900 },
  { key: "M30", gran: 1800 },
  { key: "H1", gran: 3600 },
];

const HTF_TFS = [
  { key: "M15", gran: 900 },
  { key: "H1", gran: 3600 },
  { key: "H4", gran: 14400 },
  { key: "D1", gran: 86400 },
];

export default function SequenceBoardPage() {
  const [feed, setFeed] = useState("mt5");
  const [symbol, setSymbol] = useState("VOL_88");
  const [ltfKey, setLtfKey] = useState("M15");
  const [htfKey, setHtfKey] = useState("H1");
  const [rangeCandles, setRangeCandles] = useState(3);
  const [swingK, setSwingK] = useState(2);

  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [running, setRunning] = useState(false);
  const [conn, setConn] = useState({ state: "idle" });
  const [candles, setCandles] = useState([]);
  const [htfCandles, setHtfCandles] = useState([]);

  const ltfRef = useRef(null);
  const htfRef = useRef(null);

  const activeLtf = LTF_TFS.find((t) => t.key === ltfKey) || LTF_TFS[2];
  const activeHtf = HTF_TFS.find((t) => t.key === htfKey) || HTF_TFS[2];

  useEffect(() => {
    return () => {
      if (ltfRef.current) ltfRef.current();
      if (htfRef.current) htfRef.current();
    };
  }, []);

  useEffect(() => {
    if (feed !== "mt5") return;
    let cancelled = false;
    async function load() {
      if (!bridgeConfigured()) return;
      try {
        const list = await fetchSymbols();
        if (!cancelled) setMt5Symbols(list);
      } catch (e) {}
    }
    load();
    return () => { cancelled = true; };
  }, [feed]);

  const stop = useCallback(() => {
    if (ltfRef.current) { ltfRef.current(); ltfRef.current = null; }
    if (htfRef.current) { htfRef.current(); htfRef.current = null; }
    setRunning(false);
    setConn({ state: "idle" });
  }, []);

  const start = useCallback(() => {
    if (running) return;
    setCandles([]);
    setHtfCandles([]);
    setRunning(true);

    if (feed === "mt5") {
      ltfRef.current = subscribeMt5Candles({
        symbol, timeframe: activeLtf.key, count: 400,
        onCandles: setCandles, onStatus: setConn,
      });
      htfRef.current = subscribeMt5Candles({
        symbol, timeframe: activeHtf.key, count: 200,
        onCandles: setHtfCandles, onStatus: setConn,
      });
    } else {
      ltfRef.current = subscribeCandles({
        symbol, granularity: activeLtf.gran, count: 400,
        onCandles: setCandles, onStatus: setConn,
      });
      htfRef.current = subscribeCandles({
        symbol, granularity: activeHtf.gran, count: 200,
        onCandles: setHtfCandles, onStatus: setConn,
      });
    }
  }, [running, symbol, feed, activeLtf, activeHtf]);

  const board = useMemo(() => {
    if (candles.length === 0) return null;
    return evaluateSequenceBoard({ candles, htfCandles, rangeCandles, swingK });
  }, [candles, htfCandles, rangeCandles, swingK]);

  const statusInfo = STATUS[conn.state] || STATUS.idle;

  const stepColor = (state) =>
    state === "DONE"
      ? "bg-green-950/30 border-green-700 text-green-200"
      : state === "ACTIVE"
      ? "bg-amber-950/30 border-amber-600 text-amber-200"
      : "bg-gray-900/40 border-gray-800 text-gray-600";

  return (
    <main className="min-h-screen bg-black text-white p-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex justify-between items-end border-b border-gray-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-amber-400">🧭 APEX Sequence Board</h1>
            <p className="text-gray-400 text-sm mt-1">
              Pool → Sweep → RIDM → SIDM → MSS → FVG → Entry → Target
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-500">Current Price</p>
            <p className="text-xl font-mono font-bold text-yellow-400">
              {candles.length ? exactPrice(candles[candles.length - 1].close) : "—"}
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-gray-900 border border-gray-800 grid grid-cols-1 md:grid-cols-6 gap-4 items-end">
          <div>
            <label className="block text-xs text-gray-400 mb-1">Feed</label>
            <div className="flex gap-1">
              <button onClick={() => setFeed("mt5")} className={`flex-1 text-xs px-2 py-2 rounded-lg border ${feed === "mt5" ? "bg-lime-600 border-lime-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"}`}>MT5</button>
              <button onClick={() => setFeed("deriv")} className={`flex-1 text-xs px-2 py-2 rounded-lg border ${feed === "deriv" ? "bg-rose-700 border-rose-500 text-white font-bold" : "bg-black border-gray-700 text-gray-300"}`}>Deriv</button>
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs text-gray-400 mb-1">Symbol</label>
            {mt5Symbols.length > 0 && feed === "mt5" ? (
              <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono">
                {mt5Symbols.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            ) : (
              <input value={symbol} onChange={(e) => setSymbol(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono" />
            )}
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">LTF</label>
            <select value={ltfKey} onChange={(e) => setLtfKey(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {LTF_TFS.map((t) => <option key={t.key} value={t.key}>{t.key}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">HTF Range</label>
            <select value={htfKey} onChange={(e) => setHtfKey(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {HTF_TFS.map((t) => <option key={t.key} value={t.key}>{t.key}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Range Candles</label>
            <select value={rangeCandles} onChange={(e) => setRangeCandles(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              <option value={1}>1</option><option value={2}>2</option><option value={3}>3</option>
            </select>
          </div>

          <div className="md:col-span-6 flex justify-between items-center pt-2 border-t border-gray-800">
            <div className="flex items-center gap-2">
              <span className={`inline-block w-2 h-2 rounded-full ${statusInfo.dot}`} />
              <span className={`text-xs font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
              <span className="text-xs text-gray-500 ml-2">LTF: {candles.length} | HTF: {htfCandles.length}</span>
            </div>
            {running ? (
              <button onClick={stop} className="text-sm px-4 py-2 rounded-lg font-bold bg-red-800 hover:bg-red-700">■ Stop Board</button>
            ) : (
              <button onClick={start} className="text-sm px-4 py-2 rounded-lg font-bold bg-amber-600 hover:bg-amber-500 text-black">▶ Start Board</button>
            )}
          </div>
        </div>

        {board && !board.warming && (
          <>
            <div className="p-4 rounded-xl bg-gray-900 border border-gray-800 flex justify-between items-center">
              <div>
                <p className="text-xs text-gray-400 uppercase">Overall Status</p>
                <p className="text-2xl font-bold text-amber-300">{board.overallState}</p>
              </div>
              <div className="text-right text-xs space-y-1">
                <p><span className="text-gray-500">Bias Zone:</span> <span className="font-bold">{board.inPremium ? "PREMIUM" : "DISCOUNT"}</span></p>
                <p><span className="text-gray-500">Range:</span> <span className="font-mono">{exactPrice(board.rangeLow)} – {exactPrice(board.rangeHigh)}</span></p>
                <p><span className="text-gray-500">EQ:</span> <span className="font-mono">{exactPrice(board.ce)}</span></p>
                <p><span className="text-gray-500">Session:</span> <span className={board.session.isKillzone ? "text-green-400 font-bold" : "text-yellow-500"}>{board.session.label}</span></p>
                {board.rangeSource && (
                  <p className="text-[10px] text-gray-500">Source: {board.rangeSource}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {board.steps.map((s) => (
                <div key={s.key} className={`p-4 rounded-xl border ${stepColor(s.state)}`}>
                  <div className="flex justify-between items-center mb-1">
                    <p className="text-xs font-bold">{s.label}</p>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-black/40">
                      {s.state}
                    </span>
                  </div>
                  <p className="text-xs opacity-90 mt-1">{s.detail}</p>
                  {s.level != null && (
                    <p className="font-mono text-sm mt-2">{exactPrice(s.level)}</p>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </main>
  );
}