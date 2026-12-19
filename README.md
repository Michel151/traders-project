# TradeDesk

A crypto and forex trading platform for personal use first, and later a software product for traders: live charts and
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

- **Markets**: candlestick charts (1m to 1w) with volume and a watchlist grouped by market.
  - Crypto: live, streamed from Binance's public market-data API.
  - Forex majors and crosses, XAU/USD, XAG/USD and DXY: Yahoo Finance's free chart data through `/api/yahoo/*`, refreshed every 10 to 15 seconds. Unofficial and may be delayed;
    fine for personal use, replace with a licensed provider before selling the platform.
  - No API keys needed for either.
  - Chart types (candles, hollow, Heikin Ashi, bars, line, area), time zone picker, PNG snapshot, fullscreen,
    and older crypto history loads as you scroll left.
- **Chart navigation** (TradingView-style): drag to pan in any direction, wheel to zoom, drag the price or time axis to stretch,
  right-click menu (reset view, copy price, alert / horizontal / vertical line at the cursor, add indicator, log and percent
  scale, hide or remove drawings, remove indicators, snapshot, fullscreen), "scroll to latest bar" button, `%` / `log` / `auto`
  scale toggles, Alt+R resets the view, `/` opens Indicators.
- **Indicator templates**: save the current indicator set under a name and apply or add it on any chart; five built-in sets.
- **Watchlists**: Favourites plus your own lists (rename, delete), search across every Binance USDT/USDC pair and
  forex, sortable columns, and a symbol panel with 24h range and volume.
- **Multi-chart**: 1, 2 (side by side or stacked) or 4 charts, each with its own symbol, timeframe and indicators;
  optional crosshair and timeframe sync. The watchlist changes the active (outlined) chart.
- **Indicators** (TradingView-style): EMA, SMA, WMA, Bollinger, VWAP (session/week/month with bands), Supertrend, Ichimoku Cloud, Pivot Points (classic/Fibonacci/Camarilla), Volume Profile Visible Range, RSI, MACD, Stochastic, ATR; searchable picker,
  multiple instances, hide/show, settings (inputs + colours), collapsible legend.
- **Drawing tools** (TradingView-style): grouped left toolbar with flyout menus that remember the last tool.
  Trend line, ray, info line, extended line, horizontal line/ray, vertical line, cross line, parallel channel,
  Fib retracement, trend-based Fib extension, pitchfork, brush, rectangle, arrow, arrow marks, text, long/short
  position, price range, date range, date & price range. Floating toolbar (colour, width, line style, settings,
  alert, clone, lock, remove), settings dialog (style / text / coordinates), right-click menu, axis labels for
  the selected drawing, Shift to snap angles, magnet, stay-in-drawing mode, lock all, hide all, remove all,
  undo/redo (Ctrl+Z / Ctrl+Y), clone (Ctrl+D), Delete key. Saved per symbol.
- **Price alerts**: crossing / crossing up / crossing down at a price or on a drawn line (trend line alerts),
  once or every time. "+" button on the price scale (TradingView style) for one-click alerts or horizontal
  lines; alert lines can be dragged to a new price or cancelled with ×. Toast, sound and browser notification. Alert list in the sidebar. Alt+A creates one.
  Alerts run while the app is open in the browser; server-side alerts (Telegram/email) come with the backend.
- **Journal**: dashboard (net P/L, win rate, profit factor, expectancy, payoff, max drawdown, avg R,
  streaks), equity curve with drawdown, daily P/L calendar, setups and long/short breakdowns.
  Trades tab with sorting and filters (date range, symbol, side, setup, tag, account, result, note search).
  Reports by setup, symbol, side, session, weekday, hour, emotion, mistake, tag, account and holding time.
- **Trade review page** (`/journal/<id>`): candle chart of the trade with entry/exit markers and entry, exit,
  SL and TP lines; setup, timeframe, SL/TP for R, followed-plan, execution stars, emotion and mistake tags,
  tags, analysis and lessons, screenshots (paste with Ctrl+V, drop or upload; stored in IndexedDB).
- **Position size calculator** (Journal > Position size): lots (standard/mini/micro) for forex and gold,
  coins for crypto, from balance, risk % or $, entry, stop and target. Pip value converts non-USD quotes
  (e.g. GBPJPY) with a live rate. "Log this trade in the journal" opens a new trade with the planned risk,
  which is then used for R.
- **Account balance** (Journal > Balance): starting balance, start date, default risk % and deposits /
  withdrawals per book. The dashboard shows balance, % return and % max drawdown.
