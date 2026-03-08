using TreasuryService as service from '../../srv/treasury-service';

// ──────────────────────────────────────────
// Portfolios — Main Entity
// ──────────────────────────────────────────
annotate service.Portfolios with @odata.draft.enabled;

annotate service.Portfolios with @(
  UI.HeaderInfo: {
    TypeName: 'Portfolio',
    TypeNamePlural: 'Portfolios',
    Title: { Value: name },
    Description: { Value: description }
  },

  UI.SelectionFields: [
    baseCurrency, refreshStatus
  ],

  UI.LineItem: [
    { Value: name, Label: 'Name', ![@UI.Importance]: #High },
    { Value: baseCurrency, Label: 'Base Currency' },
    { Value: totalExposure, Label: 'Total Exposure', ![@UI.Importance]: #High },
    { Value: portfolioVaR95, Label: 'VaR 95%', ![@UI.Importance]: #High },
    { Value: portfolioVaR99, Label: 'VaR 99%' },
    { Value: refreshStatus, Label: 'Status' },
    { Value: lastRefreshed, Label: 'Last Refreshed' },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.refreshPortfolio',
      Label: 'Refresh',
      ![@UI.Importance]: #High
    }
  ],

  // ── Object Page Header KPIs ──
  UI.HeaderFacets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Exposure', Label: 'Exposure' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#VaR95', Label: 'VaR 95%' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#VaR99', Label: 'VaR 99%' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Status', Label: 'Status' }
  ],

  UI.DataPoint #Exposure: {
    Value: totalExposure,
    Title: 'Total Exposure'
  },
  UI.DataPoint #VaR95: {
    Value: portfolioVaR95,
    Title: 'VaR 95%'
  },
  UI.DataPoint #VaR99: {
    Value: portfolioVaR99,
    Title: 'VaR 99%'
  },
  UI.DataPoint #Status: {
    Value: refreshStatus,
    Title: 'Refresh Status'
  },

  // ── Object Page Sections ──
  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#Overview', Label: 'Overview' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#AggregateRisk', Label: 'Aggregate Risk' },
    { $Type: 'UI.ReferenceFacet', Target: 'positions/@UI.LineItem', Label: 'Positions' },
    { $Type: 'UI.ReferenceFacet', Target: 'schedules/@UI.LineItem', Label: 'Schedules' }
  ],

  UI.Identification: [
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.refreshPortfolio',
      Label: 'Refresh Portfolio'
    },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.computeCorrelations',
      Label: 'Compute Correlations'
    },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.simulateScenario',
      Label: 'Simulate Scenario'
    }
  ],

  UI.FieldGroup #Overview: {
    Data: [
      { Value: name, Label: 'Name' },
      { Value: description, Label: 'Description' },
      { Value: baseCurrency, Label: 'Base Currency' },
      { Value: refreshStatus, Label: 'Refresh Status' },
      { Value: lastRefreshed, Label: 'Last Refreshed' }
    ]
  },

  UI.FieldGroup #AggregateRisk: {
    Data: [
      { Value: totalExposure, Label: 'Total Exposure' },
      { Value: portfolioVaR95, Label: 'Portfolio VaR 95%' },
      { Value: portfolioVaR99, Label: 'Portfolio VaR 99%' }
    ]
  }
);

annotate service.Portfolios with {
  baseCurrency   @Common.Label: 'Base Currency';
  refreshStatus  @Common.Label: 'Refresh Status';
  totalExposure  @Measures.ISOCurrency: baseCurrency;
  portfolioVaR95 @Measures.ISOCurrency: baseCurrency;
  portfolioVaR99 @Measures.ISOCurrency: baseCurrency;
};

// ── Value Help + SideEffects: Scenario dropdown on simulateScenario action ──
annotate service.Portfolios actions {
  simulateScenario @(
    Common.SideEffects: {
      TargetProperties: ['_it/totalExposure', '_it/portfolioVaR95', '_it/portfolioVaR99']
    }
  )(
    scenarioId @(
      Common.Label: 'Scenario',
      Common.ValueList: {
        CollectionPath: 'ScenarioDefinitions',
        Parameters: [
          { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: scenarioId, ValueListProperty: 'ID' },
          { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'name' },
          { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'description' }
        ]
      },
      Common.ValueListWithFixedValues: true
    )
  );
};

// ── Positions sub-table on Portfolio Object Page ──
annotate service.ExposurePositions with @(
  UI.LineItem #portfolioPositions: [
    { Value: positionRef, Label: 'Reference', ![@UI.Importance]: #High },
    { Value: positionType, Label: 'Type' },
    { Value: foreignCcy, Label: 'Currency' },
    { Value: foreignAmount, Label: 'Amount', ![@UI.Importance]: #High },
    { Value: currentRate, Label: 'Current Rate' },
    {
      Value: unrealizedPL, Label: 'P&L',
      Criticality: unrealizedPLCriticality,
      ![@UI.Importance]: #High
    },
    {
      Value: riskLevel, Label: 'Risk',
      Criticality: riskLevelCriticality
    }
  ]
);
