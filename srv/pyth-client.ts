import cds from "@sap/cds";
import axios from "axios";
import type { AxiosInstance } from "axios";

export type SupportedAssetType =
  | "crypto"
  | "fx"
  | "equity"
  | "metal"
  | "rates"
  | "commodity"
  | "funding-rate"
  | string;

export interface PythSymbol {
  symbol: string;
  feedId?: number;
  assetType?: SupportedAssetType;
  exponent?: number;
  baseCurrency?: string;
  quoteCurrency?: string;
  raw?: unknown;
}

export interface PythPrice {
  symbol: string;
  feedId?: number;
  assetType?: SupportedAssetType;
  baseCurrency?: string;
  quoteCurrency?: string;
  price: number;
  rawPrice: number;
  exponent: number;
  confidence?: number;
  rawConfidence?: number;
  publisherCount?: number;
  timestamp?: Date;
  feedUpdateTimestamp?: Date;
  marketSession?: string;
  bestBidPrice?: number;
  bestAskPrice?: number;
  raw?: unknown;
}

export interface PythCandle {
  timestamp: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  raw?: unknown;
}

export interface OracleAuditLogEntry {
  callType:
    | "SYMBOL_DISCOVERY"
    | "LATEST_PRICE"
    | "HISTORICAL_PRICE"
    | "CANDLESTICK_DATA"
    | "CORRELATION_COMPUTE"
    | "QUICK_QUOTE"
    | string;
  pythSymbol?: string | null;
  pythFeedId?: number | null;
  requestedAt?: string;
  oracleTs?: string | null;
  price?: number | null;
  confidence?: number | null;
  publisherCount?: number | null;
  exponent?: number | null;
  rawResponse: string;
}

export interface PythMarketDataProvider {
  discoverSymbols(
    assetType?: string,
    query?: string,
    limit?: number,
  ): Promise<PythSymbol[]>;
  getLatestPrices(symbols: string[]): Promise<Map<string, PythPrice>>;
  getHistoricalPrice(
    symbol: string,
    timestamp: number | Date,
  ): Promise<PythPrice>;
  getCandlesticks(
    symbol: string,
    resolution: string,
    from: Date,
    to: Date,
  ): Promise<PythCandle[]>;
  setAuditContext(
    positionId?: string | null,
    service?: cds.Service | null,
  ): void;
}

interface McpRequest {
  jsonrpc: "2.0";
  id: number;
  method: "tools/call";
  params: {
    name: string;
    arguments: Record<string, unknown>;
  };
}

interface McpError {
  code: number;
  message: string;
  data?: unknown;
}

interface McpResponse<T = unknown> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: McpError;
}

export interface PythClientOptions {
  baseUrl?: string;
  accessToken?: string;
  timeoutMs?: number;
  maxLatestPriceBatchSize?: number;
  retryCount?: number;
  retryDelayMs?: number;
}

const DEFAULT_BASE_URL =
  process.env.PYTH_MCP_URL || "https://mcp.pyth.network/mcp";
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_LATEST_PRICE_BATCH_SIZE = 100;
const DEFAULT_RETRY_COUNT = 3;
const DEFAULT_RETRY_DELAY_MS = 500;

export class PythClientError extends Error {
  constructor(
    message: string,
    public readonly context?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "PythClientError";
  }
}

export class PythClient implements PythMarketDataProvider {
  private static instance?: PythClient;

  private readonly http: AxiosInstance;
  private readonly accessToken?: string;
  private readonly maxLatestPriceBatchSize: number;
  private readonly retryCount: number;
  private readonly retryDelayMs: number;
  private requestId = 0;
  private auditPositionId?: string | null;
  private auditService?: cds.Service | null;

  static getInstance(options: PythClientOptions = {}): PythClient {
    if (!PythClient.instance) {
      PythClient.instance = new PythClient(options);
    }
    return PythClient.instance;
  }