- **Playbooks** tab: setups with rule checklists (templates included). Tick the rules on each trade's
  page; each playbook shows net P/L, win rate and "all rules met" vs "rules broken" results.
- **Notebook** tab: daily pre-session plan (bias, levels, news, mood, sleep, focus), after-session review,
  and that day's trades and P/L.
- **Auto-sync** (Journal > Connect exchange): Binance USDⓈ-M Futures (last 90 days, fills rebuilt into
  positions) and Bybit USDT/USDC perpetuals (closed P/L, last 2 years) with **read-only** API keys.
  Keys stay in the browser and go only through this app's `/api/sync` route to the exchange. Syncs on open
  if the last sync is older than 30 minutes. Re-syncing never overwrites your notes.
  Note: Binance and Bybit block some server locations (e.g. the US), so run the app on your PC or pick
  an allowed hosting region.
- **Screener** (`/screener`): scans the top 50/100/200 Binance USDT pairs by volume and 35 forex pairs plus
  gold and silver on 1h, 4h or 1D candles. Columns: price, 24h and 7d change, 24h volume, relative volume,
  RSI(14), trend (price vs EMA 20 vs EMA 50), ATR %, distance from the 20-bar high and signal tags.
  Presets: top gainers/losers, breakouts, breakdowns, oversold, overbought, strong up/down trend, EMA 20/50
  crosses and volume spikes. Sort any column, search, filter by volume, star a pair into the watchlist, or
  click a row to open it on the Markets chart at the same timeframe.
- **News & calendar** (`/news`): headlines from free RSS feeds (CoinDesk, Cointelegraph, Decrypt, The Block,
  Bitcoin Magazine, FXStreet, investingLive, Federal Reserve, ECB), tagged by keyword with the coins,
  currencies and topics they cover; filters by market, asset, topic and search; "most mentioned" in 24h.
  Economic calendar for this week and next (Forex Factory weekly feed) in your own time zone, with impact
  and currency filters, a countdown to the next high-impact event, and for each event a plain-language
  "why it matters", which direction is good for the currency, and the pairs it moves (click to open the chart).
