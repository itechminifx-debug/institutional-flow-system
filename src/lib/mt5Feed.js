"use client";

// ============================================================
// MT5 BRIDGE FEED (HEADWAY)
// ============================================================
// Talks to the local mt5_bridge.py Flask app (see /mt5_bridge.py).
// Because HTTP has no push, the feed polls /api/candles on an
// interval and emits the full candle array each time.
//
//   fetchSymbols() -> [{ name, description, path, visible, digits }]
//   fetchCandles({ symbol, timeframe, count }) -> [{ epoch, open, high, low, close }]
//   subscribeMt5Candles({ ...onCandles, onStatus }) -> disconnect()
//
// The bridge URL comes from NEXT_PUBLIC_MT5_BRIDGE_URL (same var the
// other MT5 widgets use).
// ============================================================

const DEFAULT_POLL_MS = 4000;

// ngrok's free tier serves an HTML interstitial to browser requests unless
// this header is present. Harmless for any other host (localhost, cloudflared).
const BRIDGE_HEADERS = { "ngrok-skip-browser-warning": "true" };

export function bridgeBase() {
  const url = process.env.NEXT_PUBLIC_MT5_BRIDGE_URL;
  return url ? url.replace(/\/+$/, "") : "";
}

export function bridgeConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_MT5_BRIDGE_URL);
}

export async function fetchSymbols() {
  const base = bridgeBase();
  if (!base) {
    throw new Error(
      "MT5 bridge URL not set. Add NEXT_PUBLIC_MT5_BRIDGE_URL to your env."
    );
  }
  const res = await fetch(`${base}/api/symbols`, {
    cache: "no-store",
    headers: BRIDGE_HEADERS,
  });
  if (!res.ok) throw new Error(`Bridge /api/symbols failed (${res.status})`);
  const data = await res.json();
  const list = Array.isArray(data.symbols) ? data.symbols : [];
  return list;
}

export async function fetchCandles({ symbol, timeframe, count = 400 }) {
  const base = bridgeBase();
  if (!base) {
    throw new Error(
      "MT5 bridge URL not set. Add NEXT_PUBLIC_MT5_BRIDGE_URL to your env."
    );
  }
  const url =
    `${base}/api/candles?symbol=${encodeURIComponent(symbol)}` +
    `&timeframe=${encodeURIComponent(timeframe)}&count=${count}`;
  const res = await fetch(url, {
    cache: "no-store",
    headers: BRIDGE_HEADERS,
  });
  if (!res.ok) {
    let msg = `Bridge /api/candles failed (${res.status})`;
    try {
      const e = await res.json();
      if (e?.error) msg = e.error;
    } catch {
      // ignore body parse errors
    }
    throw new Error(msg);
  }
  const data = await res.json();
  const list = Array.isArray(data.candles) ? data.candles : [];
  return list.map((c) => ({
    epoch: c.epoch,
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
  }));
}

// Fetch candles for many symbols at one timeframe in a single request.
// Returns { results: { SYM: [candles] }, errors: { SYM: "reason" } }.
export async function fetchCandleBatch({ symbols, timeframe, count = 200 }) {
  const base = bridgeBase();
  if (!base) {
    throw new Error(
      "MT5 bridge URL not set. Add NEXT_PUBLIC_MT5_BRIDGE_URL to your env."
    );
  }
  const url =
    `${base}/api/candles/batch?symbols=${encodeURIComponent(symbols.join(","))}` +
    `&timeframe=${encodeURIComponent(timeframe)}&count=${count}`;
  const res = await fetch(url, {
    cache: "no-store",
    headers: BRIDGE_HEADERS,
  });
  if (!res.ok) throw new Error(`Bridge /api/candles/batch failed (${res.status})`);
  const data = await res.json();

  const results = {};
  const raw = data.results || {};
  for (const sym of Object.keys(raw)) {
    const arr = Array.isArray(raw[sym]) ? raw[sym] : [];
    results[sym] = arr.map((c) => ({
      epoch: c.epoch,
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
    }));
  }
  return { results, errors: data.errors || {} };
}

export function subscribeMt5Candles({
  symbol,
  timeframe,
  count = 400,
  pollMs = DEFAULT_POLL_MS,
  onCandles,
  onStatus,
}) {
  let closed = false;
  let timer = null;
  let fails = 0;

  async function tick() {
    if (closed) return;
    try {
      const candles = await fetchCandles({ symbol, timeframe, count });
      if (closed) return;
      if (!candles.length) {
        fails += 1;
        onStatus?.({ state: "error", error: `No candle data for ${symbol}.` });
      } else {
        fails = 0;
        onStatus?.({ state: "open" });
        onCandles?.(candles);
      }
    } catch (e) {
      if (closed) return;
      fails += 1;
      onStatus?.({
        state: fails > 1 ? "reconnecting" : "error",
        error: e.message,
      });
    }
    if (!closed) timer = setTimeout(tick, pollMs);
  }

  onStatus?.({ state: "connecting" });
  tick();

  return function disconnect() {
    closed = true;
    if (timer) clearTimeout(timer);
  };
}
