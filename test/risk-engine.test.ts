import {
  RiskEngine,
  type CorrelationRecordLike,
  type ExposurePositionLike,
  type SuggestHedgeOptions,
} from "../srv/risk-engine";
import type {
  PythCandle,
  PythMarketDataProvider,
  PythPrice,
  PythSymbol,
} from "../srv/lib/pyth-types";

class MockPythProvider implements PythMarketDataProvider {
  public latestPrices = new Map<string, PythPrice>();
  public candles = new Map<string, PythCandle[]>();

  setAuditContext(): void {}

  async discoverSymbols(): Promise<PythSymbol[]> {
    return [];
  }

  async getLatestPrices(symbols: string[]): Promise<Map<string, PythPrice>> {
    const result = new Map<string, PythPrice>();
    for (const symbol of symbols) {
      const price = this.latestPrices.get(symbol);
      if (price) result.set(symbol, price);
    }
    return result;
  }

  async getHistoricalPrice(symbol: string): Promise<PythPrice> {
    const price = this.latestPrices.get(symbol);
    if (!price) {
      throw new Error(`No historical price mock for ${symbol}`);
    }
    return price;
  }

  async getCandlesticks(symbol: string): Promise<PythCandle[]> {
    return this.candles.get(symbol) ?? [];
  }
}

function makeCandle(close: number, dayOffset: number): PythCandle {
  const date = new Date(Date.UTC(2025, 4, 1 + dayOffset));
  return {
    timestamp: date,
    open: close,
    high: close,
    low: close,
    close,
  };
}

function makeQuote(symbol: string, price: number): PythPrice {
  return {
    symbol,
    feedId: 1,
    price,
    rawPrice: price,
    exponent: 0,
    timestamp: new Date(Date.UTC(2025, 4, 20)),
  };
}

