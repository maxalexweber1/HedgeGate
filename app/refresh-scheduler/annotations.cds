using TreasuryService as service from '../../srv/treasury-service';

// ──────────────────────────────────────────
// Refresh Scheduler — Auto-Refresh Management
// ──────────────────────────────────────────

annotate service.RefreshSchedules with @(
  UI.HeaderInfo: {
    TypeName: 'Refresh Schedule',
    TypeNamePlural: 'Refresh Schedules',
    Title: { Value: portfolio.name },
    Description: { Value: status }
  },

  UI.SelectionFields: [status, isActive, marketType],

  UI.LineItem: [
    { Value: portfolio.name, Label: 'Portfolio', ![@UI.Importance]: #High },
    { Value: intervalMinutes, Label: 'Interval (min)', ![@UI.Importance]: #High },
    { Value: isActive, Label: 'Active' },
    { Value: status, Label: 'Status', Criticality: statusCriticality, ![@UI.Importance]: #High },
    { Value: marketType, Label: 'Market Type' },
    { Value: lastRunAt, Label: 'Last Run' },
    { Value: nextRunAt, Label: 'Next Run' },
    { Value: runCount, Label: 'Run Count' },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.startSchedule',
      Label: 'Start'
    },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.stopSchedule',
      Label: 'Stop'
    }
  ],

  UI.HeaderFacets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#Status', Label: 'Status' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.DataPoint#RunCount', Label: 'Runs' }
  ],

  UI.DataPoint #Status: {
    Value: status,
    Title: 'Schedule Status',
    Criticality: statusCriticality
  },
  UI.DataPoint #RunCount: {
    Value: runCount,
    Title: 'Total Runs'
  },

  UI.Facets: [
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#ScheduleConfig', Label: 'Configuration' },
    { $Type: 'UI.ReferenceFacet', Target: '@UI.FieldGroup#RunHistory', Label: 'Run History' }
  ],

  UI.Identification: [
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.startSchedule',
      Label: 'Start Schedule'
    },
    {
      $Type: 'UI.DataFieldForAction',
      Action: 'TreasuryService.stopSchedule',
      Label: 'Stop Schedule'
    }
  ],

  UI.FieldGroup #ScheduleConfig: {
    Data: [
      { Value: portfolio_ID, Label: 'Portfolio' },
      { Value: intervalMinutes, Label: 'Interval (minutes)' },
      { Value: isActive, Label: 'Active' },
      { Value: marketHoursOnly, Label: 'Market Hours Only' },
      { Value: marketType, Label: 'Market Type' }
    ]
  },

  UI.FieldGroup #RunHistory: {
    Data: [
      { Value: status, Label: 'Status', Criticality: statusCriticality },
      { Value: lastRunAt, Label: 'Last Run' },
      { Value: nextRunAt, Label: 'Next Run' },
      { Value: lastRunStatus, Label: 'Last Run Status' },
      { Value: runCount, Label: 'Total Runs' },
      { Value: errorMessage, Label: 'Last Error' }
    ]
  }
);

annotate service.RefreshSchedules with {
  portfolio @(
    Common.ValueList: {
      CollectionPath: 'Portfolios',
      Parameters: [
        { $Type: 'Common.ValueListParameterInOut', LocalDataProperty: portfolio_ID, ValueListProperty: 'ID' },
        { $Type: 'Common.ValueListParameterDisplayOnly', ValueListProperty: 'name' }
      ]
    },
    Common.Label: 'Portfolio'
  );
  status     @Common.Label: 'Status';
  isActive   @Common.Label: 'Active';
  marketType @Common.Label: 'Market Type';
};

// ── Schedules sub-table on Portfolios ──
annotate service.RefreshSchedules with @(
  UI.LineItem #schedules: [
    { Value: intervalMinutes, Label: 'Interval (min)' },
    { Value: status, Label: 'Status', Criticality: statusCriticality },
    { Value: marketType, Label: 'Market' },
    { Value: lastRunAt, Label: 'Last Run' },
    { Value: runCount, Label: 'Runs' }
  ]
);