  constructor(options: PythClientOptions = {}) {
    this.accessToken = options.accessToken ?? process.env.PYTH_ACCESS_TOKEN;
    this.maxLatestPriceBatchSize =
      options.maxLatestPriceBatchSize ?? DEFAULT_MAX_LATEST_PRICE_BATCH_SIZE;
    this.retryCount = options.retryCount ?? DEFAULT_RETRY_COUNT;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;

    this.http = axios.create({
      baseURL: options.baseUrl ?? DEFAULT_BASE_URL,
      timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
    });
  }

  setAuditContext(
    positionId?: string | null,
    service?: cds.Service | null,
  ): void {
    this.auditPositionId = positionId ?? null;
    this.auditService = service ?? null;
  }

  async discoverSymbols(
    assetType?: string,
    query?: string,
    limit = 50,
  ): Promise<PythSymbol[]> {
    const args: Record<string, unknown> = {
      limit,
    };

    if (assetType) args.asset_type = assetType;
    if (query) args.query = query;

    const result = await this.callMcp<unknown>("get_symbols", args);
    const normalized = this.normalizeSymbols(result);

    await this.persistAuditLog({
      callType: "SYMBOL_DISCOVERY",
      pythSymbol: query ?? null,
      rawResponse: stringifyForAudit(result),
    });

    return normalized;
  }

  async getLatestPrices(symbols: string[]): Promise<Map<string, PythPrice>> {
    if (symbols.length === 0) {
      return new Map();
    }

    if (!this.accessToken) {
      throw new PythClientError(
        "PYTH_ACCESS_TOKEN is required for latest price requests",
      );
    }

    const uniqueSymbols = [...new Set(symbols)];
    const chunks = chunk(uniqueSymbols, this.maxLatestPriceBatchSize);
    const allPrices = new Map<string, PythPrice>();

    for (const currentChunk of chunks) {
      const result = await this.callMcp<unknown>("get_latest_price", {
        access_token: this.accessToken,
        symbols: currentChunk,
      });

      const normalized = this.normalizePricesWithFallback(
        result,
        currentChunk,
      );

      for (const price of normalized) {
        allPrices.set(price.symbol, price);

        await this.persistAuditLog({
          callType: "LATEST_PRICE",
          pythSymbol: price.symbol,
          pythFeedId: price.feedId ?? null,
          oracleTs: price.timestamp?.toISOString() ?? null,
          price: price.price,
          confidence: price.confidence ?? null,
          publisherCount: price.publisherCount ?? null,
          exponent: price.exponent,
          rawResponse: stringifyForAudit(price.raw ?? result),
        });
      }
    }

    return allPrices;
  }

  async getHistoricalPrice(
    symbol: string,
    timestamp: number | Date,
  ): Promise<PythPrice> {
    const result = await this.callMcp<unknown>("get_historical_price", {
      symbols: [symbol],
      timestamp: toUnixMicroseconds(timestamp),
    });

    const prices = this.normalizePrices(result);
    const match = prices.find((entry) => entry.symbol === symbol) ?? prices[0];

    if (!match) {
      throw new PythClientError(
        "Historical price response did not contain any price entries",
        {
          symbol,
          timestamp,
        },
      );
    }

    await this.persistAuditLog({
      callType: "HISTORICAL_PRICE",
      pythSymbol: match.symbol,
      pythFeedId: match.feedId ?? null,
      oracleTs: match.timestamp?.toISOString() ?? null,
      price: match.price,
      confidence: match.confidence ?? null,
      publisherCount: match.publisherCount ?? null,
      exponent: match.exponent,
      rawResponse: stringifyForAudit(match.raw ?? result),
    });

    return match;
  }

  async getCandlesticks(
    symbol: string,
    resolution: string,
    from: Date,
    to: Date,
  ): Promise<PythCandle[]> {
    const result = await this.callMcp<unknown>("get_candlestick_data", {
      symbol,
      resolution,
      from: toUnixSeconds(from),
      to: toUnixSeconds(to),
    });

    const candles = this.normalizeCandles(result);

    await this.persistAuditLog({
      callType: "CANDLESTICK_DATA",
      pythSymbol: symbol,
      rawResponse: stringifyForAudit(result),
    });

    return candles;
  }

