import cds from "@sap/cds";

export type AlertMetric =
  | "VAR_BREACH"
  | "PL_PCT_THRESHOLD"
  | "RATE_SPIKE"
  | "VOLATILITY_SURGE"
  | "CORRELATION_BREAK"
  | string;

export type AlertStatus =
  | "OPEN"
  | "ACKNOWLEDGED"
  | "RESOLVED"
  | "DISMISSED"
  | string;

export interface AlertRule {
  ID: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  metric: AlertMetric;
  threshold: number;
  direction?: "ABOVE" | "BELOW" | "EITHER" | string | null;
  ccyPair?: string | null;
  action?: "LOG" | "CREATE_ALERT" | "NOTIFY" | "SUGGEST_HEDGE" | string | null;
  notifyEmail?: string | null;
}

export interface ExposurePositionLike {
  ID: string;
  portfolio_ID?: string | null;
  pythSymbol?: string | null;
  currentRate?: number | null;
  currentRateTs?: string | Date | null;
  unrealizedPLPct?: number | null;
  varAmount95?: number | null;
  volatility30d?: number | null;
  riskLevel?: string | null;
}

export interface PositionAlertPayload {
  position_ID: string;
  rule_ID: string;
  metric: AlertMetric;
  firedAt: string;
  metricValue?: number | null;
  thresholdValue?: number | null;
  pythPriceUsed?: number | null;
  pythPriceTs?: string | null;
  hedgeSuggestion?: string | null;
  status: AlertStatus;
}

export interface AlertEvaluationResult {
  rule: AlertRule;
  fired: boolean;
  metricValue?: number;
  payload?: PositionAlertPayload;
}

export class AlertManager {
  async loadRules(tx: cds.Service | cds.Transaction): Promise<AlertRule[]> {
    const rows = await tx.run(
      cds.ql.SELECT.from("treasury.oracle.AlertRules").where({
        isActive: true,
      }),
    );

    return (rows as AlertRule[]).map((row) => ({
      ...row,
      threshold: Number(row.threshold),
    }));
  }

  async evaluate(
    position: ExposurePositionLike,
    tx: cds.Service | cds.Transaction,
  ): Promise<AlertEvaluationResult[]> {
    const rules = await this.loadRules(tx);
    const results = rules.map((rule) => this.evaluateRule(position, rule));
    return results.filter((result) => result.fired);
  }

  async createAlerts(
    position: ExposurePositionLike,
    tx: cds.Service | cds.Transaction,
  ): Promise<PositionAlertPayload[]> {
    const evaluations = await this.evaluate(position, tx);
    const payloads = evaluations
      .map((evaluation) => evaluation.payload)
      .filter((payload): payload is PositionAlertPayload => Boolean(payload));

    if (payloads.length === 0) {
      return [];
    }

    await tx.run(
      cds.ql.INSERT.into("treasury.oracle.PositionAlerts").entries(payloads),
    );

    return payloads;
  }

  evaluateRule(
    position: ExposurePositionLike,
    rule: AlertRule,
  ): AlertEvaluationResult {
    switch (rule.metric) {
      case "VAR_BREACH":
        return this.checkVarBreach(position, rule);
      case "PL_PCT_THRESHOLD":
        return this.checkPlPctThreshold(position, rule);
      case "RATE_SPIKE":
        return this.checkRateSpike(position, rule);
      case "VOLATILITY_SURGE":
        return this.checkVolatilitySurge(position, rule);
      case "CORRELATION_BREAK":
        return this.checkCorrelationBreak(position, rule);
      default:
        return { rule, fired: false };
    }
  }

  private checkVarBreach(
    position: ExposurePositionLike,
    rule: AlertRule,
  ): AlertEvaluationResult {
    const metricValue = this.asNumber(position.varAmount95);
    return this.buildResult(position, rule, metricValue);
  }

  private checkPlPctThreshold(
    position: ExposurePositionLike,
    rule: AlertRule,
  ): AlertEvaluationResult {
    const metricValue = this.asNumber(position.unrealizedPLPct);
    return this.buildResult(position, rule, metricValue);
  }

  private checkRateSpike(
    position: ExposurePositionLike,
    rule: AlertRule,
  ): AlertEvaluationResult {
    const metricValue = this.asNumber(position.currentRate);
    return this.buildResult(position, rule, metricValue);
  }

  private checkVolatilitySurge(
    position: ExposurePositionLike,
    rule: AlertRule,
  ): AlertEvaluationResult {
    const metricValue = this.asNumber(position.volatility30d);
    return this.buildResult(position, rule, metricValue);
  }

  private checkCorrelationBreak(
    position: ExposurePositionLike,
    rule: AlertRule,
  ): AlertEvaluationResult {
    void position;
    void rule;
    return { rule, fired: false };
  }

  private buildResult(
    position: ExposurePositionLike,
    rule: AlertRule,
    metricValue?: number,
  ): AlertEvaluationResult {
    if (metricValue === undefined) {
      return { rule, fired: false };
    }

    const fired = this.matchesThreshold(
      metricValue,
      rule.threshold,
      rule.direction ?? "ABOVE",
    );

    if (!fired) {
      return { rule, fired: false, metricValue };
    }

    return {
      rule,
      fired: true,
      metricValue,
      payload: {
        position_ID: position.ID,
        rule_ID: rule.ID,
        metric: rule.metric,
        firedAt: new Date().toISOString(),
        metricValue,
        thresholdValue: rule.threshold,
        pythPriceUsed: this.asNullableNumber(position.currentRate),
        pythPriceTs: this.toIsoOrNull(position.currentRateTs),
        hedgeSuggestion: null,
        status: "OPEN",
      },
    };
  }

  private matchesThreshold(
    metricValue: number,
    threshold: number,
    direction: string,
  ): boolean {
    switch (direction) {
      case "ABOVE":
        return metricValue > threshold;
      case "BELOW":
        return metricValue < threshold;
      case "EITHER":
        return Math.abs(metricValue) > Math.abs(threshold);
      default:
        return metricValue > threshold;
    }
  }

  private asNumber(value: unknown): number | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === "string") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : undefined;
    }

    return undefined;
  }

  private asNullableNumber(value: unknown): number | null {
    return this.asNumber(value) ?? null;
  }

  private toIsoOrNull(value: unknown): string | null {
    if (!value) {
      return null;
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    if (typeof value === "string") {
      const parsed = new Date(value);
      return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
    }

    return null;
  }
}

export default AlertManager;
