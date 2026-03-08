import PythClient, {
  PythClientError,
  normalizeTimestamp,
  scaleByExponent,
  toUnixMicroseconds,
  toUnixMilliseconds,
  toUnixSeconds,
} from "../srv/pyth-client";

describe("pyth-client helpers", () => {
  describe("scaleByExponent", () => {
    it("scales FX-like values with negative exponent", () => {
      expect(scaleByExponent(109420, -5)).toBeCloseTo(1.0942, 10);
    });

    it("scales crypto-like values with exponent -8", () => {
      expect(scaleByExponent(11223872331053, -8)).toBeCloseTo(
        112238.72331053,
        8,
      );
    });

    it("scales with positive exponent", () => {
      expect(scaleByExponent(123, 2)).toBe(12300);
    });
  });

  describe("normalizeTimestamp", () => {
    it("normalizes seconds timestamps", () => {
      const result = normalizeTimestamp(1_714_560_000);
      expect(result?.toISOString()).toBe("2024-05-01T10:40:00.000Z");
    });

    it("normalizes milliseconds timestamps", () => {
      const result = normalizeTimestamp(1_714_560_000_000);
      expect(result?.toISOString()).toBe("2024-05-01T10:40:00.000Z");
    });

    it("normalizes microseconds timestamps", () => {
      const result = normalizeTimestamp(1_714_560_000_000_000);
      expect(result?.toISOString()).toBe("2024-05-01T10:40:00.000Z");
    });

    it("normalizes ISO strings", () => {
      const result = normalizeTimestamp("2025-05-20T10:15:00Z");
      expect(result?.toISOString()).toBe("2025-05-20T10:15:00.000Z");
    });

    it("returns undefined for invalid strings", () => {
      expect(normalizeTimestamp("not-a-date")).toBeUndefined();
    });

    it("returns undefined for empty strings", () => {
      expect(normalizeTimestamp("   ")).toBeUndefined();
    });

    it("returns the same date semantics for Date input", () => {
      const input = new Date("2025-01-01T12:00:00Z");
      const result = normalizeTimestamp(input);
      expect(result?.toISOString()).toBe("2025-01-01T12:00:00.000Z");
    });
  });

  describe("unix time conversion helpers", () => {
    const date = new Date("2025-05-20T10:15:30.123Z");

    it("converts Date to unix seconds", () => {
      expect(toUnixSeconds(date)).toBe(1747736130);
    });

    it("converts Date to unix milliseconds", () => {
      expect(toUnixMilliseconds(date)).toBe(1747736130123);
    });

    it("converts Date to unix microseconds", () => {
      expect(toUnixMicroseconds(date)).toBe(1747736130123000);
    });

    it("normalizes numeric seconds to microseconds", () => {
      expect(toUnixMicroseconds(1747736130)).toBe(1747736130000000);
    });

    it("normalizes numeric milliseconds to microseconds", () => {
      expect(toUnixMicroseconds(1747736130123)).toBe(1747736130123000);
    });

    it("keeps numeric microseconds as microseconds", () => {
      expect(toUnixMicroseconds(1747736130123000)).toBe(1747736130123000);
    });

    it("accepts ISO strings for seconds conversion", () => {
      expect(toUnixSeconds("2025-05-20T10:15:30.123Z")).toBe(1747736130);
    });

    it("throws for invalid date strings", () => {
      expect(() => toUnixMilliseconds("invalid-date")).toThrow(PythClientError);
    });
  });
});