  private async callMcp<T>(
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<T> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.retryCount; attempt += 1) {
      try {
        const payload: McpRequest = {
          jsonrpc: "2.0",
          id: ++this.requestId,
          method: "tools/call",
          params: {
            name: toolName,
            arguments: args,
          },
        };

        const { data } = await this.http.post<McpResponse<T>>("", payload);

        if (data.error) {
          throw new PythClientError(`Pyth MCP error: ${data.error.message}`, {
            toolName,
            args,
            code: data.error.code,
            data: data.error.data,
          });
        }

        if (typeof data.result === "undefined") {
          throw new PythClientError("Pyth MCP response contained no result", {
            toolName,
            args,
          });
        }

        return unwrapMcpResult<T>(data.result, toolName, args);
      } catch (error) {
        lastError = error;

        if (attempt >= this.retryCount) {
          break;
        }

        await delay(this.retryDelayMs * 2 ** (attempt - 1));
      }
    }

    if (lastError instanceof Error) {
      throw new PythClientError(lastError.message, {
        toolName,
        args,
        cause: lastError,
      });
    }

    throw new PythClientError("Unknown error while calling Pyth MCP", {
      toolName,
      args,
    });
  }

  private normalizeSymbols(input: unknown): PythSymbol[] {
    const items = extractArray(input);
    return items
      .map((item) => this.normalizeSymbol(item))
      .filter((item): item is PythSymbol => Boolean(item));
  }

  private normalizeSymbol(input: unknown): PythSymbol | null {
    if (!isRecord(input)) {
      return null;
    }

    const symbol =
      asString(input.symbol) ??
      asString(input.display_symbol) ??
      asString(input.name) ??
      asString(input.full_symbol);

    if (!symbol) {
      return null;
    }

    return {
      symbol,
      feedId:
        asNumber(input.feedId) ??
        asNumber(input.feed_id) ??
        asNumber(input.price_feed_id),
      assetType:
        asString(input.assetType) ??
        asString(input.asset_type) ??
        inferAssetTypeFromSymbol(symbol),
      exponent: asNumber(input.exponent),
      baseCurrency: deriveBaseCurrency(symbol),
      quoteCurrency: deriveQuoteCurrency(symbol),
      raw: input,
    };
  }

  private normalizePrices(input: unknown): PythPrice[] {
    const candidateArrays = [
      extractArray(input),
      extractArrayFromRecordPath(input, "prices"),
      extractArrayFromRecordPath(input, "priceFeeds"),
      extractArrayFromRecordPath(input, "data"),
      extractArrayFromRecordPath(input, "result"),
      extractArrayFromRecordPath(input, "parsed", "priceFeeds"),
    ];

    const firstNonEmpty =
      candidateArrays.find((items) => items.length > 0) ?? [];
    return firstNonEmpty
      .map((item) => this.normalizePrice(item))
      .filter((item): item is PythPrice => Boolean(item));
  }

  private normalizePricesWithFallback(
    input: unknown,
    requestedSymbols: string[],
  ): PythPrice[] {
    const candidateArrays = [
      extractArray(input),
      extractArrayFromRecordPath(input, "prices"),
      extractArrayFromRecordPath(input, "priceFeeds"),
      extractArrayFromRecordPath(input, "data"),
      extractArrayFromRecordPath(input, "result"),
      extractArrayFromRecordPath(input, "parsed", "priceFeeds"),
    ];

    const firstNonEmpty =
      candidateArrays.find((items) => items.length > 0) ?? [];

    return firstNonEmpty
      .map((item, index) => {
        const price = this.normalizePrice(item);
        if (price) {
          return price;
        }

        // Pyth get_latest_price omits the symbol field — assign from request
        if (isRecord(item) && index < requestedSymbols.length) {
          const rawPriceValue =
            asNumber(item.price) ??
            asNumber(item.display_price) ??
            asNumber(item.rawPrice);
          const exponent = asNumber(item.exponent) ?? 0;

          if (rawPriceValue === undefined) {
            return null;
          }

          // Use display_price directly if available (already scaled)
          const displayPrice = asNumber(item.display_price);
          const scaledPrice =
            displayPrice !== undefined
              ? displayPrice
              : scaleByExponent(rawPriceValue, exponent);

          const rawConfidence = asNumber(item.confidence);
          const rawBestBid =
            asNumber(item.bestBidPrice) ??
            asNumber(item.best_bid_price) ??
            asNumber(item.display_bid);
          const rawBestAsk =
            asNumber(item.bestAskPrice) ??
            asNumber(item.best_ask_price) ??
            asNumber(item.display_ask);

          return {
            symbol: requestedSymbols[index]!,
            feedId:
              asNumber(item.feedId) ??
              asNumber(item.feed_id) ??
              asNumber(item.priceFeedId) ??
              asNumber(item.price_feed_id),
            assetType: inferAssetTypeFromSymbol(requestedSymbols[index]!),
            baseCurrency: deriveBaseCurrency(requestedSymbols[index]!),
            quoteCurrency: deriveQuoteCurrency(requestedSymbols[index]!),
            rawPrice: rawPriceValue,
            exponent,
            price: scaledPrice,
            confidence:
              rawConfidence !== undefined
                ? scaleByExponent(rawConfidence, exponent)
                : undefined,
            rawConfidence,
            publisherCount:
              asNumber(item.publisherCount) ??
              asNumber(item.publisher_count),
            timestamp: normalizeTimestamp(
              item.timestamp ??
                item.timestampUs ??
                item.timestamp_us ??
                item.oracleTs,
            ),
            feedUpdateTimestamp: normalizeTimestamp(
              item.feedUpdateTimestamp ?? item.feed_update_timestamp,
            ),
            marketSession:
              asString(item.marketSession) ??
              asString(item.market_session),
            bestBidPrice:
              rawBestBid !== undefined
                ? (asNumber(item.display_bid) ?? scaleByExponent(rawBestBid, exponent))
                : undefined,
            bestAskPrice:
              rawBestAsk !== undefined
                ? (asNumber(item.display_ask) ?? scaleByExponent(rawBestAsk, exponent))
                : undefined,
            raw: item,
          } as PythPrice;
        }

        return null;
      })
      .filter((item): item is PythPrice => Boolean(item));
  }

  private normalizePrice(input: unknown): PythPrice | null {
    if (!isRecord(input)) {
      return null;
    }

    const symbol =
      asString(input.symbol) ??
      asString(input.display_symbol) ??
      asString(input.name) ??
      asString(input.full_symbol);

    const rawPriceValue = asNumber(input.price) ?? asNumber(input.rawPrice);
    const exponent = asNumber(input.exponent) ?? 0;

    if (!symbol || rawPriceValue === undefined) {
      return null;
    }

    const rawConfidence = asNumber(input.confidence);
    const rawBestBid =
      asNumber(input.bestBidPrice) ?? asNumber(input.best_bid_price);
    const rawBestAsk =
      asNumber(input.bestAskPrice) ?? asNumber(input.best_ask_price);

    return {
      symbol,
      feedId:
        asNumber(input.feedId) ??
        asNumber(input.feed_id) ??
        asNumber(input.priceFeedId),
      assetType:
        asString(input.assetType) ??
        asString(input.asset_type) ??
        inferAssetTypeFromSymbol(symbol),
      baseCurrency:
        asString(input.baseCurrency) ??
        asString(input.base_currency) ??
        deriveBaseCurrency(symbol),
      quoteCurrency:
        asString(input.quoteCurrency) ??
        asString(input.quote_currency) ??
        deriveQuoteCurrency(symbol),
      rawPrice: rawPriceValue,
      exponent,
      price: scaleByExponent(rawPriceValue, exponent),
      confidence:
        rawConfidence !== undefined
          ? scaleByExponent(rawConfidence, exponent)
          : undefined,
      rawConfidence,
      publisherCount:
        asNumber(input.publisherCount) ?? asNumber(input.publisher_count),
      timestamp: normalizeTimestamp(
        input.timestamp ??
          input.timestampUs ??
          input.timestamp_us ??
          input.oracleTs ??
          input.oracle_ts,
      ),
      feedUpdateTimestamp: normalizeTimestamp(
        input.feedUpdateTimestamp ?? input.feed_update_timestamp,
      ),
      marketSession:
        asString(input.marketSession) ?? asString(input.market_session),
      bestBidPrice:
        rawBestBid !== undefined
          ? scaleByExponent(rawBestBid, exponent)
          : undefined,
      bestAskPrice:
        rawBestAsk !== undefined
          ? scaleByExponent(rawBestAsk, exponent)
          : undefined,
      raw: input,
    };
  }

  private normalizeCandles(input: unknown): PythCandle[] {
    const directItems = extractArray(input);
    if (directItems.length > 0) {
      return directItems
        .map((item) => this.normalizeCandle(item))
        .filter((item): item is PythCandle => Boolean(item));
    }

    if (isRecord(input)) {
      const timestamps =
        extractNumericArray(input.t).map((value) => new Date(value * 1000)) ||
        extractNumericArray(input.timestamps).map(
          (value) => new Date(value * 1000),
        );
      const opens = extractNumericArray(input.o);
      const highs = extractNumericArray(input.h);
      const lows = extractNumericArray(input.l);
      const closes = extractNumericArray(input.c);
      const volumes = extractNumericArray(input.v);

      if (
        timestamps.length > 0 &&
        opens.length === timestamps.length &&
        highs.length === timestamps.length &&
        lows.length === timestamps.length &&
        closes.length === timestamps.length
      ) {
        return timestamps.map((timestamp, index) => ({
          timestamp,
          open: opens[index]!,
          high: highs[index]!,
          low: lows[index]!,
          close: closes[index]!,
          volume: volumes[index],
          raw: input,
        }));
      }
    }

    return [];
  }

  private async persistAuditLog(entry: OracleAuditLogEntry): Promise<void> {
    if (!this.auditService) {
      return;
    }

    try {
      await this.auditService.run(
        cds.ql.INSERT.into("treasury.oracle.OraclePriceLogs").entries({
          position_ID: this.auditPositionId ?? null,
          callType: entry.callType,
          pythSymbol: entry.pythSymbol ?? null,
          pythFeedId: entry.pythFeedId ?? null,
          requestedAt: entry.requestedAt ?? new Date().toISOString(),
          oracleTs: entry.oracleTs ?? null,
          price: entry.price ?? null,
          confidence: entry.confidence ?? null,
          publisherCount: entry.publisherCount ?? null,
          exponent: entry.exponent ?? null,
          rawResponse: entry.rawResponse,
        }),
      );
    } catch {
      // Audit logging must never block market data handling
    }
  }

  private normalizeCandle(input: unknown): PythCandle | null {
    if (!isRecord(input)) {
      return null;
    }

    const timestamp = normalizeTimestamp(
      input.timestamp ??
        input.time ??
        input.t ??
        input.startTime ??
        input.start_time,
    );
    const open = asNumber(input.open) ?? asNumber(input.o);
    const high = asNumber(input.high) ?? asNumber(input.h);
    const low = asNumber(input.low) ?? asNumber(input.l);
    const close = asNumber(input.close) ?? asNumber(input.c);
    const volume = asNumber(input.volume) ?? asNumber(input.v);

    if (
      !timestamp ||
      open === undefined ||
      high === undefined ||
      low === undefined ||
      close === undefined
    ) {
      return null;
    }

    return {
      timestamp,
      open,
      high,
      low,
      close,
      volume,
      raw: input,
    };
  }
}

