# Data Contract

| Data | Current source | Freshness | Attribution and limitations |
|---|---|---|---|
| IDX daily OHLCV and company quotes | Yahoo Finance symbols (including `.JK`) via `yfinance` | Quotes may be delayed about 15 minutes during market hours; historical prices are end-of-day | Attribute Yahoo Finance as the source. Public display and redistribution rights have not been verified. |
| Company news and fundamentals | Not currently integrated | Not applicable | Do not imply that news or a live fundamental feed is available. |
| Level-2 order book and paid order flow | Not used | Not applicable | No paid order-flow source is integrated. |
| Portfolio transactions | Manually entered by the user | Updated when the user records or edits a transaction | The application is not connected to a broker and does not send orders. |

Market-data API responses and the UI identify Yahoo Finance as the source where applicable.
Data refresh time and freshness warnings must not be presented as a guarantee of
sub-five-second real-time delivery. Portfolio valuation and unrealized P&L use the latest
available quote and are incomplete when a quote is stale or missing.

The system is for research and decision support only. It must not claim guaranteed
accuracy or profit, provide an implied execution service, or obscure source attribution
and known freshness/licensing limits.
