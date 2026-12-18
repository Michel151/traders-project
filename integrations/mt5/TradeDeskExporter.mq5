//+------------------------------------------------------------------+
//| TradeDeskExporter.mq5                                            |
//| Writes your closed trades to MQL5/Files/<FileName> in TradeDesk  |
//| CSV format, on start and every time a deal is closed.            |
//| Import that file in TradeDesk > Journal > Import CSV.            |
//| Read-only: this EA never opens, changes or closes trades.        |
//+------------------------------------------------------------------+
#property copyright "TradeDesk"
#property version   "1.00"
#property strict

input int    DaysBack = 365;                 // How many days of history to export
input string FileName = "tradedesk_trades.csv";

struct Pos
  {
   ulong    id;
   string   symbol;
   string   side;
   double   volIn;
   double   priceInSum;   // price * volume, for a volume-weighted entry
   datetime timeIn;
   double   volOut;
   double   priceOutSum;
   datetime timeOut;
   double   profit;
   double   costs;        // commission + swap + fee (negative = cost)
   double   sl;
   double   tp;
   int      digits;
  };

Pos positions[];

//--- server time -> UTC, offset rounded to 15 minutes
string Iso(datetime serverTime)
  {
   long off = (long)TimeTradeServer() - (long)TimeGMT();
   off = (long)MathRound(off / 900.0) * 900;
   string s = TimeToString((datetime)((long)serverTime - off), TIME_DATE | TIME_SECONDS);
   StringReplace(s, ".", "-");
   StringReplace(s, " ", "T");
   return s + "Z";
  }

int FindPos(ulong id)
  {
   for(int i = 0; i < ArraySize(positions); i++)
      if(positions[i].id == id) return i;
   int n = ArraySize(positions);
   ArrayResize(positions, n + 1);
   ZeroMemory(positions[n]);
   positions[n].id = id;
   return n;
  }

void Export()
  {
   ArrayResize(positions, 0);
   if(!HistorySelect(TimeCurrent() - (datetime)DaysBack * 86400, TimeCurrent() + 86400))
     {
      Print("TradeDesk: HistorySelect failed");
      return;
     }

   int total = HistoryDealsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0) continue;
      long type = HistoryDealGetInteger(deal, DEAL_TYPE);
      if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL) continue; // skip balance, credit, etc.

      long entry   = HistoryDealGetInteger(deal, DEAL_ENTRY);
      ulong posId  = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      double vol   = HistoryDealGetDouble(deal, DEAL_VOLUME);
      double price = HistoryDealGetDouble(deal, DEAL_PRICE);
      datetime t   = (datetime)HistoryDealGetInteger(deal, DEAL_TIME);
      int k = FindPos(posId);

      positions[k].costs += HistoryDealGetDouble(deal, DEAL_COMMISSION)
                          + HistoryDealGetDouble(deal, DEAL_SWAP)
                          + HistoryDealGetDouble(deal, DEAL_FEE);
      positions[k].profit += HistoryDealGetDouble(deal, DEAL_PROFIT);

      if(entry == DEAL_ENTRY_IN)
        {
         string sym = HistoryDealGetString(deal, DEAL_SYMBOL);
         positions[k].symbol = sym;
         positions[k].side   = (type == DEAL_TYPE_BUY) ? "buy" : "sell";
         positions[k].digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
         if(positions[k].timeIn == 0) positions[k].timeIn = t;
         positions[k].volIn      += vol;
         positions[k].priceInSum += price * vol;
         positions[k].sl = HistoryDealGetDouble(deal, DEAL_SL);
         positions[k].tp = HistoryDealGetDouble(deal, DEAL_TP);
        }
      else if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY || entry == DEAL_ENTRY_INOUT)
        {
         positions[k].volOut      += vol;
         positions[k].priceOutSum += price * vol;
         positions[k].timeOut = t;
         // SL/TP at close time is more accurate if it was moved during the trade
         double sl = HistoryDealGetDouble(deal, DEAL_SL), tp = HistoryDealGetDouble(deal, DEAL_TP);
         if(sl > 0) positions[k].sl = sl;
         if(tp > 0) positions[k].tp = tp;
        }
     }

   int h = FileOpen(FileName, FILE_WRITE | FILE_CSV | FILE_ANSI, ',');
   if(h == INVALID_HANDLE)
     {
      Print("TradeDesk: cannot open file ", FileName, " error ", GetLastError());
      return;
     }
   FileWrite(h, "source", "externalId", "symbol", "side", "quantity", "entryPrice", "exitPrice",
             "stopLoss", "takeProfit", "openedAt", "closedAt", "fees", "pnl");

   int written = 0;
   for(int i = 0; i < ArraySize(positions); i++)
     {
      Pos p = positions[i];
      if(p.volIn <= 0 || p.volOut < p.volIn - 1e-8) continue; // only fully closed positions
      int d = p.digits > 0 ? p.digits : 5;
      FileWrite(h, "mt5", (string)p.id, p.symbol, p.side,
                DoubleToString(p.volIn, 2),
                DoubleToString(p.priceInSum / p.volIn, d),
                DoubleToString(p.priceOutSum / p.volOut, d),
                DoubleToString(p.sl, d), DoubleToString(p.tp, d),
                Iso(p.timeIn), Iso(p.timeOut),
                DoubleToString(-p.costs, 2),
                DoubleToString(p.profit + p.costs, 2));
      written++;
     }
   FileClose(h);
   PrintFormat("TradeDesk: exported %d closed trades to MQL5/Files/%s", written, FileName);
  }

int OnInit()
  {
   Export();
   return(INIT_SUCCEEDED);
  }

void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
  {
   if(trans.type == TRADE_TRANSACTION_DEAL_ADD) Export();
  }
//+------------------------------------------------------------------+
