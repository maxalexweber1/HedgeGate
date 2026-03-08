export type PythAssetType =
  | 'crypto'
  | 'fx'
  | 'equity'
  | 'metal'
  | 'rates'
  | 'commodity'
  | 'funding-rate'
  | 'nav'
  | string

export type PythMarketSession =
  | 'regular'
  | 'preMarket'
  | 'postMarket'
  | 'overNight'
  | 'closed'
  | string

export type PythResolution =
  | '1'
  | '5'
  | '15'
  | '30'
  | '60'
  | '120'
  | '240'
  | '360'
  | '720'
  | 'D'
  | 'W'
  | 'M'

export interface PythSymbol {
  symbol: string
  feedId: number
  assetType: PythAssetType
  exponent?: number
  baseCurrency?: string
  quoteCurrency?: string
  isActive?: boolean
  lastDiscoveredAt?: Date
}

export interface PythPrice {
  symbol: string
  feedId: number
  price: number
  rawPrice: number
  exponent: number
  timestamp: Date
  confidence?: number
  publisherCount?: number
  marketSession?: PythMarketSession
  feedUpdateTimestamp?: Date
  bestBidPrice?: number
  bestAskPrice?: number
  emaPrice?: number
  emaConfidence?: number
}

export interface PythHistoricalPriceRequest {
  symbol: string
  timestamp: number
}

export interface PythLatestPriceRequest {
  symbols: string[]
}

export interface PythCandlestickRequest {
  symbol: string
  resolution: PythResolution
  from: Date
  to: Date
}

export interface PythCandle {
  timestamp: Date
  open: number
  high: number
  low: number
  close: number
  volume?: number
}

export interface PythOracleCallLogInput {
  callType:
    | 'get_symbols'
    | 'get_latest_price'
    | 'get_historical_price'
    | 'get_candlestick_data'
    | string
  symbol?: string
  symbols?: string[]
  feedId?: number
  requestedAt: Date
  oracleTimestamp?: Date
  rawResponse: string
  price?: number
  confidence?: number
  publisherCount?: number
  exponent?: number
  status: 'success' | 'error'
  errorMessage?: string
}

export interface McpRequest {
  jsonrpc: '2.0'
  id: number
  method: 'tools/call'
  params: {
    name: string
    arguments: Record<string, unknown>
  }
}

export interface McpResponse<T = unknown> {
  jsonrpc: '2.0'
  id: number
  result?: T
  error?: {
    code: number
    message: string
  }
}

export interface PythMarketDataProvider {
  discoverSymbols(assetType?: PythAssetType, query?: string): Promise<PythSymbol[]>
  getLatestPrices(symbols: string[]): Promise<Map<string, PythPrice>>
  getHistoricalPrice(symbol: string, timestamp: number): Promise<PythPrice>
  getCandlesticks(
    symbol: string,
    resolution: PythResolution,
    from: Date,
    to: Date
  ): Promise<PythCandle[]>
}

export interface PythMcpToolResult<T = unknown> {
  content?: Array<{
    type: string
    text?: string
    data?: T
  }>
  structuredContent?: T
  isError?: boolean
}

export interface PythRawLatestPriceFeed {
  price_feed_id?: number
  feedId?: number
  symbol?: string
  price?: string | number
  exponent?: number
  confidence?: string | number
  publisherCount?: number
  timestampUs?: string | number
  feedUpdateTimestamp?: string | number
  marketSession?: PythMarketSession
  bestBidPrice?: string | number
  bestAskPrice?: string | number
  emaPrice?: string | number
  emaConfidence?: string | number
}

export interface PythRawHistoricalPriceFeed extends PythRawLatestPriceFeed {}

export interface PythRawCandle {
  time?: number
  timestamp?: number
  open: string | number
  high: string | number
  low: string | number
  close: string | number
  volume?: string | number
}

export interface PythRawSymbol {
  symbol: string
  feedId?: number
  price_feed_id?: number
  assetType?: PythAssetType
  asset_type?: PythAssetType
  exponent?: number
  baseCurrency?: string
  quoteCurrency?: string
}
