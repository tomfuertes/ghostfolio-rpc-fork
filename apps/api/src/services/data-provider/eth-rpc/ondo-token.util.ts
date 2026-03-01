import { AssetClass, AssetSubClass } from '@prisma/client';

export const ONDO_TOKEN_URL =
  'https://tokenlist.ondo.finance/ondo-token-list.json';

export interface OndoToken {
  symbol: string;
  name: string;
  address: string;
  chainId: number;
  decimals: number;
  logoURI?: string;
}

// Base tickers for Ondo's RWA bond products
const BOND_TICKERS = new Set(['OUSG', 'USDY', 'OMMF', 'OSTB', 'OHYG', 'OGLD']);

// Base tickers that map to underlying ETF products
const ETF_UNDERLYING_TICKERS = new Set([
  'SPY',
  'QQQ',
  'IWM',
  'EFA',
  'AGG',
  'TLT',
  'HYG',
  'GLD',
  'SLV',
  'USO'
]);

export function classifyOndoToken(symbol: string): {
  assetClass: AssetClass;
  assetSubClass: AssetSubClass;
} {
  // Strip Ondo's "on" suffix convention to get the base ticker
  const baseTicker = symbol.replace(/on$/i, '').toUpperCase();

  if (BOND_TICKERS.has(baseTicker)) {
    return {
      assetClass: AssetClass.FIXED_INCOME,
      assetSubClass: AssetSubClass.BOND
    };
  }

  if (ETF_UNDERLYING_TICKERS.has(baseTicker)) {
    return { assetClass: AssetClass.EQUITY, assetSubClass: AssetSubClass.ETF };
  }

  return { assetClass: AssetClass.EQUITY, assetSubClass: AssetSubClass.STOCK };
}

export async function fetchOndoTokenList(): Promise<OndoToken[]> {
  const response = await fetch(ONDO_TOKEN_URL);

  if (!response.ok) {
    throw new Error(
      `Failed to fetch Ondo token list: ${response.status} ${response.statusText}`
    );
  }

  const data = await response.json();
  const tokens: OndoToken[] = data.tokens ?? data;

  // Filter to Ethereum mainnet only (chainId === 1)
  return tokens.filter((token) => token.chainId === 1);
}
