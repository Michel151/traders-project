//+------------------------------------------------------------------+
//| TradeDeskExporter.mq4                                            |
//| Writes your closed trades to MQL4/Files/<FileName> in TradeDesk  |
//| CSV format, on start and whenever a trade closes.                |
//| Tip: in the Account History tab choose "All History" first.      |
//| Read-only: this EA never opens, changes or closes trades.        |
//+------------------------------------------------------------------+
#property copyright "TradeDesk"
#property version   "1.00"
#property strict

input string FileName = "tradedesk_trades.csv";

int lastCount = -1;

string Iso(datetime serverTime)
  {
   long off = (long)TimeCurrent() - (long)TimeGMT();
   off = (long)MathRound(off / 900.0) * 900;
   string s = TimeToString((datetime)((long)serverTime - off), TIME_DATE | TIME_SECONDS);
   StringReplace(s, ".", "-");
   StringReplace(s, " ", "T");
   return s + "Z";
  }

void Export()
  {
   int h = FileOpen(FileName, FILE_WRITE | FILE_CSV | FILE_ANSI, ',');
   if(h == INVALID_HANDLE)
     {
      Print("TradeDesk: cannot open file ", FileName, " error ", GetLastError());
      return;
     }
   FileWrite(h, "source", "externalId", "symbol", "side", "quantity", "entryPrice", "exitPrice",
             "stopLoss", "takeProfit", "openedAt", "closedAt", "fees", "pnl");
   int written = 0;
   for(int i = 0; i < OrdersHistoryTotal(); i++)
     {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_HISTORY)) continue;
      int type = OrderType();
      if(type != OP_BUY && type != OP_SELL) continue; // skip balance, pending, etc.
      if(OrderCloseTime() == 0) continue;
      int d = (int)MarketInfo(OrderSymbol(), MODE_DIGITS);
      if(d <= 0) d = 5;
      double costs = OrderCommission() + OrderSwap();
      FileWrite(h, "mt4", IntegerToString(OrderTicket()), OrderSymbol(), type == OP_BUY ? "buy" : "sell",
                DoubleToString(OrderLots(), 2),
                DoubleToString(OrderOpenPrice(), d), DoubleToString(OrderClosePrice(), d),
                DoubleToString(OrderStopLoss(), d), DoubleToString(OrderTakeProfit(), d),
                Iso(OrderOpenTime()), Iso(OrderCloseTime()),
                DoubleToString(-costs, 2), DoubleToString(OrderProfit() + costs, 2));
      written++;
     }
   FileClose(h);
   lastCount = OrdersHistoryTotal();
   PrintFormat("TradeDesk: exported %d closed trades to MQL4/Files/%s", written, FileName);
  }

int OnInit()
  {
   Export();
   EventSetTimer(60);
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason) { EventKillTimer(); }

void OnTick()  { if(OrdersHistoryTotal() != lastCount) Export(); }
void OnTimer() { if(OrdersHistoryTotal() != lastCount) Export(); }
//+------------------------------------------------------------------+
