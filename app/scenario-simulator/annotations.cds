using TreasuryService as service from '../../srv/treasury-service';

// ──────────────────────────────────────────
// Scenario Simulator — What-If Stress Testing
// ──────────────────────────────────────────

annotate service.ScenarioDefinitions with @odata.draft.enabled;

annotate service.ScenarioDefinitions with @(
  UI.HeaderInfo: {
    TypeName: 'Scenario',
    TypeNamePlural: 'Scenarios',
    Title: { Value: name },
    Description: { Value: description }
  },

  UI.SelectionFields: [isPreset],

  UI.LineItem: [
    { Value: name, Label: 'Scenario Name', ![@UI.Importance]: #High },
    { Value: description, Label: 'Description' },
    { Value: isPreset, Label: 'Preset', ![@UI.Importance]: #High },
    { Value: correlationOverride, Label: 'Correlation Override' }
  ],

  UI.HeaderFacets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Preset', Label: 'Preset' }
  ],

  UI.DataPoint #Preset: {
    Value: isPreset,
    Title: 'Is Preset'
  },

  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#Config', Label: 'Configuration' },
    { $Type: 'UI.ReferenceFacet', Target: 'results/@UI.LineItem', Label: 'Simulation Results' }
  ],

  UI.Identification: [
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.runSimulation',
      Label: 'Run Simulation'
    }
  ],

  UI.FieldGroup #Config: {
    Data: [
      { Value: name, Label: 'Name' },
      { Value: description, Label: 'Description' },
      { Value: isPreset, Label: 'Preset' },
      { Value: rateShocksJson, Label: 'Rate Shocks (JSON)' },
      { Value: correlationOverride, Label: 'Correlation Override' }
    ]
  }
);

// ── SideEffects: Refresh results table after runSimulation ──
annotate service.ScenarioDefinitions with @(
  Common.SideEffects #afterRun: {
    SourceActions: ['TreasuryService.runSimulation'],
    TargetEntities: [results]
  }
);

// ── Value Help: Portfolio dropdown on runSimulation action ──
annotate service.ScenarioDefinitions actions {
  runSimulation(
    portfolioId @(
      Common.Label: 'Portfolio',
      Common.ValueList: {
        CollectionPath: 'Portfolios',
        Parameters: [
          { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: portfolioId, ValueListProperty: 'ID' },
          { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'name' },
          { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'baseCurrency' }
        ]
      },
      Common.ValueListWithFixedValues: true
    )
  );
};

annotate service.ScenarioResults with @(
  UI.LineItem: [
    { Value: portfolio.name, Label: 'Portfolio', ![@UI.Importance]: #High },
    { Value: position.positionRef, Label: 'Position', ![@UI.Importance]: #High },
    { Value: shockPct, Label: 'Shock %' },
    { Value: baseRate, Label: 'Base Rate' },
    { Value: shockedRate, Label: 'Shocked Rate' },
    { Value: basePL, Label: 'Base P&L' },
    { Value: simulatedPL, Label: 'Simulated P&L', ![@UI.Importance]: #High },
    { Value: plDelta, Label: 'P&L Delta', ![@UI.Importance]: #High },
    { Value: simulatedVaR95, Label: 'Simulated VaR 95%' },
    { Value: simulatedAt, Label: 'Simulated At' }
  ]
);
