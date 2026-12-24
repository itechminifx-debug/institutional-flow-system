"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { subscribeCandles } from "@/lib/derivCandles";
import { subscribeMt5Candles, fetchSymbols, bridgeConfigured } from "@/lib/mt5Feed";
import { detectAllIdms } from "@/lib/idmDetectorEngine";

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

const TIMEFRAMES = [
  { key: "M1", gran: 60 },
  { key: "M5", gran: 300 },
  { key: "M15", gran: 900 },
  { key: "M30", gran: 1800 },
  { key: "H1", gran: 3600 },
  { key: "H4", gran: 14400 },
];

export default function IdmDetectorPage() {
  const [feed, setFeed] = useState("mt5");
  const [symbol, setSymbol] = useState("VOL_88");
  const [tfKey, setTfKey] = useState("M15");
  const [swingK, setSwingK] = useState(2);

  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [running, setRunning] = useState(false);
  const [conn, setConn] = useState({ state: "idle" });
  const [candles, setCandles] = useState([]);

  const [autoAlert, setAutoAlert] = useState(true);
  const [alertLog, setAlertLog] = useState([]);

  const disconnectRef = useRef(null);
  const formedKeysRef = useRef(new Set());   // IDMs we've already alerted as formed
  const sweptKeysRef  = useRef(new Set());   // IDMs we've already alerted as swept
  const activeSeenRef = useRef(new Set());   // IDMs we've seen ACTIVE during this session

  const activeTf = TIMEFRAMES.find((t) => t.key === tfKey) || TIMEFRAMES[2];

  useEffect(() => {
    return () => { if (disconnectRef.current) disconnectRef.current(); };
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
    if (disconnectRef.current) { disconnectRef.current(); disconnectRef.current = null; }
    setRunning(false);
    setConn({ state: "idle" });
  }, []);

  const start = useCallback(() => {
    if (running) return;
    formedKeysRef.current = new Set();
    sweptKeysRef.current  = new Set();
    activeSeenRef.current = new Set();
    setCandles([]);
    setRunning(true);

    if (feed === "mt5") {
      disconnectRef.current = subscribeMt5Candles({
        symbol, timeframe: activeTf.key, count: 400,
        onCandles: setCandles, onStatus: setConn,
      });
    } else {
      disconnectRef.current = subscribeCandles({
        symbol, granularity: activeTf.gran, count: 400,
        onCandles: setCandles, onStatus: setConn,
      });
    }
  }, [running, symbol, feed, activeTf]);

  const result = useMemo(() => {
    if (candles.length === 0) return null;
    return detectAllIdms(candles, swingK);
  }, [candles, swingK]);

  const sendAlert = useCallback(async (event, idm) => {
    const payload = {
      event,
      pair: symbol,
      symbol,
      feed: feed === "mt5" ? "MT5 (Headway)" : "Deriv",
      timeframe: tfKey,
      type: idm.type,
      level: exactPrice(idm.level),
      zone: idm.zone,
      twin: !!idm.twin,
      doubleFlip: !!idm.doubleFlip,
      twinLevel: idm.twinLevel ? exactPrice(idm.twinLevel) : null,
    };
    try {
      const res = await fetch("/api/alerts/idm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      const prefix = event === "swept" ? "⚡" : "✓";
      if (data.ok) {
        setAlertLog((log) => [
          { time: new Date().toLocaleTimeString(), text: `${prefix} ${event.toUpperCase()} ${idm.type} @ ${exactPrice(idm.level)}` },
          ...log.slice(0, 9),
        ]);
      } else {
        setAlertLog((log) => [
          { time: new Date().toLocaleTimeString(), text: `✗ Failed (${event}): ${data.error || "Telegram error"}` },
          ...log.slice(0, 9),
        ]);
      }
    } catch (e) {
      setAlertLog((log) => [
        { time: new Date().toLocaleTimeString(), text: `✗ ${e.message}` },
        ...log.slice(0, 9),
      ]);
    }
  }, [symbol, tfKey, feed]);

  // Alert on NEW active IDMs
  useEffect(() => {
    if (!autoAlert || !result || result.warming) return;
    result.current.forEach((idm) => {
      const key = `${symbol}|${tfKey}|${idm.type}|${idm.index}|${idm.level}`;
      activeSeenRef.current.add(key);
      if (formedKeysRef.current.has(key)) return;
      formedKeysRef.current.add(key);
      sendAlert("formed", idm);
    });
  }, [autoAlert, result, symbol, tfKey, sendAlert]);

  // Alert on IDMs that became SWEPT
  useEffect(() => {
    if (!autoAlert || !result || result.warming) return;
    result.previous.forEach((idm) => {
      const key = `${symbol}|${tfKey}|${idm.type}|${idm.index}|${idm.level}`;
      if (sweptKeysRef.current.has(key)) return;
      // Only alert "swept" for IDMs we've seen as ACTIVE during this session
      if (!activeSeenRef.current.has(key)) return;
      sweptKeysRef.current.add(key);
      sendAlert("swept", idm);
    });
  }, [autoAlert, result, symbol, tfKey, sendAlert]);

  const statusInfo = STATUS[conn.state] || STATUS.idle;

  const IdmRow = ({ idm, current }) => (
    <div className={`p-2 rounded border text-xs ${
      idm.type === "RIDM"
        ? current ? "bg-red-950/30 border-red-700 text-red-200" : "bg-gray-900/50 border-gray-800 text-gray-500"
        : current ? "bg-green-950/30 border-green-700 text-green-200" : "bg-gray-900/50 border-gray-800 text-gray-500"
    }`}>
      <div className="flex justify-between items-center">
        <span className="font-bold">
          {idm.type === "RIDM" ? "🔻 RIDM" : "🔼 SIDM"}
          {idm.twin && <span className="ml-2 text-amber-400">TWIN</span>}
          {idm.doubleFlip && <span className="ml-2 text-purple-400">DOUBLE-FLIP</span>}
        </span>
        <span className="font-mono">{exactPrice(idm.level)}</span>
      </div>
      <div className="flex justify-between mt-1 opacity-80">
        <span>{idm.zone}</span>
        <span className={`font-bold ${idm.swept ? "text-gray-500" : "text-amber-400"}`}>
          {idm.swept ? "SWEPT ✓" : "ACTIVE"}
        </span>
      </div>
      {idm.twin && (
        <p className="text-[10px] text-amber-500 mt-1">Twin level ≈ {exactPrice(idm.twinLevel)}</p>
      )}
    </div>
  );

  return (
    <main className="min-h-screen bg-black text-white p-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex justify-between items-end border-b border-gray-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-purple-400">🎯 IDM Detector</h1>
            <p className="text-gray-400 text-sm mt-1">
              Lists all previous + current Inducements · Telegram alerts on NEW IDM and SWEPT confirmation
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
            <label className="block text-xs text-gray-400 mb-1">Timeframe</label>
            <select value={tfKey} onChange={(e) => setTfKey(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {TIMEFRAMES.map((t) => <option key={t.key} value={t.key}>{t.key}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Swing Strength</label>
            <select value={swingK} onChange={(e) => setSwingK(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              <option value={1}>1 (tight)</option>
              <option value={2}>2 (balanced)</option>
              <option value={3}>3 (strict)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAlert}
                onChange={(e) => setAutoAlert(e.target.checked)}
                className="accent-purple-600"
              />
              Auto Telegram alert (Formed + Swept)
            </label>
            <button
              onClick={() =>
                sendAlert("formed", {
                  type: "RIDM",
                  level: candles.length ? candles[candles.length - 1].high : 0,
                  zone: "PREMIUM",
                  twin: false,
                  doubleFlip: false,
                })
              }
              className="text-[11px] px-2 py-1 rounded bg-gray-800 hover:bg-gray-700"
            >
              Send test alert
            </button>
          </div>

          <div className="md:col-span-6 flex justify-between items-center pt-2 border-t border-gray-800">
            <div className="flex items-center gap-2">
              <span className={`inline-block w-2 h-2 rounded-full ${statusInfo.dot}`} />
              <span className={`text-xs font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
              <span className="text-xs text-gray-500 ml-2">Candles: {candles.length}</span>
            </div>
            {running ? (
              <button onClick={stop} className="text-sm px-4 py-2 rounded-lg font-bold bg-red-800 hover:bg-red-700">■ Stop</button>
            ) : (
              <button onClick={start} className="text-sm px-4 py-2 rounded-lg font-bold bg-purple-700 hover:bg-purple-600">▶ Start Scan</button>
            )}
          </div>
        </div>

        {result && !result.warming && (
          <>
            <div className="grid grid-cols-3 gap-4">
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                <p className="text-xs text-gray-500">Range High</p>
                <p className="font-mono text-red-300">{exactPrice(result.rangeHigh)}</p>
              </div>
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                <p className="text-xs text-gray-500">Equilibrium (CE)</p>
                <p className="font-mono text-blue-300">{exactPrice(result.ce)}</p>
              </div>
              <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                <p className="text-xs text-gray-500">Range Low</p>
                <p className="font-mono text-green-300">{exactPrice(result.rangeLow)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 bg-gray-900 border border-purple-900/50 rounded-xl">
                <h3 className="text-sm font-bold text-purple-400 mb-3">
                  🟣 Current (Active) IDMs ({result.current.length})
                </h3>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {result.current.length === 0 && <p className="text-xs text-gray-600">No active IDMs.</p>}
                  {result.current.map((idm, i) => <IdmRow key={i} idm={idm} current />)}
                </div>
              </div>

              <div className="p-4 bg-gray-900 border border-gray-700 rounded-xl">
                <h3 className="text-sm font-bold text-gray-400 mb-3">
                  ⚪ Previous (Swept) IDMs ({result.previous.length})
                </h3>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {result.previous.length === 0 && <p className="text-xs text-gray-600">No previous IDMs.</p>}
                  {result.previous.map((idm, i) => <IdmRow key={i} idm={idm} current={false} />)}
                </div>
              </div>
            </div>
          </>
        )}

        {alertLog.length > 0 && (
          <div className="p-3 bg-gray-900 border border-gray-800 rounded-xl">
            <p className="text-xs uppercase text-gray-400 font-bold mb-2">Alert Log</p>
            <div className="space-y-1 max-h-32 overflow-y-auto text-[11px]">
              {alertLog.map((a, i) => (
                <div key={i} className="flex justify-between text-gray-400">
                  <span>{a.time}</span>
                  <span>{a.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}