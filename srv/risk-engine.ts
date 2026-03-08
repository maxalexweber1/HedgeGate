import type { PythCandle, PythMarketDataProvider } from "./lib/pyth-types";

export interface ExposurePositionLike {
  ID?: string;
  positionRef?: string;
  baseCurrency?: string;
  foreignCcy?: string;
  foreignAmount?: number;
  bookingRate?: number;
  currentRate?: number;
  pythSymbol?: string;
  varAmount95?: number;
  varAmount99?: number;
  volatility30d?: number;
  unrealizedPL?: number;
  unrealizedPLPct?: number;
  riskScore?: number;
  riskLevel?: RiskLevel;
  [key: string]: unknown;
}

export interface CorrelationRecordLike {
  symbolA: string;
  symbolB: string;
  correlation: number;
}

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface VaRResult {
  var95: number;
  var99: number;
  volatility: number;
  notional: number;
  returns: number[];
}

export interface MarkToMarketResult<
  TPosition extends ExposurePositionLike = ExposurePositionLike,
> {
  positions: TPosition[];
  quotesBySymbol: Map<string, number>;
}

export interface CorrelationResult {
  symbolA: string;
  symbolB: string;
  correlation: number;
  sampleCount: number;
}

export interface PortfolioVaRResult {
  var95: number;
  var99: number;
  totalExposure: number;
}

export interface RiskClassificationResult {
  score: number;
  level: RiskLevel;
}

export interface HedgeSuggestion {
  hedgeSymbol: string;
  hedgeRatio: number;
  correlation: number;
  rationale: string;
  estimatedNotional: number;
  confidence: number;
}

export interface SuggestHedgeOptions {
  candidateSymbols: string[];
  windowDays?: number;
  resolution?: string;
  referenceDate?: Date;
}

export class RiskEngine {
  constructor(private readonly pythClient: PythMarketDataProvider) {}

  async computeVaR(
    position: ExposurePositionLike,
    candles: PythCandle[],
  ): Promise<VaRResult> {
    this.assertPositionAmount(position);
    const closes = extractClosePrices(candles);
    const returns = logReturns(closes);
    const volatility = stddev(returns);
    const notional = Math.abs(
      (position.foreignAmount ?? 0) * (position.bookingRate ?? 0),
    );

    return {
      var95: notional * volatility * 1.645,
      var99: notional * volatility * 2.326,
      volatility,
      notional,
      returns,
    };
  }

  async markToMarket<TPosition extends ExposurePositionLike>(
    positions: TPosition[],
  ): Promise<MarkToMarketResult<TPosition>> {
    const symbols = positions
      .map((position) => this.resolveSymbol(position))
      .filter((symbol): symbol is string => Boolean(symbol));

    if (symbols.length === 0) {
      return {
        positions,
        quotesBySymbol: new Map(),
      };
    }

    const quotes = await this.pythClient.getLatestPrices(symbols);
    const updatedPositions = positions.map((position) => {
      const symbol = this.resolveSymbol(position);
      if (!symbol) {
        return position;
      }

      const quote = quotes.get(symbol);
      if (!quote) {
        return position;
      }

      const bookingRate = position.bookingRate ?? 0;
      const foreignAmount = position.foreignAmount ?? 0;
      const unrealizedPL = (quote.price - bookingRate) * foreignAmount;
      const unrealizedPLPct =
        bookingRate !== 0
          ? ((quote.price - bookingRate) / bookingRate) * 100
          : 0;

      return {
        ...position,
        currentRate: quote.price,
        unrealizedPL,
        unrealizedPLPct,
      };
    });

    const quotesBySymbol = new Map<string, number>();
    for (const [symbol, price] of quotes.entries()) {
      quotesBySymbol.set(symbol, price.price);
    }

    return {
      positions: updatedPositions,
      quotesBySymbol,
    };
  }

  async computeCorrelation(
    symbolA: string,
    symbolB: string,
    windowDays = 30,
    resolution: string = "D",
    referenceDate = new Date(),
  ): Promise<CorrelationResult> {
    const from = subtractDays(referenceDate, windowDays);

    const [candlesA, candlesB] = await Promise.all([
      this.pythClient.getCandlesticks(
        symbolA,
        resolution as never,
        from,
        referenceDate,
      ),
      this.pythClient.getCandlesticks(
        symbolB,
        resolution as never,
        from,
        referenceDate,
      ),
    ]);

    const returnsA = logReturns(extractClosePrices(candlesA));
    const returnsB = logReturns(extractClosePrices(candlesB));
    const sampleCount = Math.min(returnsA.length, returnsB.length);

    if (sampleCount < 2) {
      return {
        symbolA,
        symbolB,
        correlation: 0,
        sampleCount,
      };
    }

    const alignedA = returnsA.slice(-sampleCount);
    const alignedB = returnsB.slice(-sampleCount);

    return {
      symbolA,
      symbolB,
      correlation: pearsonCorrelation(alignedA, alignedB),
      sampleCount,
    };
  }