export function scaleByExponent(value: number, exponent: number): number {
  return value * Math.pow(10, exponent);
}

export function normalizeTimestamp(value: unknown): Date | undefined {
  if (value instanceof Date) {
    return value;
  }

  if (typeof value === "number") {
    return fromNumericTimestamp(value);
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }

    const parsedNumber = Number(trimmed);
    if (!Number.isNaN(parsedNumber)) {
      return fromNumericTimestamp(parsedNumber);
    }

    const parsedDate = new Date(trimmed);
    if (!Number.isNaN(parsedDate.getTime())) {
      return parsedDate;
    }
  }

  return undefined;
}

export function toUnixSeconds(value: Date | number | string): number {
  const date = ensureDate(value);
  return Math.floor(date.getTime() / 1000);
}

export function toUnixMilliseconds(value: Date | number | string): number {
  const date = ensureDate(value);
  return date.getTime();
}

export function toUnixMicroseconds(value: Date | number | string): number {
  if (typeof value === "number") {
    if (value >= 1_000_000_000_000_000) {
      return Math.floor(value);
    }

    if (value >= 1_000_000_000_000) {
      return Math.floor(value * 1000);
    }

    return Math.floor(value * 1_000_000);
  }

  const date = ensureDate(value);
  return date.getTime() * 1000;
}

