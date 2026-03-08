using TreasuryService as service from '../../srv/treasury-service';

// ──────────────────────────────────────────
// Position Alerts — Main Entity
// ──────────────────────────────────────────
annotate service.PositionAlerts with @(
  UI.HeaderInfo: {
    TypeName: 'Position Alert',
    TypeNamePlural: 'Position Alerts',
    Title: { Value: status },
    Description: { Value: hedgeSuggestion }
  },

  UI.SelectionFields: [
    status
  ],

  UI.LineItem: [
    { Value: firedAt, Label: 'Fired At', ![@UI.Importance]: #High },
    {
      Value: status, Label: 'Status',
      Criticality: statusCriticality,
      ![@UI.Importance]: #High
    },
    { Value: metricValue, Label: 'Metric Value', ![@UI.Importance]: #High },
    { Value: thresholdValue, Label: 'Threshold' },
    { Value: pythPriceUsed, Label: 'Oracle Price' },
    { Value: pythPriceTs, Label: 'Price Timestamp' },
    { Value: hedgeSuggestion, Label: 'Hedge Suggestion' }
  ],

  // ── Object Page Header KPIs ──
  UI.HeaderFacets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Status', Label: 'Status' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#MetricValue', Label: 'Metric Value' }
  ],

  UI.DataPoint #Status: {
    Value: status,
    Title: 'Status',
    Criticality: statusCriticality
  },
  UI.DataPoint #MetricValue: {
    Value: metricValue,
    Title: 'Metric Value'
  },

  // ── Object Page Sections ──
  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#AlertDetails', Label: 'Alert Details' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#OracleData', Label: 'Oracle Data' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#HedgeSuggestion', Label: 'Hedge Suggestion' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#LinkedRule', Label: 'Alert Rule' }
  ],

  UI.FieldGroup #AlertDetails: {
    Data: [
      { Value: firedAt, Label: 'Fired At' },
      { Value: status, Label: 'Status', Criticality: statusCriticality },
      { Value: metricValue, Label: 'Metric Value' },
      { Value: thresholdValue, Label: 'Threshold' },
      { Value: position.positionRef, Label: 'Position Reference' }
    ]
  },

  UI.FieldGroup #OracleData: {
    Data: [
      { Value: pythPriceUsed, Label: 'Price Used' },
      { Value: pythPriceTs, Label: 'Price Timestamp' }
    ]
  },

  UI.FieldGroup #HedgeSuggestion: {
    Data: [
      { Value: hedgeSuggestion, Label: 'Suggestion' }
    ]
  },

  UI.FieldGroup #LinkedRule: {
    Data: [
      { Value: rule.name, Label: 'Rule Name' },
      { Value: rule.metric, Label: 'Metric' },
      { Value: rule.threshold, Label: 'Threshold' },
      { Value: rule.direction, Label: 'Direction' },
      { Value: rule.action, Label: 'Action' }
    ]
  }
);

annotate service.PositionAlerts with {
  status @Common.Label: 'Status';
};

// ──────────────────────────────────────────
// Alert Rules — Admin View
// ──────────────────────────────────────────
annotate service.AlertRules with @(
  UI.HeaderInfo: {
    TypeName: 'Alert Rule',
    TypeNamePlural: 'Alert Rules',
    Title: { Value: name },
    Description: { Value: description }
  },

  UI.SelectionFields: [
    metric, isActive
  ],

  UI.LineItem: [
    { Value: name, Label: 'Rule Name', ![@UI.Importance]: #High },
    { Value: metric, Label: 'Metric', ![@UI.Importance]: #High },
    { Value: threshold, Label: 'Threshold' },
    { Value: direction, Label: 'Direction' },
    { Value: ccyPair, Label: 'Currency Pair' },
    { Value: action, Label: 'Action' },
    { Value: isActive, Label: 'Active', ![@UI.Importance]: #High }
  ],

  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#RuleConfig', Label: 'Configuration' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#RuleAction', Label: 'Action' }
  ],

  UI.FieldGroup #RuleConfig: {
    Data: [
      { Value: name, Label: 'Name' },
      { Value: description, Label: 'Description' },
      { Value: metric, Label: 'Metric' },
      { Value: threshold, Label: 'Threshold' },
      { Value: direction, Label: 'Direction' },
      { Value: ccyPair, Label: 'Currency Pair' },
      { Value: isActive, Label: 'Active' }
    ]
  },

  UI.FieldGroup #RuleAction: {
    Data: [
      { Value: action, Label: 'Action Type' },
      { Value: notifyEmail, Label: 'Notify Email' }
    ]
  }
);

annotate service.AlertRules with {
  metric    @Common.Label: 'Metric';
  isActive  @Common.Label: 'Active';
};
