using { treasury.oracle as db } from '../db/schema';

// RBAC: In production, auth is enforced via XSUAA (see package.json [production] profile).
// Roles: TreasuryManager (full access), RiskOfficer (read + actions), Auditor (read-only).
service TreasuryService @(path: '/treasury') {

  type HedgeSuggestion {
    hedgeSymbol       : String(120);
    hedgeRatio        : Decimal(19,8);
    correlation       : Decimal(9,6);
    rationale         : String(1000);
    estimatedNotional : Decimal(19,4);
    confidence        : Decimal(9,6);
  }

  type Candlestick {
    timestamp : Timestamp;
    open      : Decimal(19,8);
    high      : Decimal(19,8);
    low       : Decimal(19,8);
    close     : Decimal(19,8);
    volume    : Decimal(19,4);
  }

  type LiveQuote {
    symbol              : String(120);
    feedId              : Integer;
    price               : Decimal(19,8);
    confidence          : Decimal(19,8);
    publisherCount      : Integer;
    exponent            : Integer;
    marketSession       : String(40);
    quoteTimestamp      : Timestamp;
    feedUpdateTimestamp : Timestamp;
    bestBidPrice        : Decimal(19,8);
    bestAskPrice        : Decimal(19,8);
  }

  type CorrelationEntry {
    symbolA     : String(120);
    symbolB     : String(120);
    correlation : Decimal(9,6);
    sampleCount : Integer;
    computedAt  : Timestamp;
  }

  type CorrelationMatrix {
    portfolioId : UUID;
    windowDays  : Integer;
    entries     : many CorrelationEntry;
  }

  type PortfolioSummary {
    portfolioId      : UUID;
    totalExposure    : Decimal(19,4);
    portfolioVaR95   : Decimal(19,4);
    portfolioVaR99   : Decimal(19,4);
    refreshStatus    : String(20);
    lastRefreshed    : Timestamp;
    refreshedCount   : Integer;
  }

  type ScenarioSimulationResult {
    scenarioId           : UUID;
    portfolioId          : UUID;
    totalBasePL          : Decimal(19,4);
    totalSimulatedPL     : Decimal(19,4);
    totalPLDelta         : Decimal(19,4);
    basePortfolioVaR95   : Decimal(19,4);
    simulatedVaR95       : Decimal(19,4);
    positionCount        : Integer;
    simulatedAt          : Timestamp;
  }

  // ── Exposure Positions ──
  entity ExposurePositions as projection on db.ExposurePositions actions {
    action refreshPosition() returns ExposurePositions;
    action suggestHedge() returns HedgeSuggestion;
    action getCandlestickData(
      resolution : String(10),
      fromDate   : Timestamp,
      toDate     : Timestamp
    ) returns many Candlestick;
    action executeHedge(
      instrument     : String(20),
      notionalAmount : Decimal(19,4),
      hedgeCurrency  : String(3),
      entryRate      : Decimal(19,8),
      hedgeRatio     : Decimal(19,8),
      maturityDate   : Date,
      hedgeSymbol    : String(120)
    ) returns HedgePositions;
  };

  // ── Portfolios ──
  entity Portfolios as projection on db.Portfolios actions {
    action refreshPortfolio() returns PortfolioSummary;
    action computeCorrelations(windowDays : Integer) returns CorrelationMatrix;
    action simulateScenario(scenarioId : UUID) returns ScenarioSimulationResult;
  };

  // ── Alert Rules ──
  entity AlertRules as projection on db.AlertRules;

  // ── Position Alerts ──
  entity PositionAlerts as projection on db.PositionAlerts;

  // ── Read-Only Entities ──
  @readonly entity OraclePriceLogs as projection on db.OraclePriceLogs;
  @readonly entity MarketCorrelations as projection on db.MarketCorrelations;
  @readonly entity PythFeedRegistry as projection on db.PythFeedRegistry;

  // ── Scenario Simulation ──
  entity ScenarioDefinitions as projection on db.ScenarioDefinitions actions {
    action runSimulation(portfolioId : UUID) returns ScenarioSimulationResult;
  };
  @readonly entity ScenarioResults as projection on db.ScenarioResults;

  // ── Hedge Tracking ──
  entity HedgePositions as projection on db.HedgePositions actions {
    action measureEffectiveness() returns HedgePositions;
  };
  @readonly entity HedgeEffectivenessLogs as projection on db.HedgeEffectivenessLogs;

  // ── Refresh Schedules ──
  entity RefreshSchedules as projection on db.RefreshSchedules actions {
    action startSchedule() returns RefreshSchedules;
    action stopSchedule() returns RefreshSchedules;
  };

  // ── Unbound Actions ──
  action refreshFeedRegistry() returns {
    count : Integer;
  };

  action quickQuote(symbol : String(120)) returns LiveQuote;

  // ── Events ──
  event PositionAlertFired {
    positionId       : UUID;
    portfolioId      : UUID;
    alertId          : UUID;
    ruleId           : UUID;
    metric           : String(40);
    metricValue      : Decimal(19,6);
    thresholdValue   : Decimal(19,6);
    riskLevel        : String(20);
    pythSymbol       : String(120);
    pythPrice        : Decimal(19,8);
    firedAt          : Timestamp;
    hedgeSuggestion  : String(1000);
  }

  event VolatilitySurgeDetected {
    positionId        : UUID;
    portfolioId       : UUID;
    pythSymbol        : String(120);
    volatility30d     : Decimal(9,6);
    thresholdValue    : Decimal(19,6);
    riskLevel         : String(20);
    detectedAt        : Timestamp;
  }

}