function ensureDate(value: Date | number | string): Date {
  if (value instanceof Date) {
    return value;
  }

  if (typeof value === "number") {
    return fromNumericTimestamp(value);
  }

  const numericValue = Number(value);
  if (!Number.isNaN(numericValue)) {
    return fromNumericTimestamp(numericValue);
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new PythClientError("Invalid date value", { value });
  }

  return date;
}

function fromNumericTimestamp(value: number): Date {
  if (value >= 1_000_000_000_000_000) {
    return new Date(Math.floor(value / 1000));
  }

  if (value >= 1_000_000_000_000) {
    return new Date(value);
  }

  return new Date(value * 1000);
}

function unwrapMcpResult<T>(
  result: unknown,
  toolName: string,
  args: Record<string, unknown>,
): T {
  if (!isRecord(result)) {
    return result as T;
  }

  // MCP tools/call responses have shape: { content: [{type:"text", text:"..."}], isError?: boolean }
  if (result.isError) {
    const textContent = extractMcpText(result);
    throw new PythClientError(
      textContent || `Pyth MCP tool '${toolName}' returned an error`,
      { toolName, args },
    );
  }

  const text = extractMcpText(result);
  if (text !== undefined) {
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as unknown as T;
    }
  }

  return result as T;
}

function extractMcpText(result: Record<string, unknown>): string | undefined {
  if (!Array.isArray(result.content)) {
    return undefined;
  }

  const textItem = result.content.find(
    (item: unknown) => isRecord(item) && item.type === "text",
  );
  if (isRecord(textItem) && typeof textItem.text === "string") {
    return textItem.text;
  }

  return undefined;
}

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];

  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }

  return result;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stringifyForAudit(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function extractArray(input: unknown): unknown[] {
  if (Array.isArray(input)) {
    return input;
  }

  if (isRecord(input)) {
    if (Array.isArray(input.content)) {
      return input.content;
    }

    if (Array.isArray(input.items)) {
      return input.items;
    }
  }

  return [];
}

function extractArrayFromRecordPath(
  input: unknown,
  ...path: string[]
): unknown[] {
  let current: unknown = input;

  for (const segment of path) {
    if (!isRecord(current)) {
      return [];
    }
    current = current[segment];
  }

  return Array.isArray(current) ? current : [];
}

function extractNumericArray(input: unknown): number[] {
  if (!Array.isArray(input)) {
    return [];
  }

  return input
    .map((item) => asNumber(item))
    .filter((item): item is number => typeof item === "number");
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function inferAssetTypeFromSymbol(
  symbol: string,
): SupportedAssetType | undefined {
  const [prefix] = symbol.split(".");
  return prefix?.toLowerCase();
}

function deriveBaseCurrency(symbol: string): string | undefined {
  const pair = symbol.split(".")[1];
  return pair?.split("/")[0];
}

function deriveQuoteCurrency(symbol: string): string | undefined {
  const pair = symbol.split(".")[1];
  return pair?.split("/")[1];
}

export default PythClient;
