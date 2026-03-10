import cds from "@sap/cds";
import AlertManager from "./alert-manager";
import PythClient from "./pyth-client";
import {
  RiskEngine,
  type ExposurePositionLike as RiskEngineExposurePositionLike,
} from "./risk-engine";

const { SELECT } = cds.ql;

type GenericRequest = {
  params?: Array<Record<string, unknown>>;
  data: Record<string, unknown>;
  warn: (code: number, message: string) => void;
  error: (code: number, message: string) => void;
  notify: (message: string | { message: string; [k: string]: unknown }) => void;
  info: (code: number, message: string) => void;
};

type ExposurePositionRecord = {
  ID: string;
  positionRef?: string;
  description?: string;
  positionType?: string;
  baseCurrency?: string;
  foreignCcy?: string;
  foreignAmount?: number;
  bookingDate?: string;
  bookingRate?: number;
  bookingRateSource?: string;
  currentRate?: number;
  currentRateTs?: string | Date;
  confidenceInterval?: number;
  feedId?: number;
  pythSymbol?: string;
  unrealizedPL?: number;
  unrealizedPLPct?: number;
  varAmount95?: number;
  varAmount99?: number;
  volatility30d?: number;
  riskLevel?: string;
  riskScore?: number;
  marketSession?: string;
  publisherCount?: number;
  feedUpdateTimestamp?: string | Date;
  bestBidPrice?: number;
  bestAskPrice?: number;
  portfolio_ID?: string;
  unrealizedPLCriticality?: number;
  riskLevelCriticality?: number;
};

type PortfolioRecord = {
  ID: string;
  name?: string;
  description?: string;
  baseCurrency?: string;
  totalExposure?: number;
  portfolioVaR95?: number;
  portfolioVaR99?: number;
  lastRefreshed?: string | Date;
  refreshStatus?: string;
};

type QuickQuoteResponse = {
  symbol: string;
  feedId: number | null;
  price: number;
  confidence: number | null;
  publisherCount: number | null;
  exponent: number;
  marketSession: string | null;
  quoteTimestamp: string | null;
  feedUpdateTimestamp: string | null;
  bestBidPrice: number | null;
  bestAskPrice: number | null;
};

type HedgeSuggestionResponse = {
  hedgeSymbol: string;
  hedgeRatio: number;
  correlation: number;
  rationale: string;
  estimatedNotional: number;
  confidence: number;
};

type PortfolioSummaryResponse = {
  portfolioId: string;
  totalExposure: number;
  portfolioVaR95: number;
  portfolioVaR99: number;
  refreshStatus: string;
  lastRefreshed: string;
  refreshedCount: number;
};

type CorrelationMatrixResponse = {
  portfolioId: string;
  windowDays: number;
  entries: Array<{
    symbolA: string;
    symbolB: string;
    correlation: number;
    sampleCount: number;
    computedAt: string;
  }>;
};

export class TreasuryService extends cds.ApplicationService {
  private readonly pythClient = PythClient.getInstance();
  private readonly riskEngine = new RiskEngine(
    this.pythClient as unknown as ConstructorParameters<typeof RiskEngine>[0],
  );
  private readonly alertManager = new AlertManager();
  private readonly activeTimers = new Map<string, ReturnType<typeof setInterval>>();

  override async init(): Promise<void> {
    const service = this as cds.ApplicationService & {
      entities: Record<string, unknown>;
      before: (...args: unknown[]) => void;
      after: (...args: unknown[]) => void;
      on: (...args: unknown[]) => void;
    };

    const { ExposurePositions, Portfolios } = service.entities;

    service.before(
      "CREATE",
      ExposurePositions,
      this.beforeCreateExposurePosition.bind(this),
    );
    service.after(
      "READ",
      ExposurePositions,
      this.afterReadExposurePositions.bind(this),
    );

    service.on(
      "refreshPosition",
      ExposurePositions,
      this.onRefreshPosition.bind(this),
    );
    service.on(
      "suggestHedge",
      ExposurePositions,
      this.onSuggestHedge.bind(this),
    );
    service.on(
      "getCandlestickData",
      ExposurePositions,
      this.onGetCandlestickData.bind(this),
    );

    service.on(
      "refreshPortfolio",
      Portfolios,
      this.onRefreshPortfolio.bind(this),
    );
    service.on(
      "computeCorrelations",
      Portfolios,
      this.onComputeCorrelations.bind(this),
    );

    const { PositionAlerts } = service.entities;
    service.after(
      "READ",
      PositionAlerts,
      this.afterReadPositionAlerts.bind(this),
    );

    service.on("quickQuote", this.onQuickQuote.bind(this));
    service.on("refreshFeedRegistry", this.onRefreshFeedRegistry.bind(this));

    // ── Feature 3: Scenario Simulation ──
    service.on(
      "simulateScenario",
      Portfolios,
      this.onSimulateScenario.bind(this),
    );
    const { ScenarioDefinitions } = service.entities;
    service.on(
      "runSimulation",
      ScenarioDefinitions,
      this.onRunSimulation.bind(this),
    );

    // ── Feature 4: Hedge Tracking ──
    const { HedgePositions } = service.entities;
    service.on(
      "executeHedge",
      ExposurePositions,
      this.onExecuteHedge.bind(this),
    );
    service.on(
      "measureEffectiveness",
      HedgePositions,
      this.onMeasureEffectiveness.bind(this),
    );
    service.after(
      "READ",
      HedgePositions,
      this.afterReadHedgePositions.bind(this),
    );

    // ── Feature 5: Refresh Scheduler ──
    const { RefreshSchedules } = service.entities;
    service.on("startSchedule", RefreshSchedules, this.onStartSchedule.bind(this));
    service.on("stopSchedule", RefreshSchedules, this.onStopSchedule.bind(this));
    service.after("READ", RefreshSchedules, this.afterReadRefreshSchedules.bind(this));

    await super.init();
  }

