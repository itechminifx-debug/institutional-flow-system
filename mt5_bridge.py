import MetaTrader5 as mt5
from flask import Flask, jsonify, request
from flask_cors import CORS
from datetime import datetime
import threading
import time

app = Flask(__name__)
CORS(app)

DEFAULT_SYMBOL = "VOL_80"
PORT = 5000

# MT5 timeframe name -> constant
TIMEFRAMES = {
    "M1": mt5.TIMEFRAME_M1,
    "M5": mt5.TIMEFRAME_M5,
    "M15": mt5.TIMEFRAME_M15,
    "M30": mt5.TIMEFRAME_M30,
    "H1": mt5.TIMEFRAME_H1,
    "H4": mt5.TIMEFRAME_H4,
    "D1": mt5.TIMEFRAME_D1,
}

latest_tick = {
    "symbol": None,
    "bid": None,
    "ask": None,
    "last": None,
    "timestamp": None,
    "receivedAt": None,
}

_initialized = False
_init_lock = threading.Lock()


def ensure_mt5():
    """Initialise the MT5 terminal once, lazily and safely."""
    global _initialized
    with _init_lock:
        if _initialized:
            return True
        if not mt5.initialize():
            print("MT5 initialize() failed, error code =", mt5.last_error())
            return False
        _initialized = True
        info = mt5.terminal_info()
        if info:
            print(f"  Terminal: {info.name}")
        acc = mt5.account_info()
        if acc:
            print(f"  Account:  {acc.login} ({acc.server})")
        return True


def server_offset_seconds(symbol):
    """Broker server time vs real UTC, rounded to the nearest hour.

    MT5 candle timestamps are in the broker's server timezone. We subtract
    this offset so the client receives true UTC epochs (needed for sessions).
    """
    tick = mt5.symbol_info_tick(symbol)
    if not tick:
        return 0
    return int(round((tick.time - time.time()) / 3600.0) * 3600)


def read_tick(symbol):
    if not ensure_mt5():
        return None
    if not mt5.symbol_select(symbol, True):
        return None
    t = mt5.symbol_info_tick(symbol)
    if not t:
        return None
    now = datetime.now().isoformat()
    return {
        "symbol": symbol,
        "bid": t.bid,
        "ask": t.ask,
        "last": t.last,
        "timestamp": now,
        "receivedAt": now,
    }


def poll_default_symbol():
    """Keep a rolling latest tick for the default symbol (legacy endpoints)."""
    global latest_tick
    if not ensure_mt5():
        return
    if not mt5.symbol_select(DEFAULT_SYMBOL, True):
        print(f"Failed to select {DEFAULT_SYMBOL}")
        return
    print(f"Polling {DEFAULT_SYMBOL}...")
    while True:
        t = mt5.symbol_info_tick(DEFAULT_SYMBOL)
        if t:
            now = datetime.now().isoformat()
            latest_tick = {
                "symbol": DEFAULT_SYMBOL,
                "bid": t.bid,
                "ask": t.ask,
                "last": t.last,
                "timestamp": now,
                "receivedAt": now,
            }
        time.sleep(1)


@app.route("/api/price/mt5")
def get_price():
    symbol = request.args.get("symbol")
    if symbol and symbol != DEFAULT_SYMBOL:
        tick = read_tick(symbol)
        if tick:
            return jsonify(tick)
        return jsonify({"error": f"symbol unavailable: {symbol}", "symbol": symbol}), 404
    return jsonify(latest_tick)


@app.route("/api/symbols")
def get_symbols():
    """List every instrument the Headway account can trade."""
    if not ensure_mt5():
        return jsonify({"error": "MT5 not connected"}), 503
    syms = mt5.symbols_get()
    if syms is None:
        return jsonify({"error": "symbols_get failed", "detail": str(mt5.last_error())}), 500
    out = [
        {
            "name": s.name,
            "description": s.description,
            "path": s.path,
            "visible": bool(s.visible),
            "digits": int(s.digits),
        }
        for s in syms
    ]
    out.sort(key=lambda x: x["name"])
    return jsonify({"count": len(out), "symbols": out})


