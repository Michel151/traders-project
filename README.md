# TradeDesk

A trading platform for personal use first, and later a software product for traders: live charts and
prices, a trading journal that syncs with brokers, a screener, signals, news with impact analysis,
fundamentals, and education.

## Run it

```bash
npm install
npm run dev
# open http://localhost:3000
```

Requires Node.js 20 or newer.

## What works today (phase 1)

- **Markets**: live crypto prices and candlestick charts (1m to 1w) with volume, streamed from Binance's
  public market-data API. No API key needed.
- **Journal**: add, edit and delete trades with entry/exit, SL/TP, size, fees, strategy, timeframe,
  analysis, emotion, mistakes, rating, tags and a chart screenshot link. Stats: net P/L, win rate,
  profit factor, average win/loss, average R. Trades are saved in the browser and can be exported as JSON.

## Roadmap

| Phase | Feature | Notes |
|---|---|---|
| 1 | Live crypto charts and prices | Done (Binance public data) |
| 1 | Manual trading journal | Done (browser storage) |
| 2 | Accounts and database | Sign-in, journal stored in Postgres so it works across devices |
| 2 | Forex, gold and stock prices | Needs a data provider (e.g. Twelve Data, Polygon, Finnhub, OANDA) |
| 3 | Broker sync for the journal | Binance and Bybit via read-only API keys; MT4/MT5 via an Expert Advisor or a bridge service such as MetaApi |
| 3 | Journal analytics | Equity curve, calendar, stats by strategy / session / emotion |
| 4 | Screener | Filters on price, volume, change, indicators across markets |
| 4 | Signals | Rule-based alerts first, then strategy-based signals |
| 5 | Live news with impact explanation | News feed + economic calendar, AI explains likely impact per asset using historical reactions |
| 5 | Fundamentals analysis | Macro data, earnings, AI summaries and recommendations |
| 6 | Landing page, plans and billing | For selling the platform as a service |
| 6 | Education content | Courses and articles |

## Structure

```
src/
  app/            pages (Markets at /, Journal at /journal)
  components/     chart, watchlist, trade form, navigation
  lib/binance.ts  market data (REST history + WebSocket live)
  lib/journal.ts  trade model, storage, P/L and stats
```

The `Trade` model already has `source` and `externalId` fields so broker imports (MT4/MT5, Binance,
Bybit) can be added without changing the journal.
