# Data sources to upgrade before selling TradeDesk

Everything today runs on free sources. That is fine for personal use, but some of them do not allow
commercial use or have tight limits. Revisit this list before TradeDesk is sold as a service.

| Feature | Free source today | Why it needs a look | Paid / licensed options to compare |
|---|---|---|---|
| Forex, metals and index charts and quotes (Markets) | Yahoo Finance unofficial endpoints | Not an official API; no licence for commercial use; can break without notice | Twelve Data, Polygon.io (forex), OANDA, Finage, broker feed (e.g. MT5) |
| BTC MVRV and active addresses (Insights) | Coin Metrics Community API | Licensed CC BY-NC 4.0: non-commercial only | Coin Metrics Pro, Glassnode, CryptoQuant |
| Bitcoin ETF flows (Insights) | TFTC open JSON (figures from SoSoValue) | Must keep "Data provided by SoSoValue" credit; check commercial terms | SoSoValue Open API (keyed), CoinGlass API, Glassnode |
| Ether ETF flows, BTC fallback (Insights) | Farside Investors web table (scraped) | Scraping a website; no API or licence; layout can change | SoSoValue Open API, CoinGlass API |
| Market cap and dominance (Insights) | CoinGecko public API | Free tier is rate limited; commercial use needs a paid plan | CoinGecko paid plan, CoinMarketCap API |
| Fear & Greed index (Insights) | alternative.me API | Free with attribution; check terms for a paid product | CoinMarketCap Fear & Greed, CoinGlass |
| Stablecoin supply (Insights) | DefiLlama API | Free and open; check terms | DefiLlama Pro if limits are hit |
| Economic calendar (News) | Forex Factory weekly JSON (nfs.faireconomy.media) | Unofficial feed, no licence for commercial use, no actual figures in the weekly file, blocks frequent fetching | Trading Economics API, Finnhub economic calendar, FinanceCalendar API, FMP |
| News headlines (News) | Publishers' public RSS feeds (CoinDesk, Cointelegraph, FXStreet…) | Fine to show headlines with links for personal use; a paid product should check each publisher's terms | CryptoPanic API, Benzinga, NewsAPI, Finnhub news |
| AI analysis of news and calendar predictions (News) | Claude API with your own key (pay per use, already paid) | About $0.01 to $0.15 per analysis with Opus 5.5; cheaper with Sonnet 5.5 or Haiku 5.5. For customers, decide who pays: one company key with limits per user, or customers bring their own key | Claude API (Anthropic) |
| Crypto charts, futures data (Markets, Insights) | Binance public API and data-api.binance.vision | Free public market data; heavy server use can hit IP limits | Binance with own keys per region, Kaiko, CoinAPI |
| Hashrate, fees, mempool (Insights) | mempool.space public API | Free; rate limited for heavy use | Self-hosted mempool instance, mempool.space enterprise |
| Whale transfers BTC / ETH (Insights > Whales) | Blockchair API without a key | Free tier is about 30 requests a minute and may ban heavy users; commercial use needs a key. Exchange wallet labels are a short hand-made list | Blockchair API key, Whale Alert API, Arkham, Nansen (labelled wallets) |
| Whale positions (Insights > Whales) | Hyperliquid public leaderboard and info API | Free and public on-chain data; only covers Hyperliquid traders | HyperDash / CoinGlass Hyperliquid data; Nansen or Arkham for "smart money" wallets across chains |
| Top traders vs crowd (Insights > Smart money) | Binance futures public ratios | Free public market data, Binance only | CoinGlass API (all exchanges) |
| Commitments of Traders (Insights > Smart money) | CFTC public reporting API | US government data, public domain, free | None needed |
| Correlation (Insights > Correlation) | Binance + Yahoo daily closes | Same Yahoo licence issue as Markets | Same as Markets row |
| Token unlocks (Insights > Token unlocks) | DefiLlama public emissions dataset (about 22 MB file) | DefiLlama's unlocks API itself is Pro (paid); the public file is free but large and unofficial to use this way | DefiLlama Pro, Tokenomist (ex Token Unlocks) API, Messari unlocks |
| USD / USDT (Insights > USD / USDT) | Yahoo (DXY, 10Y yield, USD/IDR), DefiLlama stablecoins, CoinGecko, Kraken, Indodax | Yahoo licence as above; CoinGecko rate limit | Twelve Data / FRED for DXY and yields, CoinGecko paid plan |
| Telegram alerts (Signals) | Telegram Bot API with your own bot | Free | None needed |

## Also needs paying for later (not data)

- Hosting the app for customers (Hostinger plan already owned; may need a Node-capable VPS).
- User accounts and a database (e.g. Supabase) when the journal moves to the cloud.
- AI analysis for news (Claude API usage) when News & Fundamentals is built.
- Live news feed for the news module.
- A small always-on server (worker) so smart alerts and signal scans run when no browser is open.
- Fully automatic MT5 sync (likely MetaApi or a small bridge server).
