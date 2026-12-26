from flask import Flask, render_template, jsonify, request
from threading import Lock
from datetime import datetime
import random

app = Flask(__name__)
lock = Lock()

COINS = {
    "BTC": {"name": "Bitcoin", "price": 96420.50, "change": 2.84, "decimals": 2},
    "ETH": {"name": "Ethereum", "price": 3480.20, "change": 1.62, "decimals": 2},
    "SOL": {"name": "Solana", "price": 218.75, "change": 5.31, "decimals": 3},
    "BNB": {"name": "BNB", "price": 712.40, "change": -0.82, "decimals": 3},
    "XRP": {"name": "XRP", "price": 2.41, "change": 3.15, "decimals": 4},
    "DOGE": {"name": "Dogecoin", "price": 0.3862, "change": -1.24, "decimals": 5},
    "ADA": {"name": "Cardano", "price": 1.08, "change": 0.94, "decimals": 4},
    "TON": {"name": "Toncoin", "price": 5.62, "change": 2.08, "decimals": 3},
}
prices = {symbol: data["price"] for symbol, data in COINS.items()}
balances = {"USDT": 10000.0, **{symbol: 0.0 for symbol in COINS}}
history = []
orders = []
price_history = {}
candle_history = {}
for symbol, data in COINS.items():
    p = data["price"]
    points = []
    candles = []
    now = int(datetime.now().timestamp())
    for index in range(72):
        open_price = p
        close_price = p * (1 + random.uniform(-0.004, 0.004))
        high_price = max(open_price, close_price) * (1 + random.uniform(0, 0.0018))
        low_price = min(open_price, close_price) * (1 - random.uniform(0, 0.0018))
        p = close_price
        points.append(round(close_price, 8))
        candles.append({
            "time": now - (71-index) * 3600,
            "open": round(open_price, 8), "high": round(high_price, 8),
            "low": round(low_price, 8), "close": round(close_price, 8)
        })
    price_history[symbol] = points
    candle_history[symbol] = candles

FEE_RATE = 0.001


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/state")
def state():
    with lock:
        return jsonify({
            "coins": COINS,
            "prices": prices,
            "balances": balances,
            "history": history[-100:],
            "orders": orders[-100:],
            "price_history": price_history,
            "candle_history": candle_history,
            "fee_rate": FEE_RATE,
        })


@app.post("/api/tick")
def tick():
    # тут монетки дергаються — демо ціни
    with lock:
        for symbol in COINS:
            old_price = prices[symbol]
            new_price = old_price * (1 + random.uniform(-0.0005, 0.0005))
            prices[symbol] = new_price
            price_history[symbol].append(round(new_price, 8))
            price_history[symbol] = price_history[symbol][-72:]
            # тут свічка обновляється, для лайва нужен фід
            candle = candle_history[symbol][-1]
            candle["close"] = round(new_price, 8)
            candle["high"] = round(max(candle["high"], new_price), 8)
            candle["low"] = round(min(candle["low"], new_price), 8)
        return jsonify({"prices": prices, "price_history": price_history, "candle_history": candle_history})


@app.post("/api/order")
def place_order():
    data = request.get_json(silent=True) or {}
    symbol = str(data.get("coin", "")).upper()
    side = str(data.get("side", "")).lower()
    order_type = str(data.get("type", "market")).lower()

    if symbol not in COINS:
        return jsonify(error="Невідома монета"), 400
    if side not in ("buy", "sell"):
        return jsonify(error="Невірний тип операції"), 400
    if order_type not in ("market", "limit"):
        return jsonify(error="Невірний тип ордера"), 400

    try:
        amount = float(data.get("amount", 0))
        requested_price = float(data.get("price", 0))
    except (TypeError, ValueError):
        return jsonify(error="Некоректна ціна або кількість"), 400

    if amount <= 0 or requested_price <= 0:
        return jsonify(error="Ціна та кількість мають бути більшими за нуль"), 400

    with lock:
        execution_price = prices[symbol] if order_type == "market" else requested_price
        total = execution_price * amount
        fee = total * FEE_RATE

        record = {
            "id": len(history) + len(orders) + 1,
            "time": datetime.now().strftime("%d.%m.%Y %H:%M:%S"),
            "coin": symbol,
            "side": side,
            "type": order_type,
            "price": round(execution_price, 8),
            "amount": amount,
            "total": round(total, 8),
            "fee": round(fee, 8),
        }

        if order_type == "limit":
            record["status"] = "Відкритий"
            orders.append(record)
            return jsonify(message="Лімітний ордер створено", order=record, balances=balances)

        if side == "buy":
            if balances["USDT"] < total + fee:
                return jsonify(error="Недостатньо USDT на балансі"), 400
            balances["USDT"] -= total + fee
            balances[symbol] += amount
        else:
            if balances[symbol] < amount:
                return jsonify(error=f"Недостатньо {symbol} на балансі"), 400
            balances[symbol] -= amount
            balances["USDT"] += total - fee

        record["status"] = "Виконано"
        history.append(record)
        return jsonify(message="Операцію успішно виконано", trade=record, balances=balances)


@app.post("/api/cancel/<int:order_id>")
def cancel_order(order_id):
    with lock:
        for order in orders:
            if order["id"] == order_id and order["status"] == "Відкритий":
                order["status"] = "Скасований"
                return jsonify(message="Ордер скасовано")
    return jsonify(error="Активний ордер не знайдено"), 404


if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)

