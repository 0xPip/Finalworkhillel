from flask import Flask, render_template, jsonify, request
from threading import Lock
from datetime import datetime
import random
import json
import os

# файлы фронтенда берём прямо из папки frontend, ничего в ней не меняя
app = Flask(__name__, template_folder="../../frontend/app/templates", static_folder="../../frontend/app/static")
app.json.sort_keys = False  # чтобы монеты шли в том порядке, как записаны
lock = Lock()
DATA_FILE = app.root_path + "/data.json"  # файл сохранения, лежит рядом с main.py

FEE_RATE = 0.001

coins = {
    "BTC": {"name": "Bitcoin", "price": 96420.50, "change": 0, "decimals": 2},
    "ETH": {"name": "Ethereum", "price": 3480.20, "change": 0, "decimals": 2},
    "SOL": {"name": "Solana", "price": 218.75, "change": 0, "decimals": 3},
    "BNB": {"name": "BNB", "price": 712.40, "change": 0, "decimals": 3},
    "XRP": {"name": "XRP", "price": 2.41, "change": 0, "decimals": 4},
    "DOGE": {"name": "Dogecoin", "price": 0.3862, "change": 0, "decimals": 5},
    "ADA": {"name": "Cardano", "price": 1.08, "change": 0, "decimals": 4},
    "TON": {"name": "Toncoin", "price": 5.62, "change": 0, "decimals": 3},
}

prices = {}
balances = {"USDT": 10000.0}
candle_history = {}
history = []
orders = []
last_id = 0

# если сохранение уже есть, продолжаем с него
if os.path.exists(DATA_FILE):
    with open(DATA_FILE, encoding="utf-8") as file:
        saved = json.load(file)
    balances = saved["balances"]
    history = saved["history"]
    orders = saved["orders"]
    last_id = saved["last_id"]
    for coin in saved["prices"]:
        coins[coin]["price"] = saved["prices"][coin]

# начальные свечи за 30 дней
now = int(datetime.now().timestamp())
this_hour = now - now % 3600

for coin in coins:
    price = coins[coin]["price"]
    prices[coin] = price
    balances[coin] = balances.get(coin, 0.0)
    candles = []

    # идём назад: от текущей цены в прошлое
    for hour in range(720):
        open_price = price * (1 + random.uniform(-0.004, 0.004))
        candles.append({
            "time": this_hour - hour * 3600,
            "open": open_price,
            "high": max(open_price, price) * (1 + random.uniform(0, 0.0018)),
            "low": min(open_price, price) * (1 - random.uniform(0, 0.0018)),
            "close": price,
        })
        price = open_price

    candles.reverse()
    candle_history[coin] = candles
    coins[coin]["change"] = (prices[coin] / candles[-24]["open"] - 1) * 100


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/state")
def state():
    with lock:
        return jsonify(
            coins=coins,
            prices=prices,
            balances=balances,
            history=history,
            orders=orders,
            candle_history=candle_history,
        )


@app.post("/api/tick")
def tick():
    with lock:
        now = int(datetime.now().timestamp())
        this_hour = now - now % 3600

        for coin in coins:
            candles = candle_history[coin]

            # начался новый час - новая свеча
            if this_hour > candles[-1]["time"]:
                last_close = candles[-1]["close"]
                candles.append({
                    "time": this_hour,
                    "open": last_close,
                    "high": last_close,
                    "low": last_close,
                    "close": last_close,
                })
                candles.pop(0)

            prices[coin] = prices[coin] * (1 + random.uniform(-0.0005, 0.0005))

            candle = candles[-1]
            candle["close"] = prices[coin]
            candle["high"] = max(candle["high"], prices[coin])
            candle["low"] = min(candle["low"], prices[coin])

            coins[coin]["change"] = (prices[coin] / candles[-24]["open"] - 1) * 100

        # проверяем лимитные ордера (orders[:] - копия списка, потому что удаляем из него)
        for order in orders[:]:
            coin = order["coin"]

            if order["status"] != "Відкритий":
                continue
            if order["side"] == "buy" and prices[coin] > order["price"]:
                continue
            if order["side"] == "sell" and prices[coin] < order["price"]:
                continue

            if order["side"] == "buy":
                balances[coin] += order["amount"]
            else:
                balances["USDT"] += order["total"] - order["fee"]

            order["status"] = "Виконано"
            history.append(order)
            orders.remove(order)

        with open(DATA_FILE, "w", encoding="utf-8") as file:
            json.dump({"prices": prices, "balances": balances, "history": history, "orders": orders, "last_id": last_id}, file)

    return jsonify(ok=True)