  private async beforeCreateExposurePosition(
    req: GenericRequest,
  ): Promise<void> {
    const data = req.data;

    // Default bookingDate to today if not provided
    if (!data.bookingDate) {
      data.bookingDate = new Date().toISOString().slice(0, 10);
    }

    const baseCurrency = asCurrencyCode(data.baseCurrency);
    const foreignCcy = asCurrencyCode(data.foreignCcy);

    if (!baseCurrency || !foreignCcy) {
      return;
    }

    const pythSymbol = buildPythSymbol(baseCurrency, foreignCcy);
    data.pythSymbol = pythSymbol;

    try {
      const historicalPrice = await this.pythClient.getHistoricalPrice(
        pythSymbol!,
        new Date(String(data.bookingDate)),
      );

      data.bookingRate = historicalPrice.price;
      data.bookingRateSource = `Pyth historical ${historicalPrice.symbol}`;
      data.feedId = historicalPrice.feedId ?? null;
    } catch (error) {
      req.warn(
        500,
        `Unable to prefill booking rate from Pyth for ${pythSymbol}`,
      );
    }
  }

  private afterReadExposurePositions(
    results: ExposurePositionRecord[] | ExposurePositionRecord | null,
  ): void {
    if (!results) {
      return;
    }

    const rows = Array.isArray(results) ? results : [results];

    for (const row of rows) {
      row.unrealizedPLCriticality = mapUnrealizedPLCriticality(
        row.unrealizedPL,
      );
      row.riskLevelCriticality = mapRiskLevelCriticality(row.riskLevel);
    }
  }

  private afterReadPositionAlerts(
    results: Array<{ status?: string; statusCriticality?: number }> | { status?: string; statusCriticality?: number } | null,
  ): void {
    if (!results) return;
    const rows = Array.isArray(results) ? results : [results];
    for (const row of rows) {
      row.statusCriticality = mapAlertStatusCriticality(row.status);
    }
  }

  private async onRefreshPosition(
    req: GenericRequest,
  ): Promise<ExposurePositionRecord> {
    const positionId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & {
      entities: Record<string, unknown>;
    };
    const { ExposurePositions } = service.entities;

    const position = (await tx.run(
      SELECT.one
        .from(ExposurePositions as unknown as string)
        .where({ ID: positionId }),
    )) as ExposurePositionRecord | null;

    if (!position) {
      req.error(404, `Exposure position ${positionId} was not found`);
      return {} as ExposurePositionRecord;
    }

    const pythSymbol =
      position.pythSymbol ??
      buildPythSymbol(
        asCurrencyCode(position.baseCurrency),
        asCurrencyCode(position.foreignCcy),
      );

    if (!pythSymbol) {
      req.error(400, "Unable to determine Pyth symbol for position refresh");
      return {} as ExposurePositionRecord;
    }

    try {
      const audit = { positionId: position.ID, service: this };
      const latestPrices = await this.pythClient.getLatestPrices([pythSymbol], audit);
      const latestPrice = latestPrices.get(pythSymbol);

      if (!latestPrice) {
        req.error(502, `No latest price returned for ${pythSymbol}`);
        return {} as ExposurePositionRecord;
      }

      const foreignAmount = Number(position.foreignAmount ?? 0);
      const bookingRate = Number(position.bookingRate ?? 0);
      const currentRate = latestPrice.price;
      const unrealizedPL = foreignAmount * (currentRate - bookingRate);
      const unrealizedPLPct =
        bookingRate !== 0
          ? ((currentRate - bookingRate) / bookingRate) * 100
          : 0;

      const refreshed: ExposurePositionRecord = {
        ...position,
        pythSymbol,
        feedId: latestPrice.feedId ?? position.feedId,
        currentRate,
        currentRateTs:
          latestPrice.timestamp?.toISOString() ?? new Date().toISOString(),
        confidenceInterval: latestPrice.confidence,
        marketSession: latestPrice.marketSession,
        publisherCount: latestPrice.publisherCount,
        feedUpdateTimestamp: latestPrice.feedUpdateTimestamp?.toISOString(),
        bestBidPrice: latestPrice.bestBidPrice,
        bestAskPrice: latestPrice.bestAskPrice,
        unrealizedPL,
        unrealizedPLPct,
        varAmount95: position.varAmount95 ?? 0,
        varAmount99: position.varAmount99 ?? 0,
        volatility30d: position.volatility30d ?? 0,
        riskLevel: position.riskLevel ?? "LOW",
        riskScore: position.riskScore ?? 0,
      };

      refreshed.unrealizedPLCriticality = mapUnrealizedPLCriticality(
        refreshed.unrealizedPL,
      );
      refreshed.riskLevelCriticality = mapRiskLevelCriticality(
        refreshed.riskLevel,
      );

      await tx.run(
        cds.ql.UPDATE.entity(ExposurePositions as unknown as string)
          .set({
            pythSymbol: refreshed.pythSymbol,
            feedId: refreshed.feedId,
            currentRate: refreshed.currentRate,
            currentRateTs: refreshed.currentRateTs,
            confidenceInterval: refreshed.confidenceInterval,
            marketSession: refreshed.marketSession,
            publisherCount: refreshed.publisherCount,
            feedUpdateTimestamp: refreshed.feedUpdateTimestamp,
            bestBidPrice: refreshed.bestBidPrice,
            bestAskPrice: refreshed.bestAskPrice,
            unrealizedPL: refreshed.unrealizedPL,
            unrealizedPLPct: refreshed.unrealizedPLPct,
            varAmount95: refreshed.varAmount95,
            varAmount99: refreshed.varAmount99,
            volatility30d: refreshed.volatility30d,
            riskLevel: refreshed.riskLevel,
            riskScore: refreshed.riskScore,
          })
          .where({ ID: positionId }),
      );

      const createdAlerts = await this.alertManager.createAlerts(
        {
          ID: refreshed.ID,
          portfolio_ID: refreshed.portfolio_ID,
          pythSymbol: refreshed.pythSymbol,
          currentRate: refreshed.currentRate,
          currentRateTs: refreshed.currentRateTs,
          unrealizedPLPct: refreshed.unrealizedPLPct,
          varAmount95: refreshed.varAmount95,
          volatility30d: refreshed.volatility30d,
          riskLevel: refreshed.riskLevel,
        },
        tx,
      );

      for (const alert of createdAlerts) {
        await this.emit("PositionAlertFired", {
          positionId: refreshed.ID,
          portfolioId: refreshed.portfolio_ID ?? null,
          alertId: null,
          ruleId: alert.rule_ID,
          metric: alert.metric ?? "UNKNOWN",
          metricValue: alert.metricValue ?? null,
          thresholdValue: alert.thresholdValue ?? null,
          riskLevel: refreshed.riskLevel ?? "LOW",
          pythSymbol: refreshed.pythSymbol ?? null,
          pythPrice: refreshed.currentRate ?? null,
          firedAt: alert.firedAt,
          hedgeSuggestion: alert.hedgeSuggestion ?? null,
        });

        if (
          alert.metric === "VOLATILITY_SURGE" &&
          refreshed.volatility30d !== undefined &&
          refreshed.volatility30d !== null &&
          typeof alert.thresholdValue === "number"
        ) {
          await this.emit("VolatilitySurgeDetected", {
            positionId: refreshed.ID,
            portfolioId: refreshed.portfolio_ID ?? null,
            pythSymbol: refreshed.pythSymbol ?? null,
            volatility30d: refreshed.volatility30d,
            thresholdValue: alert.thresholdValue,
            riskLevel: refreshed.riskLevel ?? "LOW",
            detectedAt: alert.firedAt,
          });
        }
      }

      return refreshed;
    } catch (error) {
      req.error(
        502,
        `Failed to refresh position ${position.positionRef ?? positionId}`,
      );
      return {} as ExposurePositionRecord;
    }
  }

