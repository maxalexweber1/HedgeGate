namespace treasury.oracle;

using {
  cuid,
  managed
} from '@sap/cds/common';

type PositionType : String enum {
  RECEIVABLE;
  PAYABLE;
  HEDGE;
  FORECAST;
  CASHFLOW;
}

type RiskLevel : String enum {
  LOW;
  MEDIUM;
  HIGH;
  CRITICAL;
}

type RefreshStatus : String enum {
  IDLE;
  RUNNING;
  SUCCESS;
  FAILED;
}

type AlertMetric : String enum {
  VAR_BREACH;
  PL_PCT_THRESHOLD;
  RATE_SPIKE;
  VOLATILITY_SURGE;
  CORRELATION_BREAK;
}

type AlertDirection : String enum {
  ABOVE;
  BELOW;
  EITHER;
}

type AlertAction : String enum {
  LOG;
  CREATE_ALERT;
  NOTIFY;
  SUGGEST_HEDGE;
}

type AlertStatus : String enum {
  OPEN;
  ACKNOWLEDGED;
  RESOLVED;
  DISMISSED;
}

type OracleCallType : String enum {
  SYMBOL_DISCOVERY;
  LATEST_PRICE;
  HISTORICAL_PRICE;
  CANDLESTICK_DATA;
  CORRELATION_COMPUTE;
  QUICK_QUOTE;
}

entity Portfolios : cuid, managed {
  name                : String(120) not null;
  description         : String(500);
  baseCurrency        : String(3) not null;

  totalExposure       : Decimal(19,4);
  portfolioVaR95      : Decimal(19,4);
  portfolioVaR99      : Decimal(19,4);

  lastRefreshed       : Timestamp;
  refreshStatus       : RefreshStatus default #IDLE;

  positions           : Association to many ExposurePositions
                          on positions.portfolio = $self;
  schedules           : Composition of many RefreshSchedules
                          on schedules.portfolio = $self;
}

entity ExposurePositions : cuid, managed {
  positionRef               : String(60) not null;
  description               : String(500);
  positionType              : PositionType not null;

  baseCurrency              : String(3) not null;
  foreignCcy                : String(3) not null;
  foreignAmount             : Decimal(19,4) not null;

  bookingDate               : Date not null;
  bookingRate               : Decimal(19,8);
  bookingRateSource         : String(255);

  currentRate               : Decimal(19,8);
  currentRateTs             : Timestamp;
  confidenceInterval        : Decimal(19,8);

  feedId                    : Integer;
  pythSymbol                : String(120);

  unrealizedPL              : Decimal(19,4);
  unrealizedPLPct           : Decimal(9,4);
  varAmount95               : Decimal(19,4);
  varAmount99               : Decimal(19,4);
  volatility30d             : Decimal(9,6);

  riskLevel                 : RiskLevel default #LOW;
  riskScore                 : Integer;

  marketSession             : String(40);
  publisherCount            : Integer;
  feedUpdateTimestamp       : Timestamp;
  bestBidPrice              : Decimal(19,8);
  bestAskPrice              : Decimal(19,8);

  virtual unrealizedPLCriticality : Integer;
  virtual riskLevelCriticality    : Integer;

  portfolio                 : Association to Portfolios;
  alerts                    : Composition of many PositionAlerts
                                on alerts.position = $self;
  auditLog                  : Composition of many OraclePriceLogs
                                on auditLog.position = $self;
  hedges                    : Composition of many HedgePositions
                                on hedges.sourcePosition = $self;
}

entity AlertRules : cuid, managed {
  name                : String(120) not null;
  description         : String(500);
  isActive            : Boolean default true;

  metric              : AlertMetric not null;
  threshold           : Decimal(19,6) not null;
  direction           : AlertDirection default #ABOVE;

  ccyPair             : String(20);
  action              : AlertAction default #CREATE_ALERT;
  notifyEmail         : String(255);
}

entity PositionAlerts : cuid {
  position            : Association to ExposurePositions not null;
  rule                : Association to AlertRules not null;

  firedAt             : Timestamp not null;
  metricValue         : Decimal(19,6);
  thresholdValue      : Decimal(19,6);

  pythPriceUsed       : Decimal(19,8);
  pythPriceTs         : Timestamp;

  hedgeSuggestion     : String(1000);
  status              : AlertStatus default #OPEN;

  virtual statusCriticality : Integer;
}