describe("RiskEngine", () => {
  let provider: MockPythProvider;
  let engine: RiskEngine;

  beforeEach(() => {
    provider = new MockPythProvider();
    engine = new RiskEngine(provider as PythMarketDataProvider);
  });

  describe("computeVaR", () => {
    it("computes VaR95, VaR99, volatility and notional from candle closes", async () => {
      const position: ExposurePositionLike = {
        ID: "pos-1",
        foreignAmount: 1_000_000,
        bookingRate: 1.1,
        pythSymbol: "Forex.EUR/USD",
      };

      const candles = [
        makeCandle(100, 0),
        makeCandle(102, 1),
        makeCandle(101, 2),
        makeCandle(103, 3),
        makeCandle(104, 4),
      ];

      const result = await engine.computeVaR(position, candles);

      expect(result.notional).toBeCloseTo(1_100_000, 6);
      expect(result.returns).toHaveLength(4);
      expect(result.volatility).toBeGreaterThan(0);
      expect(result.var95).toBeGreaterThan(0);
      expect(result.var99).toBeGreaterThan(result.var95);
    });

    it("throws when required position values are missing", async () => {
      const position: ExposurePositionLike = {
        ID: "pos-2",
        pythSymbol: "Forex.EUR/USD",
      };

      await expect(
        engine.computeVaR(position, [makeCandle(100, 0), makeCandle(101, 1)]),
      ).rejects.toThrow("foreignAmount");
    });
  });

  describe("markToMarket", () => {
    it("updates current rate and unrealized P&L for positions with matching quotes", async () => {
      provider.latestPrices.set(
        "Forex.EUR/USD",
        makeQuote("Forex.EUR/USD", 1.15),
      );
      provider.latestPrices.set(
        "Forex.GBP/USD",
        makeQuote("Forex.GBP/USD", 1.26),
      );

      const positions: ExposurePositionLike[] = [
        {
          ID: "1",
          foreignAmount: 1000,
          bookingRate: 1.1,
          pythSymbol: "Forex.EUR/USD",
        },
        {
          ID: "2",
          foreignAmount: 2000,
          bookingRate: 1.3,
          pythSymbol: "Forex.GBP/USD",
        },
      ];

      const result = await engine.markToMarket(positions);

      expect(result.positions[0]!.currentRate).toBeCloseTo(1.15, 6);
      expect(result.positions[0]!.unrealizedPL).toBeCloseTo(50, 6);
      expect(result.positions[0]!.unrealizedPLPct).toBeCloseTo(
        ((1.15 - 1.1) / 1.1) * 100,
        6,
      );

      expect(result.positions[1]!.currentRate).toBeCloseTo(1.26, 6);
      expect(result.positions[1]!.unrealizedPL).toBeCloseTo(-80, 6);
      expect(result.quotesBySymbol.get("Forex.EUR/USD")).toBeCloseTo(1.15, 6);
      expect(result.quotesBySymbol.get("Forex.GBP/USD")).toBeCloseTo(1.26, 6);
    });

    it("leaves positions unchanged when no symbol can be resolved", async () => {
      const positions: ExposurePositionLike[] = [{ ID: "1" }];

      const result = await engine.markToMarket(positions);

      expect(result.positions[0]).toEqual(positions[0]);
      expect(result.quotesBySymbol.size).toBe(0);
    });
  });

  describe("computeCorrelation", () => {
    it("computes strong positive correlation for similar return series", async () => {
      provider.candles.set("Forex.EUR/USD", [
        makeCandle(100, 0),
        makeCandle(102, 1),
        makeCandle(104, 2),
        makeCandle(106, 3),
        makeCandle(108, 4),
      ]);
      provider.candles.set("Forex.GBP/USD", [
        makeCandle(200, 0),
        makeCandle(204, 1),
        makeCandle(208, 2),
        makeCandle(212, 3),
        makeCandle(216, 4),
      ]);

      const result = await engine.computeCorrelation(
        "Forex.EUR/USD",
        "Forex.GBP/USD",
        30,
        "D",
      );

      expect(result.symbolA).toBe("Forex.EUR/USD");
      expect(result.symbolB).toBe("Forex.GBP/USD");
      expect(result.sampleCount).toBeGreaterThanOrEqual(2);
      expect(result.correlation).toBeGreaterThan(0.99);
    });

    it("returns zero correlation when there are too few samples", async () => {
      provider.candles.set("Forex.EUR/USD", [makeCandle(100, 0)]);
      provider.candles.set("Forex.GBP/USD", [makeCandle(200, 0)]);

      const result = await engine.computeCorrelation(
        "Forex.EUR/USD",
        "Forex.GBP/USD",
      );

      expect(result.sampleCount).toBe(0);
      expect(result.correlation).toBe(0);
    });
  });

  describe("computePortfolioVaR", () => {
    it("computes diversified portfolio VaR using correlations", async () => {
      const positions: ExposurePositionLike[] = [
        {
          ID: "1",
          foreignAmount: 1_000_000,
          bookingRate: 1,
          volatility30d: 0.01,
          pythSymbol: "Forex.EUR/USD",
        },
        {
          ID: "2",
          foreignAmount: 500_000,
          bookingRate: 1,
          volatility30d: 0.02,
          pythSymbol: "Forex.GBP/USD",
        },
      ];

      const correlations: CorrelationRecordLike[] = [
        {
          symbolA: "Forex.EUR/USD",
          symbolB: "Forex.GBP/USD",
          correlation: 0.25,
        },
      ];

      const result = await engine.computePortfolioVaR(positions, correlations);

      expect(result.totalExposure).toBeCloseTo(1_500_000, 6);
      expect(result.var95).toBeGreaterThan(0);
      expect(result.var99).toBeGreaterThan(result.var95);

      const standalone95 = 1_000_000 * 0.01 * 1.645 + 500_000 * 0.02 * 1.645;
      expect(result.var95).toBeLessThan(standalone95);
    });

    it("returns zeros for empty portfolios", async () => {
      const result = await engine.computePortfolioVaR([]);

      expect(result).toEqual({
        var95: 0,
        var99: 0,
        totalExposure: 0,
      });
    });
  });

  describe("classifyRisk", () => {
    it("classifies low risk correctly", () => {
      const result = engine.classifyRisk({
        foreignAmount: 1_000_000,
        bookingRate: 1,
        varAmount95: 5_000,
        unrealizedPLPct: 1,
        volatility30d: 0.005,
      });

      expect(result.level).toBe("LOW");
      expect(result.score).toBeLessThan(26);
    });

    it("classifies critical risk correctly", () => {
      const result = engine.classifyRisk({
        foreignAmount: 1_000_000,
        bookingRate: 1,
        varAmount95: 90_000,
        unrealizedPLPct: 12,
        volatility30d: 0.03,
      });

      expect(result.level).toBe("CRITICAL");
      expect(result.score).toBeGreaterThanOrEqual(76);
    });
  });

  describe("suggestHedge", () => {
    it("selects the most correlated candidate and returns hedge metrics", async () => {
      provider.candles.set("Forex.EUR/USD", [
        makeCandle(100, 0),
        makeCandle(101, 1),
        makeCandle(103, 2),
        makeCandle(104, 3),
        makeCandle(106, 4),
      ]);

      provider.candles.set("Forex.GBP/USD", [
        makeCandle(200, 0),
        makeCandle(202, 1),
        makeCandle(206, 2),
        makeCandle(208, 3),
        makeCandle(212, 4),
      ]);

      provider.candles.set("Forex.USD/JPY", [
        makeCandle(150, 0),
        makeCandle(149, 1),
        makeCandle(151, 2),
        makeCandle(148, 3),
        makeCandle(152, 4),
      ]);

      const position: ExposurePositionLike = {
        ID: "p1",
        foreignAmount: 500_000,
        bookingRate: 1.1,
        pythSymbol: "Forex.EUR/USD",
      };

      const options: SuggestHedgeOptions = {
        candidateSymbols: ["Forex.GBP/USD", "Forex.USD/JPY"],
        windowDays: 30,
        resolution: "D",
      };

      const suggestion = await engine.suggestHedge(position, options);

      expect(suggestion.hedgeSymbol).toBe("Forex.GBP/USD");
      expect(Math.abs(suggestion.correlation)).toBeGreaterThan(0.9);
      expect(suggestion.estimatedNotional).toBeGreaterThan(0);
      expect(suggestion.confidence).toBeGreaterThan(0.9);
      expect(suggestion.rationale).toContain("Forex.GBP/USD");
    });

    it("throws when no candidates are available", async () => {
      const position: ExposurePositionLike = {
        ID: "p2",
        foreignAmount: 100_000,
        bookingRate: 1,
        pythSymbol: "Forex.EUR/USD",
      };

      await expect(
        engine.suggestHedge(position, {
          candidateSymbols: [],
        }),
      ).rejects.toThrow("No hedge candidates available");
    });

    it("throws when source symbol cannot be resolved", async () => {
      await expect(
        engine.suggestHedge(
          {
            ID: "p3",
            foreignAmount: 100_000,
            bookingRate: 1,
          },
          {
            candidateSymbols: ["Forex.GBP/USD"],
          },
        ),
      ).rejects.toThrow("resolvable Pyth symbol");
    });
  });
});
