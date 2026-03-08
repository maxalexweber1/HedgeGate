using TreasuryService as service from '../../srv/treasury-service';

// ──────────────────────────────────────────
// Treasury Dashboard — Analytical Annotations
// ──────────────────────────────────────────

annotate service.ExposurePositions with @(
  // ── Chart: Exposure by Currency (Bar) ──
  UI.Chart #ExposureByCurrency: {
    Title: 'Exposure by Currency',
    ChartType: #Bar,
    Dimensions: [foreignCcy],
    DimensionAttributes: [{
      Dimension: foreignCcy,
      Role: #Category
    }],
    Measures: [foreignAmount],
    MeasureAttributes: [{
      Measure: foreignAmount,
      Role: #Axis1
    }]
  },

  // ── Chart: P&L Distribution (Column) ──
  UI.Chart #PLDistribution: {
    Title: 'P&L Distribution',
    ChartType: #Column,
    Dimensions: [positionRef],
    DimensionAttributes: [{
      Dimension: positionRef,
      Role: #Category
    }],
    Measures: [unrealizedPL],
    MeasureAttributes: [{
      Measure: unrealizedPL,
      Role: #Axis1
    }]
  },

  // ── Chart: Risk Level Distribution (Donut) ──
  UI.Chart #RiskDistribution: {
    Title: 'Risk Level Distribution',
    ChartType: #Donut,
    Dimensions: [riskLevel],
    DimensionAttributes: [{
      Dimension: riskLevel,
      Role: #Category
    }],
    Measures: [foreignAmount],
    MeasureAttributes: [{
      Measure: foreignAmount,
      Role: #Axis1
    }]
  },

  // ── Chart: VaR Comparison (Column) ──
  UI.Chart #VaRComparison: {
    Title: 'VaR Comparison by Position',
    ChartType: #Column,
    Dimensions: [positionRef],
    DimensionAttributes: [{
      Dimension: positionRef,
      Role: #Category
    }],
    Measures: [varAmount95],
    MeasureAttributes: [{
      Measure: varAmount95,
      Role: #Axis1
    }]
  },

  // ── Presentation Variant for Dashboard ──
  UI.PresentationVariant #Dashboard: {
    Text: 'Treasury Dashboard View',
    Visualizations: ['@UI.Chart#ExposureByCurrency', '@UI.LineItem'],
    SortOrder: [{ Property: foreignAmount, Descending: true }]
  }
);
