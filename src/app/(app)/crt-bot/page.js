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
import {
  CRT_BOT_MIN_RR,
  CRT_RANGE_TF,
  CRT_ENTRY_TF,
  evaluateCrtBot,
} from "@/lib/crtBotEngine";

const RANGE_TF = { key: CRT_RANGE_TF, granularity: 14400 }; // 4H
const ENTRY_TF = { key: CRT_ENTRY_TF, granularity: 900 }; // 15M

const STATUS = {
  idle: { label: "Idle", color: "text-gray-400", dot: "bg-gray-600" },
  connecting: { label: "Connecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  open: { label: "Live", color: "text-green-300", dot: "bg-green-500" },
  reconnecting: { label: "Reconnecting…", color: "text-yellow-300", dot: "bg-yellow-500" },
  error: { label: "Error", color: "text-red-300", dot: "bg-red-500" },
};

function StepPanel({ title, emoji, step, accent = "blue" }) {
  const accentMap = {
    blue: "border-blue-800/60 bg-blue-950/20",
    orange: "border-orange-800/60 bg-orange-950/20",
    purple: "border-purple-800/60 bg-purple-950/20",
    emerald: "border-emerald-800/60 bg-emerald-950/20",
    teal: "border-teal-800/60 bg-teal-950/20",
    amber: "border-amber-800/60 bg-amber-950/20",
  };
  const cls = accentMap[accent] || accentMap.blue;

  return (
    <div className={`p-3 rounded-lg border space-y-2 ${cls}`}>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="text-xs font-bold text-gray-200">
          {emoji} {title}
        </p>
        {typeof step?.score === "number" && (
          <span className={`text-[10px] font-bold ${step.ready ? "text-green-300" : "text-yellow-300"}`}>
            {step.ready ? "READY" : "WAIT"} · {step.score}%
          </span>
        )}
      </div>
      <div className="space-y-1">
        {step?.gates?.map((g, i) => (
          <div
            key={g.key || i}
            className={`flex items-start gap-2 px-2 py-1.5 rounded text-xs ${
              g.pass ? "bg-green-950/20 border border-green-800" : "bg-red-950/20 border border-red-800"
            }`}
          >
            <span className="text-sm leading-none mt-0.5">{g.pass ? "✅" : "❌"}</span>
            <div className="flex-1 min-w-0">
              <p className={`font-semibold ${g.pass ? "text-green-200" : "text-red-200"}`}>{g.label}</p>
              <p className={`mt-0.5 ${g.pass ? "text-green-300/90" : "text-red-300/90"}`}>{g.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function CrtBotPage() {
  const supabase = createClient();

  const [feed, setFeed] = useState("mt5");
  const [pair, setPair] = useState("Volatility 80");
  const [symbol, setSymbol] = useState("VOL_80");
  const [rangeCandles, setRangeCandles] = useState(1);

  const [mt5Symbols, setMt5Symbols] = useState([]);
  const [symbolsMsg, setSymbolsMsg] = useState("");

  const [accountSize, setAccountSize] = useState(0);
  const [riskPercent, setRiskPercent] = useState(1);

  const [running, setRunning] = useState(false);
  const [conn, setConn] = useState({ state: "idle" });
  const [htfCandles, setHtfCandles] = useState([]);
  const [ltfCandles, setLtfCandles] = useState([]);
  const [lastUpdate, setLastUpdate] = useState(null);

  const [autoAlert, setAutoAlert] = useState(false);
  const [alertMsg, setAlertMsg] = useState("");

  const htfDisconnectRef = useRef(null);
  const ltfDisconnectRef = useRef(null);
  const lastAlertKeyRef = useRef(null);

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

  // Cleanup both streams on unmount.
  useEffect(() => {
    return () => {
      if (htfDisconnectRef.current) htfDisconnectRef.current();
      if (ltfDisconnectRef.current) ltfDisconnectRef.current();
    };
  }, []);

  // Load the full Headway instrument list from the MT5 bridge.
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
    return () => {
      cancelled = true;
    };
  }, [feed]);

  const selectedMeta = useMemo(
    () => mt5Symbols.find((s) => s.name === symbol) || null,
    [mt5Symbols, symbol]
  );

  // If the chosen code isn't offered, fall back to a valid instrument.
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
    if (htfDisconnectRef.current) {
      htfDisconnectRef.current();
      htfDisconnectRef.current = null;
    }
    if (ltfDisconnectRef.current) {
      ltfDisconnectRef.current();
      ltfDisconnectRef.current = null;
    }
    setRunning(false);
    setConn({ state: "idle" });
  }, []);

  const start = useCallback(() => {
    if (running) return;
    if (!symbol || !symbol.trim()) {
      setConn({
        state: "error",
        error:
          feed === "mt5"
            ? "Pick a Headway instrument first."
            : "Enter a Deriv symbol code first.",
      });
      return;
    }
    setHtfCandles([]);
    setLtfCandles([]);
    lastAlertKeyRef.current = null;
    setRunning(true);

    const sym = symbol.trim();
    const onHtf = (c) => { setHtfCandles(c); setLastUpdate(new Date()); };
    const onLtf = (c) => { setLtfCandles(c); setLastUpdate(new Date()); };
    const onStatus = (s) => setConn(s);

    if (feed === "mt5") {
      htfDisconnectRef.current = subscribeMt5Candles({
        symbol: sym, timeframe: RANGE_TF.key, count: 300, onCandles: onHtf, onStatus,
      });
      ltfDisconnectRef.current = subscribeMt5Candles({
        symbol: sym, timeframe: ENTRY_TF.key, count: 400, onCandles: onLtf, onStatus,
      });
      return;
    }

    htfDisconnectRef.current = subscribeCandles({
      symbol: sym, granularity: RANGE_TF.granularity, count: 300, onCandles: onHtf, onStatus,
    });
    ltfDisconnectRef.current = subscribeCandles({
      symbol: sym, granularity: ENTRY_TF.granularity, count: 400, onCandles: onLtf, onStatus,
    });
  }, [running, symbol, feed]);

  const evaluation = useMemo(() => {
    if (htfCandles.length === 0 && ltfCandles.length === 0) return null;
    return evaluateCrtBot({ htfCandles, ltfCandles, accountSize, riskPercent, rangeCandles });
  }, [htfCandles, ltfCandles, accountSize, riskPercent, rangeCandles]);

  const sendAlert = useCallback(async () => {
    if (!evaluation?.trade || evaluation.trade.invalid) return false;
    const t = evaluation.trade;
    const alertPair = feed === "mt5" ? selectedMeta?.description || symbol : pair;
    try {
      const res = await fetch("/api/alerts/bot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system: "CRT",
          pair: alertPair,
          symbol,
          feed: feed === "mt5" ? "MT5 (Headway)" : "Deriv",
          timeframe: `${CRT_RANGE_TF} → ${CRT_ENTRY_TF}`,
          direction: t.direction,
          entry: t.entry,
          sl: t.sl,
          tp1: t.tp1,
          tp2: t.tp2,
          rr: t.rr,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setAlertMsg("✓ Signal sent to Telegram");
        return true;
      }
      setAlertMsg(data.error || "Alert failed — is Telegram configured in Settings?");
      return false;
    } catch (e) {
      setAlertMsg(`Alert failed: ${e.message}`);
      return false;
    }
  }, [evaluation, pair, symbol, feed, selectedMeta]);

  // Auto-alert on a fresh confirmed signal.
  useEffect(() => {
    if (!autoAlert || !evaluation?.preEntryReady || !evaluation.signalKey) return;
    if (lastAlertKeyRef.current === evaluation.signalKey) return;
    lastAlertKeyRef.current = evaluation.signalKey;
    sendAlert();
  }, [autoAlert, evaluation, sendAlert]);

  const price = evaluation?.price ?? (ltfCandles.length ? ltfCandles[ltfCandles.length - 1].close : null);
  const session = evaluation?.session;
  const trade = evaluation?.trade;
  const verdict = evaluation?.preEntryReady && trade && !trade.invalid ? trade.direction : "WAIT";
  const verdictColor =
    verdict === "BUY"
      ? "bg-green-900/40 border-green-600 text-green-200"
      : verdict === "SELL"
      ? "bg-red-900/40 border-red-600 text-red-200"
      : "bg-yellow-950/40 border-yellow-700 text-yellow-200";
  const verdictEmoji = verdict === "BUY" ? "🟢" : verdict === "SELL" ? "🔴" : "⏳";
  const mappedSymbol = feed === "deriv" ? toDerivSymbol(pair) : null;
  const statusInfo = STATUS[conn.state] || STATUS.idle;

  return (
    <main className="min-h-screen p-4 md:p-6 bg-black text-white">
      <div className="max-w-3xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-teal-400">🕯️ CRT Bot</h1>
          <p className="text-gray-400 text-sm">
            {feed === "mt5" ? "Live Headway MT5 bridge feed" : "Live Deriv feed"} → {CRT_RANGE_TF} Range → {CRT_ENTRY_TF} Sweep + IDM → MSS → FVG → Entry at the inducement price.
          </p>
        </div>

        {/* Config */}
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 space-y-3">
          <div>
            <label className="block text-xs mb-1 text-gray-400">Feed</label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFeed("mt5")}
                className={`text-xs px-3 py-2 rounded-lg border ${
                  feed === "mt5"
                    ? "bg-lime-600 border-lime-500 text-white font-bold"
                    : "bg-black border-gray-700 text-gray-300 hover:border-gray-500"
                }`}
              >
                Headway (MT5 bridge)
              </button>
              <button
                type="button"
                onClick={() => setFeed("deriv")}
                className={`text-xs px-3 py-2 rounded-lg border ${
                  feed === "deriv"
                    ? "bg-rose-700 border-rose-500 text-white font-bold"
                    : "bg-black border-gray-700 text-gray-300 hover:border-gray-500"
                }`}
              >
                Deriv
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {feed === "mt5" ? (
              <div>
                <label className="block text-xs mb-1 text-gray-400">
                  Headway instrument
                  {mt5Symbols.length > 0 && (
                    <span className="text-gray-600"> ({mt5Symbols.length})</span>
                  )}
                </label>
                {mt5Symbols.length > 0 ? (
                  <select
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
                  >
                    {!mt5Symbols.some((s) => s.name === symbol) && symbol && (
                      <option value={symbol}>{symbol}</option>
                    )}
                    {mt5Symbols.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name}
                        {s.description ? ` — ${s.description}` : ""}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={symbol}
                    onChange={(e) => setSymbol(e.target.value)}
                    placeholder="e.g. VOL_75"
                    className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
                  />
                )}
              </div>
            ) : (
              <PairPicker value={pair} onChange={handlePairChange} label="Pair" />
            )}
            <div>
              <label className="block text-xs mb-1 text-gray-400">Range candles</label>
              <select
                value={rangeCandles}
                onChange={(e) => setRangeCandles(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm"
              >
                <option value={1}>1 candle ({CRT_RANGE_TF} CRT)</option>
                <option value={2}>2 candles</option>
                <option value={3}>3 candles</option>
              </select>
            </div>
          </div>

          {feed === "mt5" ? (
            <div>
              <label className="block text-xs mb-1 text-gray-400">
                MT5 symbol code
                {selectedMeta && <span className="text-gray-600"> — {selectedMeta.description}</span>}
              </label>
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="e.g. VOL_75"
                className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs mb-1 text-gray-400">
                Deriv symbol {mappedSymbol ? <span className="text-gray-600">(auto)</span> : <span className="text-yellow-500">(not mapped — enter manually)</span>}
              </label>
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                placeholder="e.g. R_75, frxXAUUSD"
                className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm font-mono"
              />
            </div>
          )}

          {feed === "mt5" && symbolsMsg && (
            <p className="text-[11px] text-gray-500">{symbolsMsg}</p>
          )}

          <div className="flex items-center justify-between flex-wrap gap-3 pt-1 border-t border-gray-800">
            <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAlert}
                onChange={(e) => setAutoAlert(e.target.checked)}
                className="accent-teal-600"
              />
              Auto-send Telegram alert on a confirmed signal
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={sendAlert}
                disabled={!evaluation?.preEntryReady}
                className="text-xs px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 disabled:opacity-40"
              >
                Send alert now
              </button>
              {running ? (
                <button
                  type="button"
                  onClick={stop}
                  className="text-sm px-4 py-2 rounded-lg font-bold bg-red-800 hover:bg-red-700"
                >
                  ■ Stop bot
                </button>
              ) : (
                <button
                  type="button"
                  onClick={start}
                  className="text-sm px-4 py-2 rounded-lg font-bold bg-teal-700 hover:bg-teal-600"
                >
                  ▶ Start bot
                </button>
              )}
            </div>
          </div>

          {alertMsg && <p className="text-xs text-gray-400">{alertMsg}</p>}
        </div>

        {/* Live status */}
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
              <p className="text-xs text-gray-500">{CRT_RANGE_TF} / {CRT_ENTRY_TF} bars</p>
              <p className="font-bold tabular-nums">
                {evaluation?.htfBars ?? htfCandles.length} / {evaluation?.ltfBars ?? ltfCandles.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">Session</p>
              <p className={`font-bold ${session?.isKz ? "text-green-300" : "text-gray-300"}`}>
                {session ? session.label : "—"}
              </p>
            </div>
          </div>
          {conn.state === "error" && conn.error && (
            <p className="text-xs text-red-300 mt-2">{conn.error}</p>
          )}
          {lastUpdate && (
            <p className="text-[11px] text-gray-600 mt-2">
              Last update: {lastUpdate.toLocaleTimeString()}
            </p>
          )}
        </div>

        {evaluation?.warming && (
          <div className="p-3 rounded-lg bg-yellow-950/30 border border-yellow-800 text-yellow-200 text-sm">
            ⏳ {evaluation.reasons?.[0]}
          </div>
        )}

        {/* Verdict + Signal */}
        {evaluation && !evaluation.warming && (
          <>
            <div className="p-4 rounded-lg bg-gray-900 border-2 border-teal-800 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h2 className="text-sm font-bold text-teal-300">Live Verdict</h2>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {evaluation.range ? `CRT range ${evaluation.range.low} – ${evaluation.range.high}` : "No range yet."}
                    {" · "}
                    {evaluation.sweep
                      ? `Sweep: ${evaluation.sweep.type.toUpperCase()} @ ${evaluation.sweep.extreme}`
                      : "no sweep in window"}
                  </p>
                </div>
                <span className={`text-xs px-3 py-1 rounded-full border-2 font-bold ${verdictColor}`}>
                  {verdictEmoji} {verdict}
                </span>
              </div>
            </div>

            {trade && !trade.invalid && evaluation.preEntryReady && (
              <div className="p-4 rounded-lg bg-teal-950/30 border-2 border-teal-700 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-xs font-bold text-teal-200">🎯 Execution Signal</p>
                  <span
                    className={`text-xs px-2 py-1 rounded-full font-bold ${
                      trade.direction === "BUY" ? "bg-green-900/40 text-green-300" : "bg-red-900/40 text-red-300"
                    }`}
                  >
                    {trade.direction}
                  </span>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-gray-500">
                      Entry {trade.entrySource === "idm" ? "(IDM price)" : "(FVG EQ)"}
                    </p>
                    <p className="font-bold tabular-nums text-yellow-400">{formatPrice(trade.entry)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Stop Loss</p>
                    <p className="font-bold tabular-nums text-red-400">{formatPrice(trade.sl)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">TP1 — 50% EQ</p>
                    <p className="font-bold tabular-nums text-green-400">{trade.tp1 != null ? formatPrice(trade.tp1) : "—"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">TP2 — opposite extreme</p>
                    <p className="font-bold tabular-nums text-green-400">{formatPrice(trade.tp2)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">RR (TP2)</p>
                    <p className={`font-bold tabular-nums ${trade.rr >= CRT_BOT_MIN_RR ? "text-green-300" : "text-yellow-300"}`}>
                      1:{trade.rr?.toFixed(2) ?? "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">RR (TP1)</p>
                    <p className="font-bold tabular-nums text-gray-200">
                      {trade.rr1 != null ? `1:${trade.rr1.toFixed(2)}` : "—"}
                    </p>
                  </div>
                  {trade.riskAmount !== undefined && (
                    <div>
                      <p className="text-xs text-gray-500">Risk</p>
                      <p className="font-bold tabular-nums text-white">${trade.riskAmount}</p>
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-gray-400 pt-2 border-t border-teal-800/50">
                  Management: take 50% at TP1 (50% EQ) and move SL to break-even; run the balance to TP2 (the opposite CRT extreme).
                </p>
              </div>
            )}

            {trade?.invalid && (
              <div className="p-3 rounded-lg bg-red-950/40 border border-red-700 text-red-200 text-xs">
                <strong>Invalid signal:</strong> {trade.invalidReason}
              </div>
            )}

            {/* Steps */}
            <div className="space-y-2">
              <StepPanel title={`1 — Range (${CRT_RANGE_TF})`} emoji="🌍" step={evaluation.steps.range} accent="blue" />
              <StepPanel title={`2 — Manipulation (${CRT_ENTRY_TF} sweep + IDM)`} emoji="🎣" step={evaluation.steps.manipulation} accent="orange" />
              <StepPanel title="3 — Structure (MSS + FVG)" emoji="⚡" step={evaluation.steps.structure} accent="purple" />
              <StepPanel title="4 — Entry (retrace → IDM price)" emoji="🎯" step={evaluation.steps.entry} accent="emerald" />
              <StepPanel title="5 — Delivery (Entry / SL / TP)" emoji="🏁" step={evaluation.steps.deliver} accent="amber" />
            </div>

            {!evaluation.preEntryReady && evaluation.reasons?.length > 0 && (
              <div className="p-3 rounded-lg bg-yellow-950/30 border border-yellow-800 space-y-2">
                <p className="text-xs font-bold text-yellow-200">⏳ Why the bot is WAITING</p>
                <ul className="text-xs text-yellow-200 space-y-1 ml-4 list-disc">
                  {evaluation.reasons.slice(0, 8).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {/* How it works */}
        <div className="p-4 rounded-lg bg-gray-900/60 border border-gray-800">
          <h3 className="text-xs font-semibold text-gray-300 mb-2">💡 How the CRT bot reads the market</h3>
          <ul className="text-xs text-gray-400 space-y-1 ml-4 list-disc">
            <li>
              {feed === "mt5"
                ? "Feed: your local MT5 bridge (mt5_bridge.py) streams Headway candles — keep it running and reachable from this browser."
                : "Feed: Deriv public WebSocket candles."}
            </li>
            <li><strong>Range</strong>: the closed {CRT_RANGE_TF} candle(s) define the CRT high/low and the 50% equilibrium.</li>
            <li><strong>Manipulation</strong>: {CRT_ENTRY_TF} price sweeps a range extreme then closes back inside — the trap.</li>
            <li><strong>IDM</strong>: the inducement swing price the market must reclaim for a clean entry.</li>
            <li><strong>Structure</strong>: an MSS close on displacement, leaving an <strong>FVG</strong> (the POI).</li>
            <li>Entry = the <strong>inducement price</strong>; SL = beyond the sweep extreme; TP1 = 50% EQ; TP2 = the opposite range extreme.</li>
            <li>Everything must align <em>and</em> R:R ≥ {CRT_BOT_MIN_RR}:1 before a signal fires.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