  private async onSuggestHedge(
    req: GenericRequest,
  ): Promise<HedgeSuggestionResponse> {
    const positionId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & {
      entities: Record<string, unknown>;
    };
    const { ExposurePositions, PythFeedRegistry } = service.entities;

    const position = (await tx.run(
      SELECT.one
        .from(ExposurePositions as unknown as string)
        .where({ ID: positionId }),
    )) as ExposurePositionRecord | null;

    if (!position) {
      req.error(404, `Exposure position ${positionId} was not found`);
      return {
        hedgeSymbol: "",
        hedgeRatio: 0,
        correlation: 0,
        rationale: "Position not found.",
        estimatedNotional: 0,
        confidence: 0,
      };
    }

    const sourceSymbol =
      position.pythSymbol ??
      buildPythSymbol(
        asCurrencyCode(position.baseCurrency),
        asCurrencyCode(position.foreignCcy),
      );

    if (!sourceSymbol) {
      req.error(400, "Unable to determine Pyth symbol for hedge suggestion");
      return {
        hedgeSymbol: "",
        hedgeRatio: 0,
        correlation: 0,
        rationale: "Unable to determine source symbol.",
        estimatedNotional: 0,
        confidence: 0,
      };
    }

    const registryRows = (await tx.run(
      SELECT.from(PythFeedRegistry as unknown as string).where({
        isActive: true,
      }),
    )) as Array<{
      pythSymbol?: string;
      assetType?: string;
    }>;

    const candidateSymbols = registryRows
      .map((row) => row.pythSymbol)
      .filter(
        (symbol): symbol is string =>
          typeof symbol === "string" &&
          symbol.length > 0 &&
          symbol !== sourceSymbol,
      );

    if (candidateSymbols.length === 0) {
      return {
        hedgeSymbol: "",
        hedgeRatio: 0,
        correlation: 0,
        rationale: `No active hedge candidates available for ${sourceSymbol}.`,
        estimatedNotional: 0,
        confidence: 0,
      };
    }

    try {
      const suggestion = await this.riskEngine.suggestHedge(
        position as RiskEngineExposurePositionLike,
        {
          candidateSymbols,
          windowDays: Number(req.data.windowDays ?? 30),
          resolution: String(req.data.resolution ?? "D"),
        },
      );

      return {
        hedgeSymbol: suggestion.hedgeSymbol,
        hedgeRatio: suggestion.hedgeRatio,
        correlation: suggestion.correlation,
        rationale: suggestion.rationale,
        estimatedNotional: suggestion.estimatedNotional,
        confidence: suggestion.confidence,
      };
    } catch (error) {
      req.error(
        502,
        `Failed to compute hedge suggestion for ${position.positionRef ?? positionId}`,
      );

      return {
        hedgeSymbol: "",
        hedgeRatio: 0,
        correlation: 0,
        rationale: "Hedge suggestion failed.",
        estimatedNotional: 0,
        confidence: 0,
      };
    }
  }

  private async onGetCandlestickData(req: GenericRequest) {
    const positionId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & {
      entities: Record<string, unknown>;
    };
    const { ExposurePositions } = service.entities;

    const position = (await tx.run(
      SELECT.one
        .from(ExposurePositions as unknown as string)
        .where({ ID: positionId }),
    )) as ExposurePositionRecord | null;

    if (!position) {
      req.error(404, `Exposure position ${positionId} was not found`);
      return [];
    }

    const pythSymbol =
      position.pythSymbol ??
      buildPythSymbol(
        asCurrencyCode(position.baseCurrency),
        asCurrencyCode(position.foreignCcy),
      );

    if (!pythSymbol) {
      req.error(400, "Unable to determine Pyth symbol for candlestick lookup");
      return [];
    }

    const resolution = String(req.data.resolution ?? "D");
    const fromDate = req.data.fromDate
      ? new Date(String(req.data.fromDate))
      : daysAgo(30);
    const toDate = req.data.toDate
      ? new Date(String(req.data.toDate))
      : new Date();

    const audit = { positionId: position.ID, service: this };
    return this.pythClient.getCandlesticks(
      pythSymbol,
      resolution,
      fromDate,
      toDate,
      audit,
    );
  }

