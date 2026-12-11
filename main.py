from flask import Flask, jsonify

app = Flask(__name__)

prices = {"BTC": 60000, "ETH": 3000, "SOL": 150}
balance = {"USD": 100000, "BTC": 0, "ETH": 0, "SOL": 0}


@app.route("/")
def home():
    return jsonify({"message": "Crypto exchange backend works"})


@app.route("/prices")
def get_prices():
    return jsonify(prices)


@app.route("/balance")
def get_balance():
    return jsonify(balance)


@app.route("/buy/<coin>/<int:amount>")
def buy(coin, amount):
    cost = prices[coin] * amount
    if balance["USD"] < cost:
        return jsonify({"error": "Not enough USD"}), 400
    balance["USD"] = balance["USD"] - cost
    balance[coin] = balance[coin] + amount
    return jsonify(balance)


app.run(host="0.0.0.0", port=5000)