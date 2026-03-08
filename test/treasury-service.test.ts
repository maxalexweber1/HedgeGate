import { TreasuryService } from "../srv/treasury-service";
import cds from "@sap/cds";

describe("TreasuryService unit-level behavior", () => {
  let service: TreasuryService;

  beforeEach(() => {
    service = new TreasuryService();
  });

  describe("init", () => {
    it("registers all expected handlers", async () => {
      const before = jest.fn();
      const after = jest.fn();
      const on = jest.fn();

      const superInit = jest
        .spyOn(Object.getPrototypeOf(TreasuryService.prototype), "init")
        .mockResolvedValue(undefined);

      Object.defineProperty(service, "entities", {
        value: {
          ExposurePositions: "ExposurePositions",
          Portfolios: "Portfolios",
          PositionAlerts: "PositionAlerts",
          HedgePositions: "HedgePositions",
          ScenarioDefinitions: "ScenarioDefinitions",
          RefreshSchedules: "RefreshSchedules",
        },
        configurable: true,
      });
      Object.assign(service as object, {
        before,
        after,
        on,
      });

      await service.init();

      expect(before).toHaveBeenCalledWith(
        "CREATE",
        "ExposurePositions",
        expect.any(Function),
      );
      expect(after).toHaveBeenCalledWith(
        "READ",
        "ExposurePositions",
        expect.any(Function),
      );
      expect(after).toHaveBeenCalledWith(
        "READ",
        "PositionAlerts",
        expect.any(Function),
      );

      expect(on).toHaveBeenCalledWith(
        "refreshPosition",
        "ExposurePositions",
        expect.any(Function),
      );
      expect(on).toHaveBeenCalledWith(
        "suggestHedge",
        "ExposurePositions",
        expect.any(Function),
      );
      expect(on).toHaveBeenCalledWith(
        "getCandlestickData",
        "ExposurePositions",
        expect.any(Function),
      );
      expect(on).toHaveBeenCalledWith(
        "refreshPortfolio",
        "Portfolios",
        expect.any(Function),
      );
      expect(on).toHaveBeenCalledWith(
        "computeCorrelations",
        "Portfolios",
        expect.any(Function),
      );
      expect(on).toHaveBeenCalledWith("quickQuote", expect.any(Function));
      expect(on).toHaveBeenCalledWith(
        "refreshFeedRegistry",
        expect.any(Function),
      );

      expect(superInit).toHaveBeenCalledTimes(1);
      superInit.mockRestore();
    });
  });

  describe("after READ criticality enrichment", () => {
    it("maps positive and negative unrealized P&L to criticality values", () => {
      const rows = [
        {
          ID: "1",
          unrealizedPL: 10,
          riskLevel: "LOW",
        },
        {
          ID: "2",
          unrealizedPL: -5,
          riskLevel: "CRITICAL",
        },
        {
          ID: "3",
          unrealizedPL: undefined,
          riskLevel: "MEDIUM",
        },
      ];

      (
        service as unknown as {
          afterReadExposurePositions: (results: unknown) => void;
        }
      ).afterReadExposurePositions(rows);

      expect(rows[0]).toMatchObject({
        unrealizedPLCriticality: 3,
        riskLevelCriticality: 3,
      });

      expect(rows[1]).toMatchObject({
        unrealizedPLCriticality: 1,
        riskLevelCriticality: 1,
      });

      expect(rows[2]).toMatchObject({
        unrealizedPLCriticality: 0,
        riskLevelCriticality: 2,
      });
    });

    it("handles a single object result", () => {
      const row = {
        ID: "single",
        unrealizedPL: 0,
        riskLevel: "HIGH",
      };

      (
        service as unknown as {
          afterReadExposurePositions: (results: unknown) => void;
        }
      ).afterReadExposurePositions(row);

      expect(row).toMatchObject({
        unrealizedPLCriticality: 3,
        riskLevelCriticality: 1,
      });
    });

    it("does nothing for null results", () => {
      expect(() =>
        (
          service as unknown as {
            afterReadExposurePositions: (results: unknown) => void;
          }
        ).afterReadExposurePositions(null),
      ).not.toThrow();
    });
  });

  describe("quickQuote", () => {
    it("returns a normalized quote from the Pyth client", async () => {
      const setAuditContext = jest.fn();
      const getLatestPrices = jest.fn().mockResolvedValue(
        new Map([
          [
            "Forex.EUR/USD",
            {
              symbol: "Forex.EUR/USD",
              feedId: 1001,
              price: 1.0942,
              confidence: 0.00018,
              publisherCount: 9,
              exponent: -5,
              marketSession: "regular",
              timestamp: new Date("2025-05-20T10:15:00Z"),
              feedUpdateTimestamp: new Date("2025-05-20T10:15:00Z"),
              bestBidPrice: 1.0941,
              bestAskPrice: 1.0943,
            },
          ],
        ]),
      );

      (service as unknown as { pythClient: unknown }).pythClient = {
        setAuditContext,
        getLatestPrices,
      };

      const req = {
        data: { symbol: "Forex.EUR/USD" },
        error: jest.fn(),
      };

      const result = await (
        service as unknown as {
          onQuickQuote: (request: {
            data: { symbol: string };
            error: jest.Mock;
          }) => Promise<unknown>;
        }
      ).onQuickQuote(req);

      expect(setAuditContext).toHaveBeenCalledWith(null, service);
      expect(getLatestPrices).toHaveBeenCalledWith(["Forex.EUR/USD"]);
      expect(result).toEqual({
        symbol: "Forex.EUR/USD",
        feedId: 1001,
        price: 1.0942,
        confidence: 0.00018,
        publisherCount: 9,
        exponent: -5,
        marketSession: "regular",
        quoteTimestamp: "2025-05-20T10:15:00.000Z",
        feedUpdateTimestamp: "2025-05-20T10:15:00.000Z",
        bestBidPrice: 1.0941,
        bestAskPrice: 1.0943,
      });
      expect(req.error).not.toHaveBeenCalled();
    });

    it("returns an empty quote and reports an error when the symbol is missing", async () => {
      const req = {
        data: {},
        error: jest.fn(),
      };

      const result = await (
        service as unknown as {
          onQuickQuote: (request: {
            data: Record<string, never>;
            error: jest.Mock;
          }) => Promise<unknown>;
        }
      ).onQuickQuote(req);

      expect(req.error).toHaveBeenCalledWith(
        400,
        "A symbol is required for quickQuote",
      );
      expect(result).toEqual({
        symbol: "",
        feedId: null,
        price: 0,
        confidence: null,
        publisherCount: null,
        exponent: 0,
        marketSession: null,
        quoteTimestamp: null,
        feedUpdateTimestamp: null,
        bestBidPrice: null,
        bestAskPrice: null,
      });
    });

    it("returns an empty quote and reports an error when no quote is available", async () => {
      (service as unknown as { pythClient: unknown }).pythClient = {
        setAuditContext: jest.fn(),
        getLatestPrices: jest.fn().mockResolvedValue(new Map()),
      };

      const req = {
        data: { symbol: "Forex.EUR/USD" },
        error: jest.fn(),
      };

      const result = await (
        service as unknown as {
          onQuickQuote: (request: {
            data: { symbol: string };
            error: jest.Mock;
          }) => Promise<unknown>;
        }
      ).onQuickQuote(req);

      expect(req.error).toHaveBeenCalledWith(
        404,
        "No quote available for Forex.EUR/USD",
      );
      expect(result).toEqual({
        symbol: "Forex.EUR/USD",
        feedId: null,
        price: 0,
        confidence: null,
        publisherCount: null,
        exponent: 0,
        marketSession: null,
        quoteTimestamp: null,
        feedUpdateTimestamp: null,
        bestBidPrice: null,
        bestAskPrice: null,
      });
    });
  });

  describe("refreshFeedRegistry", () => {
    it("upserts discovered symbols into the registry and returns the count", async () => {
      const discoverSymbols = jest.fn().mockResolvedValue([
        {
          symbol: "Forex.EUR/USD",
          feedId: 1001,
          assetType: "fx",
          baseCurrency: "EUR",
          quoteCurrency: "USD",
          exponent: -5,
        },
        {
          symbol: "Forex.GBP/USD",
          feedId: 1002,
          assetType: "fx",
          baseCurrency: "GBP",
          quoteCurrency: "USD",
          exponent: -5,
        },
      ]);

      const run = jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce({ ID: "existing-2" })
        .mockResolvedValueOnce(undefined);

      jest.spyOn(TreasuryService.prototype as object, "run" as never);

      (service as unknown as { pythClient: unknown }).pythClient = {
        setAuditContext: jest.fn(),
        discoverSymbols,
      };

      const transactionSpy = jest
        .spyOn(cds, "transaction")
        .mockReturnValue({ run } as never);

      Object.defineProperty(service, "entities", {
        value: {
          PythFeedRegistry: "PythFeedRegistry",
        },
        configurable: true,
      });

      const req = {
        data: { assetType: "fx" },
      };

      const result = await (
        service as unknown as {
          onRefreshFeedRegistry: (request: {
            data: { assetType: string };
          }) => Promise<{ count: number }>;
        }
      ).onRefreshFeedRegistry(req);

      expect(discoverSymbols).toHaveBeenCalledWith("fx");
      expect(run).toHaveBeenCalledTimes(4);
      expect(result).toEqual({ count: 2 });

      transactionSpy.mockRestore();
    });
  });

  describe("getEntityIdFromRequest", () => {
    it("extracts the ID from request params", () => {
      const req = {
        params: [{ ID: "abc-123" }],
      };

      const result = (
        service as unknown as {
          getEntityIdFromRequest: (request: {
            params: Array<{ ID: string }>;
          }) => string;
        }
      ).getEntityIdFromRequest(req);

      expect(result).toBe("abc-123");
    });

    it("throws when no ID is present", () => {
      const req = {
        params: [{}],
      };

      expect(() =>
        (
          service as unknown as {
            getEntityIdFromRequest: (request: {
              params: Array<Record<string, never>>;
            }) => string;
          }
        ).getEntityIdFromRequest(req),
      ).toThrow("Entity ID not found in request parameters");
    });
  });
});
