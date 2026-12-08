"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { createClient } from "@/lib/supabaseClient";
import { formatPrice } from "@/lib/formatNumbers";
import {
  fetchSymbols,
  fetchCandleBatch,
  bridgeConfigured,
} from "@/lib/mt5Feed";
import {
  FOREX_PAIRS,
  BIAS_TF,
  ST_TF,
  DAY_TRADE_TFS,
  SCAN_TFS,
  TF_CANDLES,
  SCANNER_MIN_RR,
  scanPair,
  rankScan,
} from "@/lib/forexScannerEngine";

const AUTO_SCAN_MS = 60000;

function BiasCell({ bias }) {
  if (!bias || bias.direction === "unknown") {
    return <span className="text-gray-500">—</span>;
  }
  const map = {
    bullish: { arrow: "▲", cls: "text-green-400" },
    bearish: { arrow: "▼", cls: "text-red-400" },
    ranging: { arrow: "▬", cls: "text-yellow-400" },
  };
  const m = map[bias.direction] || map.ranging;
  return (
    <span className={`font-bold ${m.cls}`}>
      {m.arrow} {bias.direction}
      <span className="text-gray-600 font-normal"> {bias.score}%</span>
    </span>
  );
}

function StageDots({ stages }) {
  if (!stages) return null;
  const items = [
    ["sweep", "Sweep"],
    ["idm", "IDM"],
    ["mss", "MSS"],
    ["fvg", "FVG"],
  ];
  return (
    <span className="inline-flex items-center gap-1">
      {items.map(([k, label]) => (
        <span
          key={k}
          title={label}
          className={`inline-block w-2 h-2 rounded-full ${
            stages[k] ? "bg-green-500" : "bg-gray-700"
          }`}
        />
      ))}
    </span>
  );
}

