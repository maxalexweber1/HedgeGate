using TreasuryService as service from '../../srv/treasury-service';

// ──────────────────────────────────────────
// Exposure Positions — Main Entity
// ──────────────────────────────────────────
annotate service.ExposurePositions with @odata.draft.enabled;

annotate service.ExposurePositions with @(
  UI.HeaderInfo: {
    TypeName: 'Exposure Position',
    TypeNamePlural: 'Exposure Positions',
    Title: { Value: positionRef },
    Description: { Value: description }
  },

  UI.SelectionFields: [
    positionType, foreignCcy, riskLevel, portfolio_ID
  ],

  UI.LineItem: [
    { Value: positionRef, Label: 'Reference', ![@UI.Importance]: #High },
    { Value: positionType, Label: 'Type' },
    { Value: foreignCcy, Label: 'Currency' },
    { Value: foreignAmount, Label: 'Amount', ![@UI.Importance]: #High },
    { Value: currentRate, Label: 'Current Rate' },
    {
      Value: unrealizedPL, Label: 'Unrealized P&L',
      Criticality: unrealizedPLCriticality,
      ![@UI.Importance]: #High
    },
    { Value: varAmount95, Label: 'VaR 95%' },
    {
      Value: riskLevel, Label: 'Risk',
      Criticality: riskLevelCriticality,
      ![@UI.Importance]: #High
    },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.refreshPosition',
      Label: 'Refresh',
      ![@UI.Importance]: #High
    }
  ],

  // ── Object Page Header KPIs ──
  UI.HeaderFacets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#PL', Label: 'P&L' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Risk', Label: 'Risk' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#VaR', Label: 'VaR 95%' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Rate', Label: 'Current Rate' }
  ],

  UI.DataPoint #PL: {
    Value: unrealizedPL,
    Title: 'Unrealized P&L',
    Criticality: unrealizedPLCriticality
  },
  UI.DataPoint #Risk: {
    Value: riskLevel,
    Title: 'Risk Level',
    Criticality: riskLevelCriticality
  },
  UI.DataPoint #VaR: {
    Value: varAmount95,
    Title: 'VaR 95%'
  },
  UI.DataPoint #Rate: {
    Value: currentRate,
    Title: 'Current Rate'
  },

  // ── Object Page Sections ──
  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#General', Label: 'General' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#Booking', Label: 'Booking' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#LiveData', Label: 'Live Market Data' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#Risk', Label: 'Risk Metrics' },
    { $Type: 'UI.ReferenceFacet', Target: 'hedges/@UI.LineItem', Label: 'Hedges' },
    { $Type: 'UI.ReferenceFacet', Target: 'alerts/@UI.LineItem', Label: 'Alerts' },
    { $Type: 'UI.ReferenceFacet', Target: 'auditLog/@UI.LineItem', Label: 'Oracle Audit Log' }
  ],

  UI.Identification: [
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.refreshPosition',
      Label: 'Refresh from Oracle'
    },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.suggestHedge',
      Label: 'Suggest Hedge'
    },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.executeHedge',
      Label: 'Execute Hedge'
    }
  ],

  UI.FieldGroup #General: {
    Data: [
      { Value: positionRef, Label: 'Reference' },
      { Value: description, Label: 'Description' },
      { Value: positionType, Label: 'Type' },
      { Value: pythSymbol, Label: 'Pyth Symbol' }
    ]
  },

  UI.FieldGroup #Booking: {
    Data: [
      { Value: baseCurrency, Label: 'Base Currency' },
      { Value: foreignCcy, Label: 'Foreign Currency' },
      { Value: foreignAmount, Label: 'Foreign Amount' },
      { Value: bookingDate, Label: 'Booking Date' },
      { Value: bookingRate, Label: 'Booking Rate' },
      { Value: bookingRateSource, Label: 'Rate Source' }
    ]
  },

  UI.FieldGroup #LiveData: {
    Data: [
      { Value: currentRate, Label: 'Current Rate' },
      { Value: currentRateTs, Label: 'Rate Timestamp' },
      { Value: confidenceInterval, Label: 'Confidence Interval' },
      { Value: marketSession, Label: 'Market Session' },
      { Value: publisherCount, Label: 'Publisher Count' },
      { Value: feedUpdateTimestamp, Label: 'Feed Updated' },
      { Value: bestBidPrice, Label: 'Best Bid' },
      { Value: bestAskPrice, Label: 'Best Ask' }
    ]
  },

  UI.FieldGroup #Risk: {
    Data: [
      { Value: unrealizedPL, Label: 'Unrealized P&L', Criticality: unrealizedPLCriticality },
      { Value: unrealizedPLPct, Label: 'P&L %' },
      { Value: varAmount95, Label: 'VaR 95%' },
      { Value: varAmount99, Label: 'VaR 99%' },
      { Value: volatility30d, Label: 'Volatility 30d' },
      { Value: riskLevel, Label: 'Risk Level', Criticality: riskLevelCriticality },
      { Value: riskScore, Label: 'Risk Score' }
    ]
  }
);

