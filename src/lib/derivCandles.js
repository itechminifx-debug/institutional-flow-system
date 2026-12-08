"use client";

// ============================================================
// DERIV CANDLE FEED
// ============================================================
// Subscribes to the Deriv public WebSocket and streams OHLC
// candles for a symbol. App_id 1089 is Deriv's public test id.
//
//   subscribeCandles({ symbol, granularity, count, onCandles, onStatus })
//
// Returns a disconnect() function. Auto-reconnects on drop.
// ============================================================

const DERIV_WS_URL = "wss://ws.derivws.com/websockets/v3?app_id=1089";

export function subscribeCandles({
  symbol,
  granularity = 900,
  count = 400,
  onCandles,
  onStatus,
}) {
  let ws = null;
  let closed = false;
  let reconnectTimer = null;
  let candles = [];

  function emit(status) {
    if (onStatus) onStatus(status);
  }

  function connect() {
    if (closed) return;
    emit({ state: "connecting" });

    ws = new WebSocket(DERIV_WS_URL);

    ws.onopen = () => {
      emit({ state: "open" });
      ws.send(
        JSON.stringify({
          ticks_history: symbol,
          adjust_start_time: 1,
          count,
          end: "latest",
          start: 1,
          style: "candles",
          granularity,
          subscribe: 1,
          req_id: 1,
        })
      );
    };

    ws.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }

      if (data.error) {
        emit({ state: "error", error: data.error.message || "Deriv API error" });
        return;
      }

      // Initial history payload.
      if (data.msg_type === "candles" && Array.isArray(data.candles)) {
        candles = data.candles.map((c) => ({
          epoch: c.epoch,
          open: parseFloat(c.open),
          high: parseFloat(c.high),
          low: parseFloat(c.low),
          close: parseFloat(c.close),
        }));
        if (onCandles) onCandles(candles.slice());
        return;
      }

      // Live candle updates.
      if (data.msg_type === "ohlc" && data.ohlc) {
        const o = data.ohlc;
        const epoch = o.open_time != null ? o.open_time : o.epoch;
        const fresh = {
          epoch,
          open: parseFloat(o.open),
          high: parseFloat(o.high),
          low: parseFloat(o.low),
          close: parseFloat(o.close),
        };

        const last = candles[candles.length - 1];
        if (last && last.epoch === epoch) candles[candles.length - 1] = fresh;
        else candles.push(fresh);

        if (candles.length > count) candles = candles.slice(-count);
        if (onCandles) onCandles(candles.slice());
      }
    };

    ws.onerror = () => {
      emit({ state: "error", error: "WebSocket connection error" });
    };

    ws.onclose = () => {
      if (closed) return;
      emit({ state: "reconnecting" });
      reconnectTimer = setTimeout(connect, 3000);
    };
  }

  connect();

  return function disconnect() {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    try {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ forget_all: "candles" }));
        ws.close();
      }
    } catch {
      // ignore
    }
  };
}