  private async onRefreshPortfolio(
    req: GenericRequest,
  ): Promise<PortfolioSummaryResponse> {
    const portfolioId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & {
      entities: Record<string, unknown>;
    };
    const { Portfolios, ExposurePositions } = service.entities;

    const portfolio = (await tx.run(
      SELECT.one
        .from(Portfolios as unknown as string)
        .where({ ID: portfolioId }),
    )) as PortfolioRecord | null;

    if (!portfolio) {
      req.error(404, `Portfolio ${portfolioId} was not found`);
      return emptyPortfolioSummary(portfolioId);
    }

    const positions = (await tx.run(
      SELECT.from(ExposurePositions as unknown as string).where({
        portfolio_ID: portfolioId,
      }),
    )) as ExposurePositionRecord[];

    const activePositions = positions.filter((position) => {
      const baseCurrency = asCurrencyCode(position.baseCurrency);
      const foreignCcy = asCurrencyCode(position.foreignCcy);
      return Boolean(position.pythSymbol || (baseCurrency && foreignCcy));
    });

    let refreshedCount = 0;
    let totalExposure = 0;

    if (activePositions.length > 0) {
      const mtmResult = await this.riskEngine.markToMarket(
        activePositions as RiskEngineExposurePositionLike[],
      );

      const refreshedById = new Map(
        mtmResult.positions.map((position) => [String(position.ID), position]),
      );

      for (const originalPosition of activePositions) {
        const refreshedPosition = refreshedById.get(
          String(originalPosition.ID),
        );
        if (!refreshedPosition) {
          continue;
        }

        const notional = Math.abs(
          Number(refreshedPosition.foreignAmount ?? 0) *
            Number(refreshedPosition.bookingRate ?? 0),
        );
        totalExposure += notional;
        refreshedCount += 1;

        await tx.run(
          cds.ql.UPDATE.entity(ExposurePositions as unknown as string)
            .set({
              currentRate: refreshedPosition.currentRate ?? null,
              unrealizedPL: refreshedPosition.unrealizedPL ?? null,
              unrealizedPLPct: refreshedPosition.unrealizedPLPct ?? null,
            })
            .where({ ID: originalPosition.ID }),
        );
      }
    }

    const portfolioVaR = await this.riskEngine.computePortfolioVaR(
      activePositions as RiskEngineExposurePositionLike[],
    );

    const summary: PortfolioSummaryResponse = {
      portfolioId,
      totalExposure: portfolioVaR.totalExposure || totalExposure,
      portfolioVaR95: portfolioVaR.var95,
      portfolioVaR99: portfolioVaR.var99,
      refreshStatus: "SUCCESS",
      lastRefreshed: new Date().toISOString(),
      refreshedCount,
    };

    await tx.run(
      cds.ql.UPDATE.entity(Portfolios as unknown as string)
        .set({
          totalExposure: summary.totalExposure,
          portfolioVaR95: summary.portfolioVaR95,
          portfolioVaR99: summary.portfolioVaR99,
          refreshStatus: summary.refreshStatus,
          lastRefreshed: summary.lastRefreshed,
        })
        .where({ ID: portfolioId }),
    );

    for (const position of activePositions) {
      const mtmPosition = refreshedById.get(String(position.ID));
      const refreshedPosition = {
        ID: position.ID,
        portfolio_ID: position.portfolio_ID,
        pythSymbol:
          position.pythSymbol ??
          buildPythSymbol(
            asCurrencyCode(position.baseCurrency),
            asCurrencyCode(position.foreignCcy),
          ),
        currentRate: mtmPosition?.currentRate ?? position.currentRate,
        currentRateTs: mtmPosition?.currentRateTs ?? position.currentRateTs,
        unrealizedPLPct: mtmPosition?.unrealizedPLPct ?? position.unrealizedPLPct,
        varAmount95: mtmPosition?.varAmount95 ?? position.varAmount95,
        volatility30d: mtmPosition?.volatility30d ?? position.volatility30d,
        riskLevel: mtmPosition?.riskLevel ?? position.riskLevel,
      };

      const createdAlerts = await this.alertManager.createAlerts(
        refreshedPosition,
        tx,
      );

      for (const alert of createdAlerts) {
        await this.emit("PositionAlertFired", {
          positionId: refreshedPosition.ID,
          portfolioId: refreshedPosition.portfolio_ID ?? null,
          alertId: null,
          ruleId: alert.rule_ID,
          metric: alert.metric ?? "UNKNOWN",
          metricValue: alert.metricValue ?? null,
          thresholdValue: alert.thresholdValue ?? null,
          riskLevel: refreshedPosition.riskLevel ?? "LOW",
          pythSymbol: refreshedPosition.pythSymbol ?? null,
          pythPrice: refreshedPosition.currentRate ?? null,
          firedAt: alert.firedAt,
          hedgeSuggestion: alert.hedgeSuggestion ?? null,
        });

        if (
          alert.metric === "VOLATILITY_SURGE" &&
          refreshedPosition.volatility30d !== undefined &&
          refreshedPosition.volatility30d !== null &&
          typeof alert.thresholdValue === "number"
        ) {
          await this.emit("VolatilitySurgeDetected", {
            positionId: refreshedPosition.ID,
            portfolioId: refreshedPosition.portfolio_ID ?? null,
            pythSymbol: refreshedPosition.pythSymbol ?? null,
            volatility30d: refreshedPosition.volatility30d,
            thresholdValue: alert.thresholdValue,
            riskLevel: refreshedPosition.riskLevel ?? "LOW",
            detectedAt: alert.firedAt,
          });
        }
      }
    }

    return summary;
  }

