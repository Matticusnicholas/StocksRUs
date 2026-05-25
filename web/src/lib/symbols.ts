// Single source of truth for asset-class detection + cross-system symbol translation.
// Crypto canonical form is `XXX/USD` (Alpaca style). Use the helpers when crossing system boundaries.

export type AssetClass = "equity" | "crypto";

// Matches both canonical "BTC/USD" AND Alpaca-positions format "BTCUSD"
const CRYPTO_SLASH_RE = /^[A-Z0-9]{2,8}\/(USD|USDT|USDC)$/;
const CRYPTO_NOSLASH_RE = /^[A-Z0-9]{2,8}(USD|USDT|USDC)$/;

export function classify(symbol: string): AssetClass {
  const upper = symbol.toUpperCase();
  if (CRYPTO_SLASH_RE.test(upper)) return "crypto";
  if (CRYPTO_NOSLASH_RE.test(upper)) return "crypto";
  return "equity";
}

export function isCrypto(symbol: string): boolean {
  return classify(symbol) === "crypto";
}

// Alpaca uses BTC/USD natively. Pass through.
export function toAlpaca(symbol: string): string {
  return symbol.toUpperCase();
}

// yfinance uses BTC-USD (dash). Replace the slash.
export function toYahoo(symbol: string): string {
  return symbol.toUpperCase().replace("/", "-");
}

// Finnhub /company-news doesn't support crypto pairs. Callers should skip
// crypto symbols there and use /news?category=crypto instead.
export function supportsFinnhubCompanyNews(symbol: string): boolean {
  return !isCrypto(symbol);
}

// Pretty form for the UI — equity symbols unchanged, crypto stays as BTC/USD.
export function displaySymbol(symbol: string): string {
  return symbol.toUpperCase();
}