// ── Field-Level Annotations ──
annotate service.ExposurePositions with {
  portfolio @(
    Common.ValueList: {
      CollectionPath: 'Portfolios',
      Parameters: [
        { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: portfolio_ID, ValueListProperty: 'ID' },
        { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'name' }
      ]
    },
    Common.ValueListWithFixedValues: false,
    Common.Label: 'Portfolio'
  );
  positionType  @Common.Label: 'Position Type';
  foreignCcy    @Common.Label: 'Foreign Currency';
  riskLevel     @Common.Label: 'Risk Level';
  foreignAmount @Measures.ISOCurrency: foreignCcy;
  unrealizedPL  @Measures.ISOCurrency: baseCurrency;
  varAmount95   @Measures.ISOCurrency: baseCurrency;
  varAmount99   @Measures.ISOCurrency: baseCurrency;

  // ID auto-generated — prevent UUID popup on Create
  ID                   @Core.Computed;

  // Computed fields — read-only, hidden on create
  pythSymbol           @Core.Computed;
  feedId               @Core.Computed;
  bookingRate          @Core.Computed;
  currentRate          @Core.Computed;
  currentRateTs        @Core.Computed;
  confidenceInterval   @Core.Computed;
  unrealizedPL         @Core.Computed;
  unrealizedPLPct      @Core.Computed;
  varAmount95          @Core.Computed;
  varAmount99          @Core.Computed;
  volatility30d        @Core.Computed;
  riskLevel            @Core.Computed;
  riskScore            @Core.Computed;
  marketSession        @Core.Computed;
  publisherCount       @Core.Computed;
  feedUpdateTimestamp   @Core.Computed;
  bestBidPrice         @Core.Computed;
  bestAskPrice         @Core.Computed;
  bookingRateSource    @Core.Computed;
};

// ── Alerts sub-table on Object Page ──
annotate service.PositionAlerts with @(
  UI.LineItem #alerts: [
    { Value: firedAt, Label: 'Fired At', ![@UI.Importance]: #High },
    { Value: status, Label: 'Status', Criticality: statusCriticality, ![@UI.Importance]: #High },
    { Value: metricValue, Label: 'Value' },
    { Value: thresholdValue, Label: 'Threshold' },
    { Value: hedgeSuggestion, Label: 'Hedge Suggestion' }
  ]
);

// ── Audit log sub-table on Object Page ──
annotate service.OraclePriceLogs with @(
  UI.LineItem #auditLog: [
    { Value: requestedAt, Label: 'Requested At', ![@UI.Importance]: #High },
    { Value: callType, Label: 'Call Type', ![@UI.Importance]: #High },
    { Value: pythSymbol, Label: 'Symbol' },
    { Value: price, Label: 'Price' },
    { Value: confidence, Label: 'Confidence' },
    { Value: publisherCount, Label: 'Publishers' }
  ]
);