entity OraclePriceLogs : cuid {
  position            : Association to ExposurePositions;

  callType            : OracleCallType not null;
  pythSymbol          : String(120);
  pythFeedId          : Integer;

  requestedAt         : Timestamp not null;
  oracleTs            : Timestamp;

  price               : Decimal(19,8);
  confidence          : Decimal(19,8);
  publisherCount      : Integer;
  exponent            : Integer;

  rawResponse         : LargeString;
}

entity MarketCorrelations : cuid {
  symbolA             : String(120) not null;
  symbolB             : String(120) not null;
  correlation         : Decimal(9,6) not null;

  window              : Integer not null;
  computedAt          : Timestamp not null;
  sampleCount         : Integer;
}

entity PythFeedRegistry : cuid {
  pythSymbol          : String(120) not null;
  feedId              : Integer not null;

  assetType           : String(40);
  baseCcy             : String(10);
  quoteCcy            : String(10);

  isActive            : Boolean default true;
  lastDiscovered      : Timestamp;
  exponent            : Integer;
}

// ── Scenario Simulation ──

type ScenarioStatus : String enum {
  DRAFT;
  READY;
  RUNNING;
  COMPLETED;
  FAILED;
}

entity ScenarioDefinitions : cuid, managed {
  name                : String(120) not null;
  description         : String(500);
  isPreset            : Boolean default false;
  rateShocksJson      : LargeString;
  correlationOverride : Decimal(9,6);

  results             : Composition of many ScenarioResults
                          on results.scenario = $self;
}

entity ScenarioResults : cuid {
  scenario            : Association to ScenarioDefinitions not null;
  portfolio           : Association to Portfolios;
  position            : Association to ExposurePositions;

  baseRate            : Decimal(19,8);
  shockedRate         : Decimal(19,8);
  shockPct            : Decimal(9,6);

  basePL              : Decimal(19,4);
  simulatedPL         : Decimal(19,4);
  plDelta             : Decimal(19,4);

  baseVaR95           : Decimal(19,4);
  simulatedVaR95      : Decimal(19,4);

  simulatedAt         : Timestamp;
}

// ── Hedge Tracking ──

type HedgeInstrument : String enum {
  FORWARD;
  OPTION;
  SWAP;
  FUTURES;
  NDF;
  NATURAL;
}

type HedgeStatus : String enum {
  ACTIVE;
  MATURED;
  CLOSED;
  ROLLED;
}

entity HedgePositions : cuid, managed {
  sourcePosition      : Association to ExposurePositions;
  instrument          : HedgeInstrument not null;
  status              : HedgeStatus default #ACTIVE;

  hedgeSymbol         : String(120);
  notionalAmount      : Decimal(19,4) not null;
  hedgeCurrency       : String(3) not null;

  entryRate           : Decimal(19,8);
  currentRate         : Decimal(19,8);
  hedgeRatio          : Decimal(19,8);

  effectivenessRatio  : Decimal(9,6);
  isHighlyEffective   : Boolean default true;

  maturityDate        : Date;
  entryDate           : Date;

  unrealizedPL        : Decimal(19,4);

  virtual effectivenessCriticality : Integer;

  effectivenessLogs   : Composition of many HedgeEffectivenessLogs
                          on effectivenessLogs.hedge = $self;
}

entity HedgeEffectivenessLogs : cuid {
  hedge               : Association to HedgePositions not null;

  measuredAt          : Timestamp not null;
  method              : String(40);

  hedgePLDelta        : Decimal(19,4);
  exposurePLDelta     : Decimal(19,4);
  effectivenessRatio  : Decimal(9,6);
  isHighlyEffective   : Boolean;

  notes               : String(500);
}

// ── Refresh Schedules ──

type ScheduleStatus : String enum {
  ACTIVE;
  PAUSED;
  ERROR;
}

type MarketType : String enum {
  FX;
  CRYPTO;
  ![ALL];
}

entity RefreshSchedules : cuid, managed {
  portfolio           : Association to Portfolios not null;
  intervalMinutes     : Integer not null default 15;
  isActive            : Boolean default false;
  marketHoursOnly     : Boolean default true;
  marketType          : MarketType default #FX;

  status              : ScheduleStatus default #PAUSED;
  lastRunAt           : Timestamp;
  nextRunAt           : Timestamp;
  lastRunStatus       : RefreshStatus;
  errorMessage        : String(500);
  runCount            : Integer default 0;

  virtual statusCriticality : Integer;
}