  private async onComputeCorrelations(
    req: GenericRequest,
  ): Promise<CorrelationMatrixResponse> {
    const portfolioId = this.getEntityIdFromRequest(req);
    const windowDays = Number(req.data.windowDays ?? 30);
    const resolution = String(req.data.resolution ?? "D");
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & {
      entities: Record<string, unknown>;
    };
    const { ExposurePositions, MarketCorrelations } = service.entities;

    const positions = (await tx.run(
      SELECT.from(ExposurePositions as unknown as string).where({
        portfolio_ID: portfolioId,
      }),
    )) as ExposurePositionRecord[];

    const symbols = [
      ...new Set(
        positions
          .map(
            (position) =>
              position.pythSymbol ??
              buildPythSymbol(
                asCurrencyCode(position.baseCurrency),
                asCurrencyCode(position.foreignCcy),
              ),
          )
          .filter((symbol): symbol is string => Boolean(symbol)),
      ),
    ];

    const entries: CorrelationMatrixResponse["entries"] = [];
    const computedAt = new Date().toISOString();

    if (symbols.length < 2) {
      return {
        portfolioId,
        windowDays,
        entries,
      };
    }

    for (let left = 0; left < symbols.length; left += 1) {
      for (let right = left + 1; right < symbols.length; right += 1) {
        const symbolA = symbols[left]!;
        const symbolB = symbols[right]!;

        const correlation = await this.riskEngine.computeCorrelation(
          symbolA,
          symbolB,
          windowDays,
          resolution,
        );

        entries.push({
          symbolA: correlation.symbolA,
          symbolB: correlation.symbolB,
          correlation: correlation.correlation,
          sampleCount: correlation.sampleCount,
          computedAt,
        });

        const existing = (await tx.run(
          SELECT.one.from(MarketCorrelations as unknown as string).where({
            symbolA: correlation.symbolA,
            symbolB: correlation.symbolB,
            window: windowDays,
          }),
        )) as { ID?: string } | null;

        const payload = {
          symbolA: correlation.symbolA,
          symbolB: correlation.symbolB,
          correlation: correlation.correlation,
          window: windowDays,
          computedAt,
          sampleCount: correlation.sampleCount,
        };

        if (existing?.ID) {
          await tx.run(
            cds.ql.UPDATE.entity(MarketCorrelations as unknown as string)
              .set(payload)
              .where({ ID: existing.ID }),
          );
        } else {
          await tx.run(
            cds.ql.INSERT.into(MarketCorrelations as unknown as string).entries(
              payload,
            ),
          );
        }
      }
    }

    return {
      portfolioId,
      windowDays,
      entries,
    };
  }

  private async onQuickQuote(req: GenericRequest): Promise<QuickQuoteResponse> {
    const symbol = String(req.data.symbol ?? "").trim();

    if (!symbol) {
      req.error(400, "A symbol is required for quickQuote");
      return emptyQuickQuote("");
    }

    try {
      const audit = { positionId: null, service: this };
      const latestPrices = await this.pythClient.getLatestPrices([symbol], audit);
      const price = latestPrices.get(symbol);

      if (!price) {
        req.error(404, `No quote available for ${symbol}`);
        return emptyQuickQuote(symbol);
      }

      return {
        symbol,
        feedId: price.feedId ?? null,
        price: price.price,
        confidence: price.confidence ?? null,
        publisherCount: price.publisherCount ?? null,
        exponent: price.exponent,
        marketSession: price.marketSession ?? null,
        quoteTimestamp: price.timestamp?.toISOString() ?? null,
        feedUpdateTimestamp: price.feedUpdateTimestamp?.toISOString() ?? null,
        bestBidPrice: price.bestBidPrice ?? null,
        bestAskPrice: price.bestAskPrice ?? null,
      };
    } catch (error) {
      req.error(502, `Failed to fetch quick quote for ${symbol}`);
      return emptyQuickQuote(symbol);
    }
  }

  private async onRefreshFeedRegistry(
    req: GenericRequest,
  ): Promise<{ count: number }> {
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & {
      entities: Record<string, unknown>;
    };
    const { PythFeedRegistry } = service.entities;

    const requestedAssetType =
      typeof req.data.assetType === "string" &&
      req.data.assetType.trim().length > 0
        ? req.data.assetType.trim()
        : "fx";

    const audit = { positionId: null, service: this };
    const symbols = await this.pythClient.discoverSymbols(requestedAssetType, undefined, undefined, audit);

    let count = 0;

    for (const symbol of symbols) {
      const existing = (await tx.run(
        SELECT.one
          .from(PythFeedRegistry as unknown as string)
          .where({ pythSymbol: symbol.symbol }),
      )) as { ID?: string } | null;

      const entry = {
        pythSymbol: symbol.symbol,
        feedId: symbol.feedId ?? null,
        assetType: symbol.assetType ?? requestedAssetType,
        baseCcy:
          symbol.baseCurrency ?? deriveBaseCurrencyFromSymbol(symbol.symbol),
        quoteCcy:
          symbol.quoteCurrency ?? deriveQuoteCurrencyFromSymbol(symbol.symbol),
        isActive: true,
        lastDiscovered: new Date().toISOString(),
        exponent: symbol.exponent ?? null,
      };

      if (existing?.ID) {
        await tx.run(
          cds.ql.UPDATE.entity(PythFeedRegistry as unknown as string)
            .set(entry)
            .where({ ID: existing.ID }),
        );
      } else {
        await tx.run(
          cds.ql.INSERT.into(PythFeedRegistry as unknown as string).entries(
            entry,
          ),
        );
      }

      count += 1;
    }

    return {
      count,
    };
  }

  // ── Feature 3: Scenario Simulation ──