describe("PythClient request behavior", () => {
  function createClient(
    overrides: ConstructorParameters<typeof PythClient>[0] = {},
  ) {
    return new PythClient({
      baseUrl: "https://example.test/mcp",
      retryCount: 1,
      retryDelayMs: 0,
      timeoutMs: 1000,
      ...overrides,
    });
  }

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.PYTH_ACCESS_TOKEN;
  });

  it("throws when latest prices are requested without token", async () => {
    const client = createClient({ accessToken: undefined });

    await expect(client.getLatestPrices(["Forex.EUR/USD"])).rejects.toThrow(
      "PYTH_ACCESS_TOKEN is required for latest price requests",
    );
  });

  it("returns empty map for empty latest price request", async () => {
    const client = createClient();

    await expect(client.getLatestPrices([])).resolves.toEqual(new Map());
  });

  it("builds symbol discovery requests and normalizes results", async () => {
    const client = createClient();

    const callMcpSpy = jest.spyOn(
      client as unknown as {
        callMcp: (
          tool: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      },
      "callMcp",
    );

    callMcpSpy.mockResolvedValue([
      {
        symbol: "Forex.EUR/USD",
        feedId: 1001,
        asset_type: "fx",
        exponent: -5,
      },
      {
        symbol: "Crypto.BTC/USD",
        price_feed_id: 2001,
        assetType: "crypto",
        exponent: -8,
      },
    ]);

    const result = await client.discoverSymbols("fx", "eur", 25);

    expect(callMcpSpy).toHaveBeenCalledWith("get_symbols", {
      asset_type: "fx",
      query: "eur",
      limit: 25,
    });

    expect(result).toEqual([
      {
        symbol: "Forex.EUR/USD",
        feedId: 1001,
        assetType: "fx",
        exponent: -5,
        baseCurrency: "EUR",
        quoteCurrency: "USD",
        raw: {
          symbol: "Forex.EUR/USD",
          feedId: 1001,
          asset_type: "fx",
          exponent: -5,
        },
      },
      {
        symbol: "Crypto.BTC/USD",
        feedId: 2001,
        assetType: "crypto",
        exponent: -8,
        baseCurrency: "BTC",
        quoteCurrency: "USD",
        raw: {
          symbol: "Crypto.BTC/USD",
          price_feed_id: 2001,
          assetType: "crypto",
          exponent: -8,
        },
      },
    ]);
  });

  it("normalizes historical price responses", async () => {
    const client = createClient();

    const callMcpSpy = jest.spyOn(
      client as unknown as {
        callMcp: (
          tool: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      },
      "callMcp",
    );

    callMcpSpy.mockResolvedValue({
      priceFeeds: [
        {
          symbol: "Forex.EUR/USD",
          feedId: 1001,
          price: "109420",
          exponent: -5,
          confidence: "18",
          publisherCount: 9,
          timestampUs: "1747736100000000",
          feedUpdateTimestamp: "1747736100000000",
          marketSession: "regular",
          bestBidPrice: "109410",
          bestAskPrice: "109430",
        },
      ],
    });

    const result = await client.getHistoricalPrice(
      "Forex.EUR/USD",
      new Date("2025-05-20T10:15:00Z"),
    );

    expect(result.symbol).toBe("Forex.EUR/USD");
    expect(result.feedId).toBe(1001);
    expect(result.price).toBeCloseTo(1.0942, 10);
    expect(result.confidence).toBeCloseTo(0.00018, 10);
    expect(result.bestBidPrice).toBeCloseTo(1.0941, 10);
    expect(result.bestAskPrice).toBeCloseTo(1.0943, 10);
    expect(result.assetType).toBe("forex");
    expect(result.baseCurrency).toBe("EUR");
    expect(result.quoteCurrency).toBe("USD");
  });

  it("normalizes candlestick array responses", async () => {
    const client = createClient();

    const callMcpSpy = jest.spyOn(
      client as unknown as {
        callMcp: (
          tool: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      },
      "callMcp",
    );

    callMcpSpy.mockResolvedValue([
      {
        timestamp: 1747699200,
        open: 1.08,
        high: 1.1,
        low: 1.07,
        close: 1.09,
        volume: 1000,
      },
      {
        time: 1747785600,
        open: 1.09,
        high: 1.11,
        low: 1.08,
        close: 1.1,
        volume: 1100,
      },
    ]);

    const result = await client.getCandlesticks(
      "Forex.EUR/USD",
      "D",
      new Date("2025-05-20T00:00:00Z"),
      new Date("2025-05-21T00:00:00Z"),
    );

    expect(result).toHaveLength(2);
    expect(result[0]!.timestamp.toISOString()).toBe("2025-05-20T00:00:00.000Z");
    expect(result[0]!.close).toBeCloseTo(1.09, 10);
    expect(result[1]!.timestamp.toISOString()).toBe("2025-05-21T00:00:00.000Z");
    expect(result[1]!.volume).toBe(1100);
  });

  it("normalizes TradingView style candlestick responses", async () => {
    const client = createClient();

    const callMcpSpy = jest.spyOn(
      client as unknown as {
        callMcp: (
          tool: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      },
      "callMcp",
    );

    callMcpSpy.mockResolvedValue({
      t: [1747699200, 1747785600],
      o: [1.08, 1.09],
      h: [1.1, 1.11],
      l: [1.07, 1.08],
      c: [1.09, 1.1],
      v: [1000, 1100],
    });

    const result = await client.getCandlesticks(
      "Forex.EUR/USD",
      "D",
      new Date("2025-05-20T00:00:00Z"),
      new Date("2025-05-21T00:00:00Z"),
    );

    expect(result).toHaveLength(2);
    expect(result[0]!.open).toBeCloseTo(1.08, 10);
    expect(result[1]!.close).toBeCloseTo(1.1, 10);
  });

  it("batches latest price requests larger than 100 symbols", async () => {
    const symbols = Array.from(
      { length: 205 },
      (_, index) => `Forex.SYM${index}/USD`,
    );
    const client = createClient({
      accessToken: "token",
      maxLatestPriceBatchSize: 100,
    });

    const callMcpSpy = jest.spyOn(
      client as unknown as {
        callMcp: (
          tool: string,
          args: { symbols: string[] },
        ) => Promise<unknown>;
      },
      "callMcp",
    );

    callMcpSpy.mockImplementation(
      async (_toolName: string, args: { symbols: string[] }) => ({
        priceFeeds: args.symbols.map((symbol) => ({
          symbol,
          feedId: 1,
          price: "100",
          exponent: -2,
        })),
      }),
    );

    const result = await client.getLatestPrices(symbols);

    expect(callMcpSpy).toHaveBeenCalledTimes(3);
    expect(result.size).toBe(205);

    const firstCallArgs = callMcpSpy.mock.calls[0]![1] as { symbols: string[] };
    const secondCallArgs = callMcpSpy.mock.calls[1]![1] as {
      symbols: string[];
    };
    const thirdCallArgs = callMcpSpy.mock.calls[2]![1] as { symbols: string[] };

    expect(firstCallArgs.symbols).toHaveLength(100);
    expect(secondCallArgs.symbols).toHaveLength(100);
    expect(thirdCallArgs.symbols).toHaveLength(5);
  });

  it("throws when historical response contains no price entries", async () => {
    const client = createClient();

    const callMcpSpy = jest.spyOn(
      client as unknown as {
        callMcp: (
          tool: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      },
      "callMcp",
    );

    callMcpSpy.mockResolvedValue({ priceFeeds: [] });

    await expect(
      client.getHistoricalPrice("Forex.EUR/USD", 1747736130),
    ).rejects.toThrow(
      "Historical price response did not contain any price entries",
    );
  });

  it("surfaces MCP error payloads as PythClientError", async () => {
    const client = createClient();

    const callMcpSpy = jest.spyOn(
      client as unknown as {
        callMcp: (
          tool: string,
          args: Record<string, unknown>,
        ) => Promise<unknown>;
      },
      "callMcp",
    );

    callMcpSpy.mockRejectedValue(new PythClientError("Pyth MCP error: boom"));

    await expect(client.discoverSymbols("fx")).rejects.toThrow(PythClientError);
  });
});