@app.route("/api/candles")
def get_candles():
    """OHLC candles for any symbol + timeframe."""
    symbol = request.args.get("symbol", DEFAULT_SYMBOL)
    tf_name = (request.args.get("timeframe", "M15")).upper()
    try:
        count = int(request.args.get("count", 400))
    except ValueError:
        return jsonify({"error": "count must be an integer"}), 400
    count = max(10, min(count, 5000))

    timeframe = TIMEFRAMES.get(tf_name)
    if timeframe is None:
        return jsonify({"error": f"unknown timeframe: {tf_name}"}), 400

    if not ensure_mt5():
        return jsonify({"error": "MT5 not connected"}), 503

    if not mt5.symbol_select(symbol, True):
        return jsonify({"error": f"cannot select symbol: {symbol}"}), 404

    rates = mt5.copy_rates_from_pos(symbol, timeframe, 0, count)
    if rates is None or len(rates) == 0:
        return jsonify({"error": f"no candle data for {symbol}", "detail": str(mt5.last_error())}), 404

    offset = server_offset_seconds(symbol)
    candles = [
        {
            "epoch": int(r["time"]) - offset,
            "open": float(r["open"]),
            "high": float(r["high"]),
            "low": float(r["low"]),
            "close": float(r["close"]),
        }
        for r in rates
    ]
    return jsonify({"symbol": symbol, "timeframe": tf_name, "count": len(candles), "candles": candles})


@app.route("/api/candles/batch")
def get_candles_batch():
    """OHLC candles for many symbols at one timeframe — for the forex scanner.

    GET /api/candles/batch?symbols=EURUSD,GBPUSD&timeframe=H1&count=200
      -> { timeframe, count, results: { EURUSD: [ ... ], ... }, errors: { ... } }
    """
    symbols = [s.strip() for s in request.args.get("symbols", "").split(",") if s.strip()]
    if not symbols:
        return jsonify({"error": "symbols is required"}), 400

    tf_name = (request.args.get("timeframe", "M15")).upper()
    try:
        count = int(request.args.get("count", 200))
    except ValueError:
        return jsonify({"error": "count must be an integer"}), 400
    count = max(10, min(count, 5000))

    timeframe = TIMEFRAMES.get(tf_name)
    if timeframe is None:
        return jsonify({"error": f"unknown timeframe: {tf_name}"}), 400

    if not ensure_mt5():
        return jsonify({"error": "MT5 not connected"}), 503

    results = {}
    errors = {}
    for symbol in symbols:
        if not mt5.symbol_select(symbol, True):
            errors[symbol] = "cannot select symbol"
            continue
        rates = mt5.copy_rates_from_pos(symbol, timeframe, 0, count)
        if rates is None or len(rates) == 0:
            errors[symbol] = "no candle data"
            continue
        offset = server_offset_seconds(symbol)
        results[symbol] = [
            {
                "epoch": int(r["time"]) - offset,
                "open": float(r["open"]),
                "high": float(r["high"]),
                "low": float(r["low"]),
                "close": float(r["close"]),
            }
            for r in rates
        ]

    return jsonify({"timeframe": tf_name, "count": count, "results": results, "errors": errors})


@app.route("/health")
def health():
    return jsonify({
        "ok": True,
        "default_symbol": DEFAULT_SYMBOL,
        "mt5_connected": bool(_initialized),
        "timeframes": list(TIMEFRAMES.keys()),
        "endpoints": ["/api/price/mt5", "/api/symbols", "/api/candles", "/api/candles/batch"],
    })


if __name__ == "__main__":
    ensure_mt5()
    threading.Thread(target=poll_default_symbol, daemon=True).start()
    print(f"API running at http://localhost:{PORT}")
    print("  /api/price/mt5?symbol=...   (tick)")
    print("  /api/symbols                (all instruments)")
    print("  /api/candles?symbol=...&timeframe=M15&count=400")
    print("  /api/candles/batch?symbols=EURUSD,GBPUSD&timeframe=H1&count=200\n")
    app.run(host="0.0.0.0", port=PORT)