- **AI analyst** (News page, uses the Claude API, pay per use): "AI analysis" on any headline (which assets
  move, which way, how strongly, for how long, what to watch), an AI market briefing from the latest
  headlines, an "AI prediction" for each calendar event (likely result vs forecast with beat / in-line / miss
  scenarios, probabilities and the expected reaction per pair) and a week-ahead outlook. Pick the model
  (Opus 5.5 default, Sonnet 5.5, Haiku 5.5) under AI settings. Each answer shows its approximate cost and is
  cached, so opening it again is free. Key: paste it under AI settings (kept in your browser and sent only to
  this app's server per request), or put `ANTHROPIC_API_KEY=...` in `.env.local` on the server.
- **Crypto insights** (`/insights`): Fear & Greed gauge and history (alternative.me), US spot Bitcoin and
  Ether ETF flows with per-fund breakdown (TFTC/SoSoValue, Farside), Binance futures positioning (funding,
  open interest vs price, long/short accounts, taker buy/sell), on-chain data (BTC MVRV and active
  addresses from Coin Metrics Community, hashrate, fees, mempool and difficulty from mempool.space),
  market cap and dominance (CoinGecko) and stablecoin supply (DefiLlama). A rules-based "Market read"
  turns these into plain-language signals. All sources are free with no keys; they are cached on the
  server (5 to 30 minutes). Coin Metrics Community data is licensed for non-commercial use only, so swap it
  for a paid feed before selling the app.
  Extra tabs on the same page:
  - **Whales**: positions of the most profitable large Hyperliquid accounts (per-coin long/short split,
    biggest open positions with leverage and liquidation price) and large on-chain transfers (100+ BTC,
    1,000+ ETH from Blockchair) with known exchange wallets marked as inflow or outflow.
  - **Smart money**: Binance top traders vs the crowd (long/short ratios with a plain-language read) and the
    weekly CFTC Commitments of Traders for currencies, gold, silver, CME bitcoin/ether and indices, with net
    position, weekly change, 1-year index and the bias for the pair you trade.
  - **Correlation**: 30/90/180-day correlation matrix of crypto, forex and macro (DXY, gold, S&P 500, Nasdaq,
    10Y yield, oil), what Bitcoin is moving with, and a rolling 30-day chart for any two markets.
  - **Token unlocks**: upcoming cliff and linear unlocks with value and % of market cap (DefiLlama dataset).
  - **USD / USDT**: dollar direction from DXY trend and US 10Y yield, USDT/USDC supply flows, USDT dominance,
    the USDT peg and the USDT/IDR premium on Indodax, plus what the dollar move means for each pair.
- **Signals** (`/signals`): scans crypto (top coins by volume) and forex/gold on 15m, 30m, 1h, 4h or 1d for four
  setups: trend pullback, breakout, RSI reversal and EMA cross. Each setup has entry, stop (structure + ATR),
  TP1 (1.5R) and TP2 (2.5-3R) and a 0-100 score (grade A/B/C) that adds the higher-timeframe trend, smart
  money (Binance top traders for crypto, CFTC COT for currencies), the US dollar direction and warns about
  high-impact news in the next 24 hours. "Chart" opens the market with a long/short position drawn. Every scan
  also backtests the rules on the last ~300 bars of each market, and every signal is saved and followed until
  it hits its stop or targets, so the History tab shows real win rates per strategy, grade and market.
  The **TradeDesk Signals** chart indicator (Indicators > TradeDesk Signals) draws the same setups on any
  chart: buy/sell arrows with the strategy code (PB pullback, BO breakout, RV RSI reversal, X EMA cross),
  each finished setup's result in R, the stop/TP1/TP2 box of the running setup, and win rate in the legend.
- **Supply & Demand (your strategy)**: chart indicator (Indicators > Supply & Demand) and a fifth Signals
  strategy, also on 15m and 30m. Bias from market structure on Monthly, Weekly, Daily and 4H (HH/HL vs LH/LL,
  BOS and CHoCH, with how the last candle of each closed). Draws supply and demand zones (the base behind
  each break of structure: the quiet candles before the strong move, body to wick, at most 2 ATR tall; fresh or tested), the Fibonacci of the current leg (50% equilibrium, 61.8-78.6%
  OTE, discount and premium), previous month/week/day high, low and close, and an auto trendline. Entries:
  price returns to a fresh zone in the discount half (premium for shorts) in the bias direction and rejects it
  (or a limit order at the zone edge), stop under the zone or the previous support/resistance, target the
  next opposite level only if RR is at least 1:2 (so no buying into resistance or selling into support), stop
  to break-even at 1R. Score rises when the zone lines up with the OTE or a key level. Logic in `src/lib/sd.ts`.
  4H and Daily zones are projected onto lower charts and may be traded against the M/W/D bias once the chart's
  own structure has turned (e.g. a Daily demand holding plus a 1H CHoCH up). The chart shows a trading plan card
  (entry, SL, TP, BE), and Signals lists the plan as a pending limit order until price fills it or misses it.
  Signals > S&D backtest runs the rules over the top 10/20/30 Binance pairs for 30/90/180 days on 15m-4H and
  reports win rate, R, profit factor and drawdown by timeframe, zone, bias, side and pair (`src/lib/sdBacktest.ts`).
  "Log plan" (chart legend) and "Log to journal" (Signals card) save the plan to the journal with a chart
  snapshot, sized from the journal account's risk %. TradeDesk then follows it on the chart (waiting for the
  limit, open, stop at break-even, closed at target/stop/BE or not filled) and fills in the exit (`src/lib/planJournal.ts`).
- **Smart alerts** (Signals > Smart alerts): automatic scans after each candle close, alerts for new
  signals above a score (optionally watchlist only), reminders before high-impact news, delivered as desktop
  notifications, sound and Telegram (your own bot token, kept in the browser). Runs while TradeDesk is open
  in any tab; one tab does the work so alerts are not doubled.
- **Journal import**: CSV import with duplicate detection, plus free MT4/MT5 Expert Advisors that export
  closed trades automatically. See [integrations/README.md](integrations/README.md).

## Roadmap

| Phase | Feature | Notes |
|---|---|---|
| 1 | Live crypto charts and prices | Done (Binance public data) |
| 1 | Manual trading journal | Done (browser storage) |
| 2 | Forex and gold prices | Done (free Yahoo data); upgrade to a licensed feed later |
| 2 | MT4/MT5 journal import | Done (free EA writes CSV, journal imports it) |
| 3 | Accounts and database | Sign-in, journal stored in Postgres so it works across devices |
| 3 | Automatic broker sync | Done for Binance Futures and Bybit (read-only keys); MT4/MT5 direct send needs the server database |
| 3 | Journal analytics | Done: equity curve, calendar, reports by setup / session / emotion / mistake |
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

## Deployment (later)

Planned: Vercel + Supabase (Postgres). The owner also has a Hostinger account; Hostinger can run this
app on a plan with Node.js support or a VPS (`npm run build && npm start`). Static-only shared hosting
won't work because the app uses server routes.