export default function ForexScannerPage() {
  const supabase = createClient();

  const [pairs, setPairs] = useState([]);
  const [symbolsMsg, setSymbolsMsg] = useState("");

  const [accountSize, setAccountSize] = useState(0);
  const [riskPercent, setRiskPercent] = useState(1);

  const [scanning, setScanning] = useState(false);
  const [rows, setRows] = useState([]);
  const [lastScan, setLastScan] = useState(null);
  const [scanError, setScanError] = useState("");

  const [showSignalsOnly, setShowSignalsOnly] = useState(true);
  const [autoScan, setAutoScan] = useState(false);
  const [autoAlert, setAutoAlert] = useState(false);
  const [alertMsg, setAlertMsg] = useState("");
  const [expanded, setExpanded] = useState(null);

  const alertSentRef = useRef(new Set());

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: prof } = await supabase
        .from("profiles")
        .select("account_size, risk_percent")
        .eq("id", user.id)
        .single();
      if (prof) {
        setAccountSize(prof.account_size || 0);
        setRiskPercent(prof.risk_percent || 1);
      }
    }
    load();
  }, [supabase]);

  // Resolve the forex pairs the bridge actually offers.
  useEffect(() => {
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
        const offered = new Set(list.map((s) => s.name));
        const available = FOREX_PAIRS.filter((p) => offered.has(p));
        setPairs(available);
        setSymbolsMsg(
          available.length
            ? `${available.length} forex pairs available from MT5.`
            : "No forex pairs found in the bridge instrument list."
        );
      } catch (e) {
        if (cancelled) return;
        setSymbolsMsg(`Could not load instruments: ${e.message}`);
      }
    }
    loadSymbols();
    return () => {
      cancelled = true;
    };
  }, []);

  const sendAlert = useCallback(async (row) => {
    const b = row.best;
    if (!b?.direction) return false;
    try {
      const res = await fetch("/api/alerts/bot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system: "FOREX SCANNER",
          pair: row.pair,
          symbol: row.pair,
          feed: "MT5 (Headway)",
          timeframe: `${BIAS_TF} bias + ${b.tf}`,
          direction: b.direction,
          entry: b.entry,
          sl: b.sl,
          tp1: b.tp1,
          tp2: b.tp2,
          rr: b.rr,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setAlertMsg(`✓ Sent: ${row.pair} ${b.direction} (${b.tf})`);
        return true;
      }
      setAlertMsg(data.error || "Alert failed — is Telegram configured in Settings?");
      return false;
    } catch (e) {
      setAlertMsg(`Alert failed: ${e.message}`);
      return false;
    }
  }, []);

  const runScan = useCallback(async () => {
    if (!pairs.length || scanning) return;
    setScanning(true);
    setScanError("");
    try {
      // One batched request per timeframe → candles for every pair.
      const perTf = {};
      for (const tf of SCAN_TFS) {
        const { results, errors } = await fetchCandleBatch({
          symbols: pairs,
          timeframe: tf,
          count: TF_CANDLES[tf] || 240,
        });
        perTf[tf] = { results, errors };
      }

      const out = [];
      for (const pair of pairs) {
        const candlesByTf = {};
        for (const tf of SCAN_TFS) {
          candlesByTf[tf] = perTf[tf].results[pair] || [];
        }
        out.push(scanPair({ pair, candlesByTf, accountSize, riskPercent }));
      }

      const ranked = rankScan(out);
      setRows(ranked);
      setLastScan(new Date());

      if (autoAlert) {
        for (const row of ranked) {
          if (!row.signal || !row.best?.direction) continue;
          const b = row.best;
          const key = `${row.pair}-${b.tf}-${b.direction}-${b.entry}-${b.sl}`;
          if (alertSentRef.current.has(key)) continue;
          alertSentRef.current.add(key);
          await sendAlert(row);
        }
      }
    } catch (e) {
      setScanError(e.message);
    } finally {
      setScanning(false);
    }
  }, [pairs, scanning, accountSize, riskPercent, autoAlert, sendAlert]);

  // Auto-scan loop.
  useEffect(() => {
    if (!autoScan) return;
    const id = setInterval(() => {
      runScan();
    }, AUTO_SCAN_MS);
    return () => clearInterval(id);
  }, [autoScan, runScan]);

  const signals = rows.filter((r) => r.signal).length;
  const visible = showSignalsOnly ? rows.filter((r) => r.signal || r.best?.direction) : rows;

  return (
    <main className="min-h-screen p-4 md:p-6 bg-black text-white">
      <div className="max-w-6xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-cyan-400">🌍 Forex Scanner Bot</h1>
          <p className="text-gray-400 text-sm">
            Scans every Headway forex pair → {BIAS_TF} long-term bias + {ST_TF} short-term
            direction → day-trade setups on {DAY_TRADE_TFS.join(", ")} with range, CE,
            liquidity, entry, SL &amp; TP.
          </p>
        </div>

        {/* Controls */}
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              {scanning ? (
                <button
                  type="button"
                  disabled
                  className="text-sm px-4 py-2 rounded-lg font-bold bg-cyan-800 opacity-70"
                >
                  ⟳ Scanning…
                </button>
              ) : (
                <button
                  type="button"
                  onClick={runScan}
                  disabled={!pairs.length}
                  className="text-sm px-4 py-2 rounded-lg font-bold bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40"
                >
                  ▶ Scan all pairs
                </button>
              )}
              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoScan}
                  onChange={(e) => setAutoScan(e.target.checked)}
                  className="accent-cyan-600"
                />
                Auto-scan every {AUTO_SCAN_MS / 1000}s
              </label>
            </div>
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoAlert}
                  onChange={(e) => setAutoAlert(e.target.checked)}
                  className="accent-cyan-600"
                />
                Telegram alert on new signals
              </label>
              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSignalsOnly}
                  onChange={(e) => setShowSignalsOnly(e.target.checked)}
                  className="accent-cyan-600"
                />
                Signals only
              </label>
            </div>
          </div>

          {symbolsMsg && <p className="text-[11px] text-gray-500">{symbolsMsg}</p>}
          {scanError && <p className="text-xs text-red-300">{scanError}</p>}
          {alertMsg && <p className="text-xs text-gray-400">{alertMsg}</p>}
        </div>

        {/* Summary */}
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div>
            <p className="text-xs text-gray-500">Pairs scanned</p>
            <p className="font-bold tabular-nums">{rows.length || pairs.length}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Signals (aligned + R:R ≥ {SCANNER_MIN_RR})</p>
            <p className={`font-bold tabular-nums ${signals ? "text-green-400" : "text-gray-300"}`}>
              {signals}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Min R:R</p>
            <p className="font-bold tabular-nums">1:{SCANNER_MIN_RR}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Last scan</p>
            <p className="font-bold">{lastScan ? lastScan.toLocaleTimeString() : "—"}</p>
          </div>
        </div>

        {/* Table */}
        {visible.length > 0 ? (
          <div className="rounded-lg border border-gray-800 overflow-x-auto">
            <table className="w-full text-xs min-w-[900px]">
              <thead className="bg-gray-900 text-gray-400">
                <tr>
                  <th className="text-left px-3 py-2">Pair</th>
                  <th className="text-left px-3 py-2">{BIAS_TF} (LT)</th>
                  <th className="text-left px-3 py-2">{ST_TF} (ST)</th>
                  <th className="text-left px-3 py-2">Setup</th>
                  <th className="text-left px-3 py-2">Dir</th>
                  <th className="text-right px-3 py-2">Entry</th>
                  <th className="text-right px-3 py-2">SL</th>
                  <th className="text-right px-3 py-2">TP1</th>
                  <th className="text-right px-3 py-2">TP2</th>
                  <th className="text-right px-3 py-2">R:R</th>
                  <th className="text-left px-3 py-2">Stage</th>
                  <th className="text-left px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const b = row.best;
                  const isOpen = expanded === row.pair;
                  return (
                    <>
                      <tr
                        key={row.pair}
                        onClick={() => setExpanded(isOpen ? null : row.pair)}
                        className={`border-t border-gray-800 cursor-pointer hover:bg-gray-900/60 ${
                          row.signal ? "bg-green-950/20" : ""
                        }`}
                      >
                        <td className="px-3 py-2 font-bold text-gray-200">{row.pair}</td>
                        <td className="px-3 py-2"><BiasCell bias={row.longTerm} /></td>
                        <td className="px-3 py-2"><BiasCell bias={row.shortTerm} /></td>
                        <td className="px-3 py-2 text-gray-300">{b?.direction ? b.tf : "—"}</td>
                        <td className="px-3 py-2">
                          {b?.direction ? (
                            <span
                              className={`font-bold ${
                                b.direction === "BUY" ? "text-green-400" : "text-red-400"
                              }`}
                            >
                              {b.direction}
                            </span>
                          ) : (
                            <span className="text-gray-500">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-yellow-400">
                          {b?.entry != null ? formatPrice(b.entry) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-red-400">
                          {b?.sl != null ? formatPrice(b.sl) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-green-400">
                          {b?.tp1 != null ? formatPrice(b.tp1) : "—"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-green-400">
                          {b?.tp2 != null ? formatPrice(b.tp2) : "—"}
                        </td>
                        <td
                          className={`px-3 py-2 text-right tabular-nums ${
                            b?.rr >= SCANNER_MIN_RR ? "text-green-300" : "text-gray-300"
                          }`}
                        >
                          {b?.rr != null ? `1:${b.rr.toFixed(2)}` : "—"}
                        </td>
                        <td className="px-3 py-2"><StageDots stages={b?.stages} /></td>
                        <td className="px-3 py-2">
                          {row.signal ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-green-900/50 text-green-300 border border-green-700">
                              SIGNAL
                            </span>
                          ) : b?.direction ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-800 text-gray-400 border border-gray-700">
                              {b.alignment === 2 ? "set" : `${b.alignment}/2 aligned`}
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-600">no setup</span>
                          )}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr key={`${row.pair}-detail`} className="bg-black/60 border-t border-gray-800">
                          <td colSpan={12} className="px-3 py-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {DAY_TRADE_TFS.map((tf) => {
                                const s = row.setups[tf];
                                return (
                                  <div
                                    key={tf}
                                    className="p-2 rounded border border-gray-800 bg-gray-900/50 text-[11px] space-y-1"
                                  >
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold text-gray-200">{tf} setup</span>
                                      <StageDots stages={s?.stages} />
                                    </div>
                                    {s?.warming ? (
                                      <p className="text-gray-500">Warming up ({s.bars} bars).</p>
                                    ) : (
                                      <>
                                        <p className="text-gray-400">
                                          Range {s.range.low} – {s.range.high} · CE {s.range.ce}
                                        </p>
                                        {s.trade ? (
                                          <p className="text-gray-300">
                                            {s.trade.direction} · Entry {formatPrice(s.trade.entry)}
                                            {s.trade.entrySource === "idm" ? " (IDM)" : " (FVG)"} ·{" "}
                                            SL {formatPrice(s.trade.sl)} · TP1 {formatPrice(s.trade.tp1)} ·{" "}
                                            TP2 {formatPrice(s.trade.tp2)} · R:R 1:{s.trade.rr}
                                          </p>
                                        ) : (
                                          <p className="text-gray-500">
                                            No valid trade yet ({s.stageScore}% of stages).
                                          </p>
                                        )}
                                      </>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-4 rounded-lg bg-gray-900/60 border border-gray-800 text-sm text-gray-400">
            {rows.length === 0
              ? "Press “Scan all pairs” to read the market."
              : "No signals or directional setups right now — try turning off “Signals only”."}
          </div>
        )}

        {/* How it works */}
        <div className="p-4 rounded-lg bg-gray-900/60 border border-gray-800">
          <h3 className="text-xs font-semibold text-gray-300 mb-2">💡 How the scanner reads the market</h3>
          <ul className="text-xs text-gray-400 space-y-1 ml-4 list-disc">
            <li>Feed: your local MT5 bridge (mt5_bridge.py) — keep it and the tunnel running.</li>
            <li><strong>{BIAS_TF}</strong> sets the long-term direction; <strong>{ST_TF}</strong> sets the short-term direction (structure + EMA trend + position vs CE).</li>
            <li>Each day-trade timeframe ({DAY_TRADE_TFS.join(", ")}) is graded: <strong>range high/low + 50% CE</strong> → liquidity <strong>sweep</strong> → <strong>IDM</strong> → <strong>MSS</strong> → <strong>FVG</strong>.</li>
            <li>Entry = the inducement price; SL beyond the sweep extreme; TP1 = 50% CE; TP2 = the opposite extreme of the range.</li>
            <li>A pair is flagged as a <strong>signal</strong> only when a day-trade setup is valid, R:R ≥ {SCANNER_MIN_RR}:1, and its direction agrees with both the {BIAS_TF} and {ST_TF} bias.</li>
            <li>This is a mechanical, rule-based read — it is not a guarantee of winning trades.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