  private async onSimulateScenario(req: GenericRequest): Promise<{
    scenarioId: string;
    portfolioId: string;
    totalBasePL: number;
    totalSimulatedPL: number;
    totalPLDelta: number;
    basePortfolioVaR95: number;
    simulatedVaR95: number;
    positionCount: number;
    simulatedAt: string;
  }> {
    const portfolioId = this.getEntityIdFromRequest(req);
    const scenarioId = String(req.data.scenarioId ?? "");
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & { entities: Record<string, unknown> };
    const { ExposurePositions, ScenarioDefinitions, ScenarioResults } = service.entities;

    if (!scenarioId) {
      req.error(400, "scenarioId is required");
      return {} as never;
    }

    const scenario = await tx.run(
      SELECT.one.from(ScenarioDefinitions as unknown as string).where({ ID: scenarioId }),
    ) as { ID: string; rateShocksJson?: string; correlationOverride?: number } | null;

    if (!scenario) {
      req.error(404, `Scenario ${scenarioId} not found`);
      return {} as never;
    }

    let rateShocks: Record<string, number> = {};
    if (scenario.rateShocksJson) {
      try {
        rateShocks = JSON.parse(scenario.rateShocksJson);
      } catch {
        req.error(400, `Invalid rateShocksJson on scenario ${scenarioId}: not valid JSON`);
        return {} as never;
      }
    }

    const positions = await tx.run(
      SELECT.from(ExposurePositions as unknown as string).where({ portfolio_ID: portfolioId }),
    ) as ExposurePositionRecord[];

    let totalBasePL = 0;
    let totalSimulatedPL = 0;
    const simulatedAt = new Date().toISOString();
    const resultPayloads: Array<Record<string, unknown>> = [];

    for (const position of positions) {
      const symbol = position.pythSymbol ?? "";
      const shockPct = rateShocks[symbol] ?? 0;
      const baseRate = Number(position.currentRate ?? position.bookingRate ?? 0);
      const shockedRate = baseRate * (1 + shockPct);
      const foreignAmount = Number(position.foreignAmount ?? 0);
      const bookingRate = Number(position.bookingRate ?? 0);

      const basePL = Number(position.unrealizedPL ?? 0);
      const simulatedPL = foreignAmount * (shockedRate - bookingRate);
      const plDelta = simulatedPL - basePL;

      const baseVaR95 = Number(position.varAmount95 ?? 0);
      const simulatedVaR95 = baseVaR95 * Math.abs(1 + shockPct);

      totalBasePL += basePL;
      totalSimulatedPL += simulatedPL;

      resultPayloads.push({
        scenario_ID: scenarioId,
        portfolio_ID: portfolioId,
        position_ID: position.ID,
        baseRate,
        shockedRate,
        shockPct,
        basePL,
        simulatedPL,
        plDelta,
        baseVaR95,
        simulatedVaR95,
        simulatedAt,
      });
    }

    if (resultPayloads.length > 0) {
      await tx.run(
        cds.ql.INSERT.into("treasury.oracle.ScenarioResults").entries(resultPayloads),
      );
    }

    const portfolio = await tx.run(
      SELECT.one.from("treasury.oracle.Portfolios").where({ ID: portfolioId }),
    ) as PortfolioRecord | null;
    const basePortfolioVaR95 = Number(portfolio?.portfolioVaR95 ?? 0);

    const totalPLDelta = totalSimulatedPL - totalBasePL;
    const simulatedPortfolioVaR95 = basePortfolioVaR95 + Math.abs(totalPLDelta) * 0.1;

    req.notify(`Simulation complete: ${positions.length} positions processed, P&L delta ${totalPLDelta >= 0 ? '+' : ''}${totalPLDelta.toFixed(2)}`);

    return {
      scenarioId,
      portfolioId,
      totalBasePL,
      totalSimulatedPL,
      totalPLDelta,
      basePortfolioVaR95,
      simulatedVaR95: simulatedPortfolioVaR95,
      positionCount: positions.length,
      simulatedAt,
    };
  }

  private async onRunSimulation(req: GenericRequest): Promise<{
    scenarioId: string;
    portfolioId: string;
    totalBasePL: number;
    totalSimulatedPL: number;
    totalPLDelta: number;
    basePortfolioVaR95: number;
    simulatedVaR95: number;
    positionCount: number;
    simulatedAt: string;
  }> {
    const scenarioId = this.getEntityIdFromRequest(req);
    const portfolioId = String(req.data.portfolioId ?? "");

    if (!portfolioId) {
      req.error(400, "portfolioId is required");
      return {} as never;
    }

    const delegateReq = Object.create(req, {
      params: { value: [{ ID: portfolioId }] },
      data: { value: { ...req.data, scenarioId } },
    });
    return this.onSimulateScenario(delegateReq);
  }

  // ── Feature 4: Hedge Tracking ──

  private afterReadHedgePositions(
    results: Array<{ effectivenessRatio?: number; effectivenessCriticality?: number }> | null,
  ): void {
    if (!results) return;
    const rows = Array.isArray(results) ? results : [results];
    for (const row of rows) {
      const ratio = Number(row.effectivenessRatio ?? 0);
      row.effectivenessCriticality = (ratio >= 0.80 && ratio <= 1.25) ? 3 : 1;
    }
  }

  private async onExecuteHedge(req: GenericRequest): Promise<Record<string, unknown>> {
    const positionId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & { entities: Record<string, unknown> };
    const { ExposurePositions, HedgePositions } = service.entities;

    const position = await tx.run(
      SELECT.one.from(ExposurePositions as unknown as string).where({ ID: positionId }),
    ) as ExposurePositionRecord | null;

    if (!position) {
      req.error(404, `Exposure position ${positionId} not found`);
      return {};
    }

    const hedgeEntry = {
      sourcePosition_ID: positionId,
      instrument: req.data.instrument ?? "FORWARD",
      status: "ACTIVE",
      hedgeSymbol: req.data.hedgeSymbol ?? position.pythSymbol,
      notionalAmount: req.data.notionalAmount,
      hedgeCurrency: req.data.hedgeCurrency ?? position.foreignCcy,
      entryRate: req.data.entryRate ?? position.currentRate,
      currentRate: position.currentRate,
      hedgeRatio: req.data.hedgeRatio ?? 1.0,
      effectivenessRatio: 1.0,
      isHighlyEffective: true,
      maturityDate: req.data.maturityDate,
      entryDate: new Date().toISOString().slice(0, 10),
      unrealizedPL: 0,
    };

    await tx.run(
      cds.ql.INSERT.into(HedgePositions as unknown as string).entries(hedgeEntry),
    );

    return hedgeEntry;
  }

