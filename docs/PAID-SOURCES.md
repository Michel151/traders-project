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

## Also needs paying for later (not data)

- Hosting the app for customers (Hostinger plan already owned; may need a Node-capable VPS).
- User accounts and a database (e.g. Supabase) when the journal moves to the cloud.
- AI analysis for news (Claude API usage) when News & Fundamentals is built.
- Live news feed for the news module.
- Fully automatic MT5 sync (likely MetaApi or a small bridge server).
