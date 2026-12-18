# MT4 / MT5 journal export

Free way to get your MetaTrader trades into the TradeDesk journal. The Expert Advisor only **reads**
your history and writes a CSV file. It never places, changes or closes trades.

## Install

1. In MetaTrader: **File > Open Data Folder**.
2. Copy `mt5/TradeDeskExporter.mq5` into `MQL5/Experts/` (or `mt4/TradeDeskExporter.mq4` into `MQL4/Experts/`).
3. Restart MetaTrader, or right-click **Expert Advisors > Refresh** in the Navigator.
4. Drag **TradeDeskExporter** onto any chart. No "Allow Algo Trading" is needed because it doesn't trade.
5. MT4 only: in the **Account History** tab, right-click and choose **All History**, so old trades are included.

The file `tradedesk_trades.csv` appears in `MQL5/Files/` (or `MQL4/Files/`) and is rewritten each time a
trade closes. Keep the EA on a chart and the file stays up to date.

## Import

TradeDesk > **Journal** > **Import CSV**, pick the file. Trades already imported are skipped (matched by
ticket / position id), so you can import the same file again any time to pick up new trades. Then open a
trade and add your analysis, emotion and mistakes.

Times are converted from broker server time to UTC.

## Later

Fully automatic sync (no file step) needs the journal on a server with a database. Then the EA will send
trades straight to TradeDesk with `WebRequest`. Binance Futures and Bybit already sync automatically:
Journal > Connect exchange.