  async computePortfolioVaR(
    positions: ExposurePositionLike[],
    correlations: CorrelationRecordLike[] = [],
  ): Promise<PortfolioVaRResult> {
    if (positions.length === 0) {
      return {
        var95: 0,
        var99: 0,
        totalExposure: 0,
      };
    }

    const notionals = positions.map((position) =>
      Math.abs((position.foreignAmount ?? 0) * (position.bookingRate ?? 0)),
    );
    const totalExposure = notionals.reduce((sum, value) => sum + value, 0);

    if (totalExposure === 0) {
      return {
        var95: 0,
        var99: 0,
        totalExposure: 0,
      };
    }

    const volatilities = positions.map(
      (position) => position.volatility30d ?? 0,
    );
    const weights = notionals.map((notional) => notional / totalExposure);
    const covariance = buildCovarianceMatrix(
      positions,
      volatilities,
      correlations,
    );
    const portfolioVariance = portfolioVarianceFromWeights(weights, covariance);
    const portfolioVolatility = Math.sqrt(Math.max(portfolioVariance, 0));

    return {
      var95: totalExposure * portfolioVolatility * 1.645,
      var99: totalExposure * portfolioVolatility * 2.326,
      totalExposure,
    };
  }

  classifyRisk(position: ExposurePositionLike): RiskClassificationResult {
    const bookingNotional = Math.abs(
      (position.foreignAmount ?? 0) * (position.bookingRate ?? 0),
    );
    const var95 = Math.abs(position.varAmount95 ?? 0);
    const pnlPct = Math.abs(position.unrealizedPLPct ?? 0);

    const varRatioPct =
      bookingNotional > 0 ? (var95 / bookingNotional) * 100 : 0;

    let score = 0;

    if (varRatioPct >= 7) score += 55;
    else if (varRatioPct >= 3) score += 40;
    else if (varRatioPct >= 1) score += 25;
    else score += 10;

    if (pnlPct >= 10) score += 35;
    else if (pnlPct >= 5) score += 25;
    else if (pnlPct >= 2) score += 15;
    else score += 5;

    const volatility = Math.abs(position.volatility30d ?? 0);
    if (volatility >= 0.02) score += 10;
    else if (volatility >= 0.01) score += 5;

    score = Math.max(0, Math.min(100, Math.round(score)));

    const level: RiskLevel =
      score >= 76
        ? "CRITICAL"
        : score >= 51
          ? "HIGH"
          : score >= 26
            ? "MEDIUM"
            : "LOW";

    return { score, level };
  }

  async suggestHedge(
    position: ExposurePositionLike,
    options: SuggestHedgeOptions,
  ): Promise<HedgeSuggestion> {
    const sourceSymbol = this.resolveSymbol(position);
    if (!sourceSymbol) {
      throw new Error("Cannot suggest hedge without a resolvable Pyth symbol");
    }

    const {
      candidateSymbols,
      windowDays = 30,
      resolution: requestedResolution = "D",
      referenceDate = new Date(),
    } = options;

    const resolution = requestedResolution;

    const viableCandidates = candidateSymbols.filter(
      (candidate) => candidate && candidate !== sourceSymbol,
    );

    if (viableCandidates.length === 0) {
      throw new Error("No hedge candidates available");
    }

    const from = subtractDays(referenceDate, windowDays);
    const sourceCandles = await this.pythClient.getCandlesticks(
      sourceSymbol,
      resolution as never,
      from,
      referenceDate,
    );
    const sourceReturns = logReturns(extractClosePrices(sourceCandles));
    const sourceVolatility = stddev(sourceReturns);

    let best:
      | {
          symbol: string;
          correlation: number;
          volatility: number;
        }
      | undefined;

    for (const candidate of viableCandidates) {
      const candidateCandles = await this.pythClient.getCandlesticks(
        candidate,
        resolution as never,
        from,
        referenceDate,
      );
      const candidateReturns = logReturns(extractClosePrices(candidateCandles));
      const sampleCount = Math.min(
        sourceReturns.length,
        candidateReturns.length,
      );

      if (sampleCount < 2) {
        continue;
      }

      const alignedSource = sourceReturns.slice(-sampleCount);
      const alignedCandidate = candidateReturns.slice(-sampleCount);
      const correlation = pearsonCorrelation(alignedSource, alignedCandidate);
      const candidateVolatility = stddev(alignedCandidate);

      if (!best || Math.abs(correlation) > Math.abs(best.correlation)) {
        best = {
          symbol: candidate,
          correlation,
          volatility: candidateVolatility,
        };
      }
    }

    if (!best) {
      throw new Error(
        "Unable to compute a hedge suggestion from the provided candidates",
      );
    }

    const hedgeRatio =
      best.volatility > 0
        ? best.correlation * (sourceVolatility / best.volatility)
        : 0;
    const estimatedNotional =
      Math.abs(position.foreignAmount ?? 0) * Math.abs(hedgeRatio);

    return {
      hedgeSymbol: best.symbol,
      hedgeRatio,
      correlation: best.correlation,
      rationale: `Selected ${best.symbol} as the strongest available hedge candidate for ${sourceSymbol}.`,
      estimatedNotional,
      confidence: Math.min(1, Math.abs(best.correlation)),
    };
  }