  private async onMeasureEffectiveness(req: GenericRequest): Promise<Record<string, unknown>> {
    const hedgeId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & { entities: Record<string, unknown> };
    const { HedgePositions, HedgeEffectivenessLogs, ExposurePositions } = service.entities;

    const hedge = await tx.run(
      SELECT.one.from(HedgePositions as unknown as string).where({ ID: hedgeId }),
    ) as Record<string, unknown> | null;

    if (!hedge) {
      req.error(404, `Hedge position ${hedgeId} not found`);
      return {};
    }

    const position = await tx.run(
      SELECT.one.from(ExposurePositions as unknown as string).where({ ID: hedge.sourcePosition_ID }),
    ) as ExposurePositionRecord | null;

    if (!position) {
      req.warn(404, `Source exposure position ${hedge.sourcePosition_ID} not found for hedge ${hedgeId}. Effectiveness cannot be reliably computed.`);
    }

    const entryRate = Number(hedge.entryRate ?? 0);
    const currentRate = Number(position?.currentRate ?? entryRate);
    const hedgeNotional = Number(hedge.notionalAmount ?? 0);
    const exposureAmount = Number(position?.foreignAmount ?? 0);
    const bookingRate = Number(position?.bookingRate ?? 0);

    const hedgePLDelta = hedgeNotional * (currentRate - entryRate);
    const exposurePLDelta = exposureAmount * (currentRate - bookingRate);
    const effectivenessRatio = exposurePLDelta !== 0
      ? Math.abs(hedgePLDelta / exposurePLDelta)
      : (position ? 1.0 : 0);
    const isHighlyEffective = position != null && effectivenessRatio >= 0.80 && effectivenessRatio <= 1.25;

    await tx.run(
      cds.ql.INSERT.into(HedgeEffectivenessLogs as unknown as string).entries({
        hedge_ID: hedgeId,
        measuredAt: new Date().toISOString(),
        method: "DOLLAR_OFFSET",
        hedgePLDelta,
        exposurePLDelta,
        effectivenessRatio,
        isHighlyEffective,
      }),
    );

    await tx.run(
      cds.ql.UPDATE.entity(HedgePositions as unknown as string)
        .set({
          currentRate,
          effectivenessRatio,
          isHighlyEffective,
          unrealizedPL: hedgePLDelta,
        })
        .where({ ID: hedgeId }),
    );

    return { ...hedge, currentRate, effectivenessRatio, isHighlyEffective, unrealizedPL: hedgePLDelta };
  }

  // ── Feature 5: Refresh Scheduler ──

  private afterReadRefreshSchedules(
    results: Array<{ status?: string; statusCriticality?: number }> | null,
  ): void {
    if (!results) return;
    const rows = Array.isArray(results) ? results : [results];
    for (const row of rows) {
      switch (row.status) {
        case "ACTIVE": row.statusCriticality = 3; break;
        case "ERROR": row.statusCriticality = 1; break;
        default: row.statusCriticality = 0; break;
      }
    }
  }

  private async onStartSchedule(req: GenericRequest): Promise<Record<string, unknown>> {
    const scheduleId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & { entities: Record<string, unknown> };
    const { RefreshSchedules } = service.entities;

    const schedule = await tx.run(
      SELECT.one.from(RefreshSchedules as unknown as string).where({ ID: scheduleId }),
    ) as Record<string, unknown> | null;

    if (!schedule) {
      req.error(404, `Schedule ${scheduleId} not found`);
      return {};
    }

    this.clearScheduleTimer(scheduleId);

    const intervalMs = (Number(schedule.intervalMinutes) || 15) * 60 * 1000;
    const nextRunAt = new Date(Date.now() + intervalMs).toISOString();

    await tx.run(
      cds.ql.UPDATE.entity(RefreshSchedules as unknown as string)
        .set({ isActive: true, status: "ACTIVE", nextRunAt })
        .where({ ID: scheduleId }),
    );

    const timer = setInterval(() => {
      this.executeScheduledRefresh(
        scheduleId,
        String(schedule.portfolio_ID),
        Boolean(schedule.marketHoursOnly),
        String(schedule.marketType ?? "FX"),
      );
    }, intervalMs);

    this.activeTimers.set(scheduleId, timer);

    return { ...schedule, isActive: true, status: "ACTIVE", nextRunAt };
  }

  private async onStopSchedule(req: GenericRequest): Promise<Record<string, unknown>> {
    const scheduleId = this.getEntityIdFromRequest(req);
    const tx = cds.transaction(req as never) as unknown as cds.Transaction;
    const service = this as cds.ApplicationService & { entities: Record<string, unknown> };
    const { RefreshSchedules } = service.entities;

    this.clearScheduleTimer(scheduleId);

    await tx.run(
      cds.ql.UPDATE.entity(RefreshSchedules as unknown as string)
        .set({ isActive: false, status: "PAUSED", nextRunAt: null })
        .where({ ID: scheduleId }),
    );

    const schedule = await tx.run(
      SELECT.one.from(RefreshSchedules as unknown as string).where({ ID: scheduleId }),
    );

    return schedule as Record<string, unknown> ?? {};
  }

