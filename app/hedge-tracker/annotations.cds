using TreasuryService as service from '../../srv/treasury-service';

// ──────────────────────────────────────────
// Hedge Tracker — IFRS 9 Hedge Effectiveness
// ──────────────────────────────────────────

annotate service.HedgePositions with @(
  UI.HeaderInfo: {
    TypeName: 'Hedge Position',
    TypeNamePlural: 'Hedge Positions',
    Title: { Value: hedgeSymbol },
    Description: { Value: instrument }
  },

  UI.SelectionFields: [instrument, status, hedgeCurrency],

  UI.LineItem: [
    { Value: hedgeSymbol, Label: 'Symbol', ![@UI.Importance]: #High },
    { Value: instrument, Label: 'Instrument', ![@UI.Importance]: #High },
    { Value: notionalAmount, Label: 'Notional', ![@UI.Importance]: #High },
    { Value: hedgeCurrency, Label: 'Currency' },
    { Value: entryRate, Label: 'Entry Rate' },
    { Value: currentRate, Label: 'Current Rate' },
    {
      Value: effectivenessRatio, Label: 'Effectiveness',
      Criticality: effectivenessCriticality,
      ![@UI.Importance]: #High
    },
    { Value: status, Label: 'Status' },
    { Value: unrealizedPL, Label: 'Unrealized P&L' },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.measureEffectiveness',
      Label: 'Measure Effectiveness'
    }
  ],

  UI.HeaderFacets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Effectiveness', Label: 'Effectiveness' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#PL', Label: 'P&L' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Status', Label: 'Status' }
  ],

  UI.DataPoint #Effectiveness: {
    Value: effectivenessRatio,
    Title: 'Hedge Effectiveness',
    Criticality: effectivenessCriticality
  },
  UI.DataPoint #PL: {
    Value: unrealizedPL,
    Title: 'Unrealized P&L'
  },
  UI.DataPoint #Status: {
    Value: status,
    Title: 'Status'
  },

  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#HedgeDetails', Label: 'Hedge Details' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#Effectiveness', Label: 'Effectiveness' },
    { $Type: 'UI.ReferenceFacet', Target: 'effectivenessLogs/@UI.LineItem', Label: 'Effectiveness History' }
  ],

  UI.Identification: [
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.measureEffectiveness',
      Label: 'Measure Effectiveness'
    }
  ],

  UI.FieldGroup #HedgeDetails: {
    Data: [
      { Value: hedgeSymbol, Label: 'Hedge Symbol' },
      { Value: instrument, Label: 'Instrument' },
      { Value: status, Label: 'Status' },
      { Value: notionalAmount, Label: 'Notional' },
      { Value: hedgeCurrency, Label: 'Currency' },
      { Value: entryRate, Label: 'Entry Rate' },
      { Value: currentRate, Label: 'Current Rate' },
      { Value: hedgeRatio, Label: 'Hedge Ratio' },
      { Value: entryDate, Label: 'Entry Date' },
      { Value: maturityDate, Label: 'Maturity Date' },
      { Value: unrealizedPL, Label: 'Unrealized P&L' }
    ]
  },

  UI.FieldGroup #Effectiveness: {
    Data: [
      { Value: effectivenessRatio, Label: 'Effectiveness Ratio', Criticality: effectivenessCriticality },
      { Value: isHighlyEffective, Label: 'Highly Effective (IFRS 9)' }
    ]
  }
);

annotate service.HedgePositions with {
  instrument          @Common.Label: 'Instrument';
  status              @Common.Label: 'Status';
  hedgeCurrency       @Common.Label: 'Currency';
  notionalAmount      @Measures.ISOCurrency: hedgeCurrency;
  unrealizedPL        @Measures.ISOCurrency: hedgeCurrency;
};

annotate service.HedgeEffectivenessLogs with @(
  UI.LineItem: [
    { Value: measuredAt, Label: 'Measured At', ![@UI.Importance]: #High },
    { Value: method, Label: 'Method' },
    { Value: hedgePLDelta, Label: 'Hedge P&L Delta' },
    { Value: exposurePLDelta, Label: 'Exposure P&L Delta' },
    { Value: effectivenessRatio, Label: 'Ratio', ![@UI.Importance]: #High },
    { Value: isHighlyEffective, Label: 'Effective', ![@UI.Importance]: #High }
  ]
);

// ── Hedges sub-table on ExposurePositions ──
annotate service.HedgePositions with @(
  UI.LineItem #hedges: [
    { Value: hedgeSymbol, Label: 'Symbol', ![@UI.Importance]: #High },
    { Value: instrument, Label: 'Instrument' },
    { Value: notionalAmount, Label: 'Notional', ![@UI.Importance]: #High },
    { Value: effectivenessRatio, Label: 'Effectiveness', Criticality: effectivenessCriticality },
    { Value: status, Label: 'Status' },
    { Value: unrealizedPL, Label: 'P&L' }
  ]
);