  private resolveSymbol(position: ExposurePositionLike): string | undefined {
    if (typeof position.pythSymbol === "string" && position.pythSymbol.trim()) {
      return position.pythSymbol;
    }

    if (position.baseCurrency && position.foreignCcy) {
      return `Forex.${position.baseCurrency}/${position.foreignCcy}`;
    }

    return undefined;
  }

  private assertPositionAmount(position: ExposurePositionLike): void {
    if (typeof position.foreignAmount !== "number") {
      throw new Error("Position requires foreignAmount for risk calculations");
    }

    if (typeof position.bookingRate !== "number") {
      throw new Error("Position requires bookingRate for risk calculations");
    }
  }
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function stddev(values: number[]): number {
  if (values.length < 2) return 0;
  const avg = mean(values);
  const variance =
    values.reduce((sum, value) => sum + (value - avg) ** 2, 0) /
    (values.length - 1);
  return Math.sqrt(variance);
}

export function logReturns(closePrices: number[]): number[] {
  if (closePrices.length < 2) return [];

  const returns: number[] = [];
  for (let index = 1; index < closePrices.length; index += 1) {
    const previous = closePrices[index - 1];
    const current = closePrices[index];

    if (previous === undefined || current === undefined) {
      continue;
    }

    if (previous <= 0 || current <= 0) {
      continue;
    }

    returns.push(Math.log(current / previous));
  }

  return returns;
}

export function pearsonCorrelation(x: number[], y: number[]): number {
  const sampleCount = Math.min(x.length, y.length);
  if (sampleCount < 2) return 0;

  const xs = x.slice(-sampleCount);
  const ys = y.slice(-sampleCount);

  const meanX = mean(xs);
  const meanY = mean(ys);

  let numerator = 0;
  let sumSqX = 0;
  let sumSqY = 0;

  for (let index = 0; index < sampleCount; index += 1) {
    const xValue = xs[index];
    const yValue = ys[index];

    if (xValue === undefined || yValue === undefined) {
      continue;
    }

    const dx = xValue - meanX;
    const dy = yValue - meanY;

    numerator += dx * dy;
    sumSqX += dx * dx;
    sumSqY += dy * dy;
  }

  const denominator = Math.sqrt(sumSqX * sumSqY);
  if (denominator === 0) return 0;

  return numerator / denominator;
}

function extractClosePrices(candles: PythCandle[]): number[] {
  return candles
    .map((candle) => candle.close)
    .filter((value): value is number => Number.isFinite(value));
}

function subtractDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() - days);
  return result;
}

function buildCovarianceMatrix(
  positions: ExposurePositionLike[],
  volatilities: number[],
  correlations: CorrelationRecordLike[],
): number[][] {
  return positions.map((leftPosition, rowIndex) =>
    positions.map((rightPosition, columnIndex) => {
      const leftVolatility = volatilities[rowIndex] ?? 0;
      const rightVolatility = volatilities[columnIndex] ?? 0;

      if (rowIndex === columnIndex) {
        return leftVolatility ** 2;
      }

      const correlation = findCorrelation(
        leftPosition.pythSymbol,
        rightPosition.pythSymbol,
        correlations,
      );

      return correlation * leftVolatility * rightVolatility;
    }),
  );
}

function findCorrelation(
  symbolA: unknown,
  symbolB: unknown,
  correlations: CorrelationRecordLike[],
): number {
  if (typeof symbolA !== "string" || typeof symbolB !== "string") {
    return 0;
  }

  const directMatch = correlations.find(
    (entry) => entry.symbolA === symbolA && entry.symbolB === symbolB,
  );
  if (directMatch) return directMatch.correlation;

  const reverseMatch = correlations.find(
    (entry) => entry.symbolA === symbolB && entry.symbolB === symbolA,
  );
  if (reverseMatch) return reverseMatch.correlation;

  return 0;
}

function portfolioVarianceFromWeights(
  weights: number[],
  covarianceMatrix: number[][],
): number {
  let variance = 0;

  for (let row = 0; row < weights.length; row += 1) {
    const rowWeight = weights[row] ?? 0;
    const covarianceRow = covarianceMatrix[row];

    if (!covarianceRow) {
      continue;
    }

    for (let column = 0; column < weights.length; column += 1) {
      const columnWeight = weights[column] ?? 0;
      const covarianceValue = covarianceRow[column] ?? 0;

      variance += rowWeight * covarianceValue * columnWeight;
    }
  }

  return variance;
}

export default RiskEngine;