  private clearScheduleTimer(scheduleId: string): void {
    const existing = this.activeTimers.get(scheduleId);
    if (existing) {
      clearInterval(existing);
      this.activeTimers.delete(scheduleId);
    }
  }

  private isWithinMarketHours(marketType: string): boolean {
    if (marketType === "CRYPTO" || marketType === "ALL") return true;

    const now = new Date();
    const utcDay = now.getUTCDay();
    const utcHour = now.getUTCHours();

    // Saturday is always closed
    if (utcDay === 6) return false;
    // Sunday before 22:00 UTC (5pm ET) is closed
    if (utcDay === 0 && utcHour < 22) return false;
    // Friday after 22:00 UTC (5pm ET) is closed
    if (utcDay === 5 && utcHour >= 22) return false;

    return true;
  }

  private async executeScheduledRefresh(
    scheduleId: string,
    portfolioId: string,
    marketHoursOnly: boolean,
    marketType: string,
  ): Promise<void> {
    try {
      if (marketHoursOnly && !this.isWithinMarketHours(marketType)) {
        return;
      }

      await cds.spawn({}, async (tx: cds.Transaction) => {
        const positions = await tx.run(
          SELECT.from("treasury.oracle.ExposurePositions").where({ portfolio_ID: portfolioId }),
        ) as ExposurePositionRecord[];

        if (positions.length > 0) {
          const mtmResult = await this.riskEngine.markToMarket(positions as RiskEngineExposurePositionLike[]);

          for (const refreshed of mtmResult.positions) {
            await tx.run(
              cds.ql.UPDATE.entity("treasury.oracle.ExposurePositions")
                .set({
                  currentRate: refreshed.currentRate ?? null,
                  unrealizedPL: refreshed.unrealizedPL ?? null,
                  unrealizedPLPct: refreshed.unrealizedPLPct ?? null,
                })
                .where({ ID: refreshed.ID }),
            );
          }
        }

        const now = new Date().toISOString();
        const scheduleRow = await tx.run(
          SELECT.one.from("treasury.oracle.RefreshSchedules").columns("intervalMinutes").where({ ID: scheduleId }),
        ) as { intervalMinutes?: number } | null;
        const intervalMinutes = scheduleRow?.intervalMinutes ?? 15;

        await tx.run(
          cds.ql.UPDATE.entity("treasury.oracle.RefreshSchedules")
            .set({
              lastRunAt: now,
              lastRunStatus: "SUCCESS",
              nextRunAt: new Date(Date.now() + intervalMinutes * 60 * 1000).toISOString(),
              runCount: { "+=": 1 },
            })
            .where({ ID: scheduleId }),
        );
      });
    } catch (error) {
      try {
        await cds.spawn({}, async (tx: cds.Transaction) => {
          await tx.run(
            cds.ql.UPDATE.entity("treasury.oracle.RefreshSchedules")
              .set({
                lastRunStatus: "FAILED",
                status: "ERROR",
                errorMessage: error instanceof Error ? error.message : "Unknown error",
              })
              .where({ ID: scheduleId }),
          );
        });
      } catch { /* suppress nested errors */ }
    }
  }

  private getEntityIdFromRequest(req: GenericRequest): string {
    // Use last param — when called via navigation (e.g. Portfolios/positions/refreshPosition),
    // params[0] is the parent entity, the bound entity is last.
    const lastParam = req.params?.[req.params.length - 1];
    const id = lastParam?.ID;

    if (typeof id === "string" && id.length > 0) {
      return id;
    }

    throw new Error("Entity ID not found in request parameters");
  }
}

function buildPythSymbol(
  baseCurrency?: string | null,
  foreignCurrency?: string | null,
): string | undefined {
  if (!baseCurrency || !foreignCurrency) {
    return undefined;
  }

  const cryptoCurrencies = ['BTC', 'ETH', 'SOL', 'ADA', 'DOT', 'AVAX', 'MATIC', 'LINK', 'UNI', 'AAVE'];
  const isCrypto = cryptoCurrencies.includes(baseCurrency) || cryptoCurrencies.includes(foreignCurrency);
  const prefix = isCrypto ? 'Crypto' : 'FX';
  return `${prefix}.${baseCurrency}/${foreignCurrency}`;
}

function asCurrencyCode(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const normalized = value.trim().toUpperCase();
  return normalized.length === 3 ? normalized : undefined;
}

function mapUnrealizedPLCriticality(value?: number): number {
  if (typeof value !== "number") {
    return 0;
  }

  return value >= 0 ? 3 : 1;
}

function mapRiskLevelCriticality(level?: string): number {
  switch (level) {
    case "LOW":
      return 3;
    case "MEDIUM":
      return 2;
    case "HIGH":
    case "CRITICAL":
      return 1;
    default:
      return 0;
  }
}

function mapAlertStatusCriticality(status?: string): number {
  switch (status) {
    case "OPEN":
      return 1; // negative (red)
    case "ACKNOWLEDGED":
      return 2; // critical (orange)
    case "RESOLVED":
      return 3; // positive (green)
    case "DISMISSED":
      return 0; // neutral
    default:
      return 0;
  }
}

function daysAgo(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date;
}

function emptyQuickQuote(symbol: string): QuickQuoteResponse {
  return {
    symbol,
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
  };
}

function emptyPortfolioSummary(portfolioId: string): PortfolioSummaryResponse {
  return {
    portfolioId,
    totalExposure: 0,
    portfolioVaR95: 0,
    portfolioVaR99: 0,
    refreshStatus: "FAILED",
    lastRefreshed: new Date().toISOString(),
    refreshedCount: 0,
  };
}

function deriveBaseCurrencyFromSymbol(symbol: string): string | undefined {
  const pair = symbol.split(".")[1];
  return pair?.split("/")[0];
}

function deriveQuoteCurrencyFromSymbol(symbol: string): string | undefined {
  const pair = symbol.split(".")[1];
  return pair?.split("/")[1];
}

export default TreasuryService;