@app.post("/api/order")
def place_order():
    global last_id

    data = request.get_json(silent=True) or {}
    coin = data.get("coin")
    side = data.get("side")
    order_type = data.get("type")

    if coin not in coins or side not in ("buy", "sell") or order_type not in ("market", "limit"):
        return jsonify(error="Некоректні дані ордера"), 400

    try:
        price = float(data.get("price"))
        amount = float(data.get("amount"))
    except (TypeError, ValueError):
        return jsonify(error="Некоректна ціна або кількість"), 400

    if not (0 < price < 1000000000 and 0 < amount < 1000000000):
        return jsonify(error="Ціна та кількість мають бути більшими за нуль"), 400

    with lock:
        if order_type == "market":
            price = prices[coin]

        if side == "buy":
            max_amount = balances["USDT"] / (price * (1 + FEE_RATE))
            # запас 1%: цена успевает измениться, а кнопка 100% округляет вверх
            if amount > max_amount * 1.01:
                return jsonify(error="Недостатньо USDT на балансі"), 400
        else:
            max_amount = balances[coin]
            if amount > max_amount + 0.000001:
                return jsonify(error=f"Недостатньо {coin} на балансі"), 400

        amount = min(amount, max_amount)

        if amount <= 0:
            return jsonify(error="Недостатньо коштів на балансі"), 400

        total = price * amount
        fee = total * FEE_RATE
        last_id += 1

        order = {
            "id": last_id,
            "time": datetime.now().strftime("%d.%m.%Y %H:%M:%S"),
            "coin": coin,
            "side": side,
            "type": order_type,
            "price": price,
            "amount": amount,
            "total": total,
            "fee": fee,
        }

        # списываем то, что отдаём (для лимитного ордера это резерв)
        if side == "buy":
            balances["USDT"] = round(balances["USDT"] - total - fee, 8)
        else:
            balances[coin] = round(balances[coin] - amount, 8)

        if order_type == "limit":
            order["status"] = "Відкритий"
            orders.append(order)
            message = "Лімітний ордер створено"
        else:
            # рыночный ордер исполняется сразу
            if side == "buy":
                balances[coin] += amount
            else:
                balances["USDT"] += total - fee

            order["status"] = "Виконано"
            history.append(order)
            message = "Операцію успішно виконано"

        with open(DATA_FILE, "w", encoding="utf-8") as file:
            json.dump({"prices": prices, "balances": balances, "history": history, "orders": orders, "last_id": last_id}, file)
        return jsonify(message=message)


@app.post("/api/cancel/<int:order_id>")
def cancel_order(order_id):
    with lock:
        for order in orders:
            if order["id"] == order_id and order["status"] == "Відкритий":
                # возвращаем резерв
                if order["side"] == "buy":
                    balances["USDT"] += order["total"] + order["fee"]
                else:
                    balances[order["coin"]] += order["amount"]

                order["status"] = "Скасований"
                with open(DATA_FILE, "w", encoding="utf-8") as file:
                    json.dump({"prices": prices, "balances": balances, "history": history, "orders": orders, "last_id": last_id}, file)
                return jsonify(message="Ордер скасовано")

    return jsonify(error="Активний ордер не знайдено"), 404


if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)