"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { subscribeCandles } from "@/lib/derivCandles";
import { subscribeMt5Candles, fetchSymbols, bridgeConfigured } from "@/lib/mt5Feed";
import { evaluateApexLis } from "@/lib/apexLisEngine";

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

export default function ApexLisPage() {
  const [feed, setFeed] = useState("mt5");
  const [symbol, setSymbol] = useState("VOL_88");
  const [htfTf, setHtfTf] = useState("H4");
  const [ltfTf, setLtfTf] = useState("M15");
  const [rangeCandles, setRangeCandles] = useState(1);

  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [running, setRunning] = useState(false);
  const [conn, setConn] = useState({ state: "idle" });
  const [htfCandles, setHtfCandles] = useState([]);
  const [ltfCandles, setLtfCandles] = useState([]);

  const htfRef = useRef(null);
  const ltfRef = useRef(null);

  useEffect(() => {
    return () => {
      if (htfRef.current) htfRef.current();
      if (ltfRef.current) ltfRef.current();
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
    if (htfRef.current) { htfRef.current(); htfRef.current = null; }
    if (ltfRef.current) { ltfRef.current(); ltfRef.current = null; }
    setRunning(false);
    setConn({ state: "idle" });
  }, []);

  const start = useCallback(() => {
    if (running) return;
    setHtfCandles([]);
    setLtfCandles([]);
    setRunning(true);

    if (feed === "mt5") {
      htfRef.current = subscribeMt5Candles({
        symbol, timeframe: htfTf, count: 100,
        onCandles: setHtfCandles, onStatus: setConn,
      });
      ltfRef.current = subscribeMt5Candles({
        symbol, timeframe: ltfTf, count: 300,
        onCandles: setLtfCandles, onStatus: setConn,
      });
    } else {
      const granHtf = htfTf === "H4" ? 14400 : htfTf === "H1" ? 3600 : 86400;
      const granLtf = ltfTf === "M15" ? 900 : ltfTf === "M5" ? 300 : 60;
      htfRef.current = subscribeCandles({ symbol, granularity: granHtf, count: 100, onCandles: setHtfCandles, onStatus: setConn });
      ltfRef.current = subscribeCandles({ symbol, granularity: granLtf, count: 300, onCandles: setLtfCandles, onStatus: setConn });
    }
  }, [running, symbol, feed, htfTf, ltfTf]);

  const evaluation = useMemo(() => {
    if (htfCandles.length === 0 && ltfCandles.length === 0) return null;
    return evaluateApexLis({ htfCandles, ltfCandles, rangeCandles });
  }, [htfCandles, ltfCandles, rangeCandles]);

  const statusInfo = STATUS[conn.state] || STATUS.idle;
  const price = ltfCandles.length ? ltfCandles[ltfCandles.length - 1].close : null;

  const renderPool = (pool, colorClass) => (
    <div
      key={`${pool.type}-${pool.level}-${pool.index}`}
      className={`flex justify-between items-center text-xs p-1.5 rounded ${
        pool.swept ? "bg-gray-800/40 text-gray-500" : colorClass
      }`}
    >
      <span className="font-mono">{exactPrice(pool.level)}</span>
      <span className={`font-bold ${pool.swept ? "text-gray-500" : "text-amber-400"}`}>
        {pool.swept ? "SWEPT ✓" : "UNTAPPED"}
      </span>
    </div>
  );

  return (
    <main className="min-h-screen bg-black text-white p-6 font-sans">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex justify-between items-end border-b border-gray-800 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-cyan-400">💧 APEX LIS Bot</h1>
            <p className="text-gray-400 text-sm mt-1">
              Full Liquidity Map (BSL/SSL · ERL/IRL) → DOL Sweep → IDM → MSS → FVG → RB Entry
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-gray-500">Current Price</p>
            <p className="text-xl font-mono font-bold text-yellow-400">{exactPrice(price)}</p>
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
            <label className="block text-xs text-gray-400 mb-1">HTF</label>
            <select value={htfTf} onChange={(e) => setHtfTf(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              <option value="D1">D1</option>
              <option value="H4">H4</option>
              <option value="H1">H1</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">LTF</label>
            <select value={ltfTf} onChange={(e) => setLtfTf(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              <option value="M15">M15</option>
              <option value="M5">M5</option>
              <option value="M1">M1</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-gray-400 mb-1">Range Candles</label>
            <select value={rangeCandles} onChange={(e) => setRangeCandles(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              <option value={1}>1 Candle</option>
              <option value={2}>2 Candles</option>
              <option value={3}>3 Candles</option>
            </select>
          </div>

          <div className="md:col-span-6 flex justify-between items-center pt-2 border-t border-gray-800">
            <div className="flex items-center gap-2">
              <span className={`inline-block w-2 h-2 rounded-full ${statusInfo.dot}`} />
              <span className={`text-xs font-bold ${statusInfo.color}`}>{statusInfo.label}</span>
              <span className="text-xs text-gray-500 ml-2">HTF: {htfCandles.length} | LTF: {ltfCandles.length}</span>
            </div>
            {running ? (
              <button onClick={stop} className="text-sm px-4 py-2 rounded-lg font-bold bg-red-800 hover:bg-red-700">■ Stop Bot</button>
            ) : (
              <button onClick={start} className="text-sm px-4 py-2 rounded-lg font-bold bg-cyan-700 hover:bg-cyan-600">▶ Start Bot</button>
            )}
          </div>
        </div>

        {evaluation && !evaluation.warming && (
          <>
            {evaluation.dol && (
              <div className="p-4 rounded-xl border border-amber-800 bg-amber-950/20 flex justify-between items-center">
                <div>
                  <p className="text-xs uppercase text-amber-400 font-bold">Draw on Liquidity (DOL — External)</p>
                  <p className="text-lg font-mono text-white">{evaluation.dol.type} @ {exactPrice(evaluation.dol.level)}</p>
                </div>
                <span className={`px-3 py-1 rounded-full text-xs font-bold ${evaluation.dol.swept || evaluation.dolSweep ? "bg-green-700 text-white" : "bg-amber-700 text-black"}`}>
                  {evaluation.dol.swept || evaluation.dolSweep ? "SWEPT ✓" : "UNTAPPED"}
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="space-y-4">
                <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                  <h3 className="text-xs uppercase text-gray-400 font-bold mb-3 tracking-wider">Dealing Range ({rangeCandles} {htfTf})</h3>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between"><span className="text-red-400">Range High</span><span className="font-mono text-red-300">{exactPrice(evaluation.rangeHigh)}</span></div>
                    <div className="flex justify-between"><span className="text-blue-400">Equilibrium</span><span className="font-mono text-blue-300">{exactPrice(evaluation.ce)}</span></div>
                    <div className="flex justify-between"><span className="text-green-400">Range Low</span><span className="font-mono text-green-300">{exactPrice(evaluation.rangeLow)}</span></div>
                  </div>
                </div>

                <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl space-y-2 text-xs">
                  <div className="flex justify-between"><span className="text-gray-500">Bias</span><span className={`font-bold ${evaluation.bias === "BULLISH" ? "text-green-400" : evaluation.bias === "BEARISH" ? "text-red-400" : "text-gray-300"}`}>{evaluation.bias}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Zone</span><span className="font-bold text-gray-200">{evaluation.inPremium ? "PREMIUM" : "DISCOUNT"}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Session</span><span className={`font-bold ${evaluation.session.isKillzone ? "text-green-400" : "text-yellow-500"}`}>{evaluation.session.label}</span></div>
                </div>

                <div className="p-4 bg-gray-900 border border-gray-800 rounded-xl">
                  <h3 className="text-xs uppercase text-gray-400 font-bold mb-3 tracking-wider">Sequence</h3>
                  <div className="space-y-1 text-xs">
                    <div className={evaluation.dolSweep ? "text-amber-400" : "text-gray-600"}>1. DOL Sweep {evaluation.dolSweep ? "✓" : "—"}</div>
                    <div className={evaluation.idm ? "text-purple-400" : "text-gray-600"}>2. IDM {evaluation.idm ? "✓" : "—"}</div>
                    <div className={evaluation.mss ? "text-indigo-400" : "text-gray-600"}>3. MSS {evaluation.mss ? "✓" : "—"}</div>
                    <div className={evaluation.fvg ? "text-emerald-400" : "text-gray-600"}>4. FVG {evaluation.fvg ? "✓" : "—"}</div>
                    <div className={evaluation.rbUsed ? "text-orange-400" : "text-gray-600"}>5. RB Used {evaluation.rbUsed ? "✓" : "—"}</div>
                    <div className={evaluation.ready ? "text-green-400" : "text-gray-600"}>6. Entry {evaluation.ready ? "✓" : "—"}</div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-2 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 bg-gray-900 border border-red-900/40 rounded-xl space-y-3">
                    <h3 className="text-sm font-bold text-red-400">🔴 Buy-Side Liquidity (BSL)</h3>
                    <div>
                      <p className="text-[10px] uppercase text-amber-500 font-bold mb-1">External Range (ERL)</p>
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {evaluation.liquidityMap.bsl.erl.length === 0 && <p className="text-xs text-gray-600">None</p>}
                        {evaluation.liquidityMap.bsl.erl.map((p) => renderPool(p, "bg-red-950/20 border border-red-900/40 text-red-300"))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-gray-500 font-bold mb-1">Internal Range (IRL)</p>
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {evaluation.liquidityMap.bsl.irl.length === 0 && <p className="text-xs text-gray-600">None</p>}
                        {evaluation.liquidityMap.bsl.irl.map((p) => renderPool(p, "bg-red-950/10 border border-red-900/20 text-red-400"))}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 bg-gray-900 border border-green-900/40 rounded-xl space-y-3">
                    <h3 className="text-sm font-bold text-green-400">🟢 Sell-Side Liquidity (SSL)</h3>
                    <div>
                      <p className="text-[10px] uppercase text-amber-500 font-bold mb-1">External Range (ERL)</p>
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {evaluation.liquidityMap.ssl.erl.length === 0 && <p className="text-xs text-gray-600">None</p>}
                        {evaluation.liquidityMap.ssl.erl.map((p) => renderPool(p, "bg-green-950/20 border border-green-900/40 text-green-300"))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-gray-500 font-bold mb-1">Internal Range (IRL)</p>
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {evaluation.liquidityMap.ssl.irl.length === 0 && <p className="text-xs text-gray-600">None</p>}
                        {evaluation.liquidityMap.ssl.irl.map((p) => renderPool(p, "bg-green-950/10 border border-green-900/20 text-green-400"))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* REJECTION BLOCKS PANEL */}
                <div className="p-4 bg-gray-900 border border-orange-900/40 rounded-xl">
                  <h3 className="text-sm font-bold text-orange-400">🧱 Rejection Blocks (RB / Twin RB)</h3>
                  {evaluation.rejectionBlocks.length === 0 ? (
                    <p className="text-xs text-gray-600 mt-2">No rejection blocks detected.</p>
                  ) : (
                    <div className="space-y-1 max-h-48 overflow-y-auto mt-2">
                      {evaluation.rejectionBlocks.slice().reverse().map((b, i) => (
                        <div key={i} className={`flex justify-between items-center text-xs p-1.5 rounded ${
                          b.type === "BEARISH_RB"
                            ? "bg-red-950/20 border border-red-900/40 text-red-300"
                            : "bg-green-950/20 border border-green-900/40 text-green-300"
                        }`}>
                          <span className="font-mono">
                            {b.type === "BEARISH_RB" ? "🔻" : "🔼"} {exactPrice(b.type === "BEARISH_RB" ? b.wickHigh : b.wickLow)}
                            <span className="ml-2 text-gray-500">→ {exactPrice(b.type === "BEARISH_RB" ? b.wickLow : b.wickHigh)}</span>
                          </span>
                          <span className="font-bold text-amber-400">
                            {b.twin ? "TWIN RB" : "RB"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className={`p-4 rounded-xl border ${
              evaluation.state === "SIGNAL_READY"
                ? "bg-green-950/30 border-green-700 text-green-300"
                : "bg-gray-900 border-gray-800 text-gray-400"
            }`}>
              <p className="text-sm font-bold">{evaluation.state.replace(/_/g, " ")}</p>
              <p className="text-xs mt-1 opacity-80">{evaluation.reason}</p>
            </div>

            {evaluation.ready && evaluation.signal && (
              <div className="p-5 bg-green-950/20 border-2 border-green-600 rounded-xl space-y-3">
                <div className="flex justify-between items-center border-b border-green-800/50 pb-2">
                  <h2 className="text-lg font-bold text-green-400">🎯 APEX SIGNAL</h2>
                  <span className={`px-3 py-1 font-bold text-sm rounded ${
                    evaluation.signal.direction === "BUY"
                      ? "bg-green-600 text-black"
                      : "bg-red-600 text-white"
                  }`}>
                    {evaluation.signal.direction}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div><p className="text-xs text-green-500 font-bold">ENTRY</p><p className="font-mono text-white">{exactPrice(evaluation.signal.entry)}</p></div>
                  <div><p className="text-xs text-red-500 font-bold">STOP LOSS</p><p className="font-mono text-white">{exactPrice(evaluation.signal.sl)}</p></div>
                  <div><p className="text-xs text-gray-400 font-bold">TP (Opposite ERL)</p><p className="font-mono text-gray-200">{exactPrice(evaluation.signal.tp)}</p></div>
                  <div><p className="text-xs text-gray-400 font-bold">R:R</p><p className="font-mono text-blue-300">1:{evaluation.signal.rr}</p></div>
                </div>
                {evaluation.signal.rbUsed && (
                  <p className="text-xs text-orange-400 pt-2 border-t border-green-800/40">
                    SL set beyond <strong>{evaluation.signal.rbUsed.twin ? "Twin " : ""}Rejection Block</strong> wick at{" "}
                    {exactPrice(evaluation.signal.rbUsed.wickHigh)} / {exactPrice(evaluation.signal.rbUsed.wickLow)}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}