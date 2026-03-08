import {
  covariance,
  covarianceMatrix,
  logReturns,
  matrixMultiply,
  matrixVectorMultiply,
  mean,
  pearsonCorrelation,
  portfolioVariance,
  scaleByExponent,
  stddev,
  valueAtRisk,
  variance,
  vectorDot,
  zScore,
} from "../srv/lib/finance-math";

describe("finance-math utilities", () => {
  describe("scaleByExponent", () => {
    it("scales positive values with negative exponent", () => {
      expect(scaleByExponent(109420, -5)).toBeCloseTo(1.0942, 10);
    });

    it("scales crypto-like values with exponent -8", () => {
      expect(scaleByExponent(11223872331053, -8)).toBeCloseTo(
        112238.72331053,
        8,
      );
    });
  });

  describe("mean", () => {
    it("computes the arithmetic mean", () => {
      expect(mean([1, 2, 3, 4])).toBe(2.5);
    });

    it("throws for empty arrays", () => {
      expect(() => mean([])).toThrow("mean requires at least one value");
    });
  });

  describe("variance and stddev", () => {
    it("computes sample variance", () => {
      expect(variance([1, 2, 3, 4], true)).toBeCloseTo(1.6666666667, 10);
    });

    it("computes population variance", () => {
      expect(variance([1, 2, 3, 4], false)).toBeCloseTo(1.25, 10);
    });

    it("computes sample standard deviation", () => {
      expect(stddev([1, 2, 3, 4], true)).toBeCloseTo(1.2909944487, 10);
    });

    it("computes population standard deviation", () => {
      expect(stddev([1, 2, 3, 4], false)).toBeCloseTo(1.1180339887, 10);
    });

    it("throws for sample variance with less than two values", () => {
      expect(() => variance([42], true)).toThrow(
        "sample variance requires at least two values",
      );
    });
  });

  describe("logReturns", () => {
    it("computes log returns from close prices", () => {
      const result = logReturns([100, 102, 101]);

      expect(result).toHaveLength(2);
      expect(result[0]).toBeCloseTo(Math.log(102 / 100), 12);
      expect(result[1]).toBeCloseTo(Math.log(101 / 102), 12);
    });

    it("returns an empty array for less than two prices", () => {
      expect(logReturns([100])).toEqual([]);
    });

    it("throws when any close price is not greater than zero", () => {
      expect(() => logReturns([100, 0, 101])).toThrow(
        "logReturns requires all close prices to be greater than zero",
      );
    });
  });

  describe("covariance", () => {
    it("computes sample covariance", () => {
      expect(covariance([1, 2, 3], [2, 4, 6], true)).toBeCloseTo(2, 10);
    });

    it("computes population covariance", () => {
      expect(covariance([1, 2, 3], [2, 4, 6], false)).toBeCloseTo(
        1.3333333333,
        10,
      );
    });

    it("throws for arrays of unequal length", () => {
      expect(() => covariance([1, 2], [1], true)).toThrow(
        "covariance requires arrays of equal length",
      );
    });
  });

  describe("pearsonCorrelation", () => {
    it("returns 1 for perfectly correlated data", () => {
      expect(pearsonCorrelation([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 12);
    });

    it("returns -1 for perfectly anti-correlated data", () => {
      expect(pearsonCorrelation([1, 2, 3], [6, 4, 2])).toBeCloseTo(-1, 12);
    });

    it("returns 0 when one series has zero variance", () => {
      expect(pearsonCorrelation([5, 5, 5], [1, 2, 3])).toBe(0);
    });

    it("throws for arrays shorter than two values", () => {
      expect(() => pearsonCorrelation([1], [1])).toThrow(
        "pearsonCorrelation requires at least two values",
      );
    });
  });

  describe("covarianceMatrix", () => {
    it("builds a square covariance matrix", () => {
      const matrix = covarianceMatrix(
        [
          [0.01, 0.02, 0.03],
          [0.02, 0.04, 0.06],
        ],
        true,
      );

      expect(matrix).toHaveLength(2);
      expect(matrix[0]).toHaveLength(2);
      expect(matrix[0]![0]).toBeCloseTo(0.0001, 12);
      expect(matrix[0]![1]).toBeCloseTo(0.0002, 12);
      expect(matrix[1]![0]).toBeCloseTo(0.0002, 12);
      expect(matrix[1]![1]).toBeCloseTo(0.0004, 12);
    });

    it("throws when series lengths differ", () => {
      expect(() => covarianceMatrix([[0.01, 0.02], [0.03]])).toThrow(
        "covarianceMatrix requires all series to have equal length",
      );
    });
  });

  describe("matrix and vector operations", () => {
    it("multiplies matrices correctly", () => {
      const result = matrixMultiply(
        [
          [1, 2],
          [3, 4],
        ],
        [
          [5, 6],
          [7, 8],
        ],
      );

      expect(result).toEqual([
        [19, 22],
        [43, 50],
      ]);
    });

    it("multiplies matrix and vector correctly", () => {
      const result = matrixVectorMultiply(
        [
          [1, 2],
          [3, 4],
        ],
        [5, 6],
      );

      expect(result).toEqual([17, 39]);
    });

    it("computes vector dot product", () => {
      expect(vectorDot([1, 2, 3], [4, 5, 6])).toBe(32);
    });

    it("throws on matrix multiplication dimension mismatch", () => {
      expect(() =>
        matrixMultiply(
          [
            [1, 2, 3],
            [4, 5, 6],
          ],
          [
            [1, 2],
            [3, 4],
          ],
        ),
      ).toThrow("matrixMultiply dimension mismatch");
    });

    it("throws on matrix-vector dimension mismatch", () => {
      expect(() =>
        matrixVectorMultiply(
          [
            [1, 2],
            [3, 4],
          ],
          [1, 2, 3],
        ),
      ).toThrow("matrixVectorMultiply dimension mismatch");
    });

    it("throws on vector dot dimension mismatch", () => {
      expect(() => vectorDot([1, 2], [1])).toThrow(
        "vectorDot requires vectors of equal length",
      );
    });
  });

  describe("portfolioVariance", () => {
    it("computes portfolio variance from weights and covariance matrix", () => {
      const weights = [0.6, 0.4];
      const covarianceInput = [
        [0.04, 0.01],
        [0.01, 0.09],
      ];

      expect(portfolioVariance(weights, covarianceInput)).toBeCloseTo(
        0.0336,
        12,
      );
    });

    it("throws when matrix size does not match weights", () => {
      expect(() => portfolioVariance([0.5, 0.5], [[0.04]])).toThrow(
        "portfolioVariance requires covariance matrix size to match weights length",
      );
    });
  });

  describe("zScore", () => {
    it("returns the 95% z-score", () => {
      expect(zScore(0.95)).toBeCloseTo(1.645, 12);
    });

    it("returns the 99% z-score", () => {
      expect(zScore(0.99)).toBeCloseTo(2.326, 12);
    });

    it("throws for unsupported confidence levels", () => {
      expect(() => zScore(0.9)).toThrow(
        "Unsupported confidence level. Supported values are 0.95 and 0.99",
      );
    });
  });

  describe("valueAtRisk", () => {
    it("computes VaR at 95%", () => {
      expect(valueAtRisk(1_000_000, 0.02, 0.95)).toBeCloseTo(32900, 10);
    });

    it("computes VaR at 99%", () => {
      expect(valueAtRisk(1_000_000, 0.02, 0.99)).toBeCloseTo(46520, 10);
    });

    it("uses absolute notional", () => {
      expect(valueAtRisk(-1_000_000, 0.02, 0.95)).toBeCloseTo(32900, 10);
    });

    it("throws when volatility is negative", () => {
      expect(() => valueAtRisk(1_000_000, -0.01, 0.95)).toThrow(
        "volatility must be non-negative",
      );
    });
  });
});
