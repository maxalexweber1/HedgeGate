export function scaleByExponent(value: number, exponent: number): number {
  validateFiniteNumber(value, "value");
  validateFiniteNumber(exponent, "exponent");

  return value * Math.pow(10, exponent);
}

export function mean(values: number[]): number {
  const normalized = validateNumberArray(values, "values");

  if (normalized.length === 0) {
    throw new Error("mean requires at least one value");
  }

  return normalized.reduce((sum, value) => sum + value, 0) / normalized.length;
}

export function variance(values: number[], sample = true): number {
  const normalized = validateNumberArray(values, "values");

  if (normalized.length === 0) {
    throw new Error("variance requires at least one value");
  }

  if (sample && normalized.length < 2) {
    throw new Error("sample variance requires at least two values");
  }

  const avg = mean(normalized);
  const squaredDiffSum = normalized.reduce((sum, value) => {
    const diff = value - avg;
    return sum + diff * diff;
  }, 0);

  const divisor = sample ? normalized.length - 1 : normalized.length;
  return squaredDiffSum / divisor;
}

export function stddev(values: number[], sample = true): number {
  return Math.sqrt(variance(values, sample));
}

export function logReturns(closePrices: number[]): number[] {
  const normalized = validateNumberArray(closePrices, "closePrices");

  if (normalized.length < 2) {
    return [];
  }

  return normalized.slice(1).map((currentPrice, index) => {
    const previousPrice = normalized[index]!;

    if (previousPrice <= 0 || currentPrice <= 0) {
      throw new Error(
        "logReturns requires all close prices to be greater than zero",
      );
    }

    return Math.log(currentPrice / previousPrice);
  });
}

export function covariance(x: number[], y: number[], sample = true): number {
  const normalizedX = validateNumberArray(x, "x");
  const normalizedY = validateNumberArray(y, "y");

  if (normalizedX.length !== normalizedY.length) {
    throw new Error("covariance requires arrays of equal length");
  }

  if (normalizedX.length === 0) {
    throw new Error("covariance requires at least one value");
  }

  if (sample && normalizedX.length < 2) {
    throw new Error("sample covariance requires at least two values");
  }

  const meanX = mean(normalizedX);
  const meanY = mean(normalizedY);

  const sum = normalizedX.reduce((accumulator, valueX, index) => {
    return accumulator + (valueX - meanX) * (normalizedY[index]! - meanY);
  }, 0);

  const divisor = sample ? normalizedX.length - 1 : normalizedX.length;
  return sum / divisor;
}

export function pearsonCorrelation(x: number[], y: number[]): number {
  const normalizedX = validateNumberArray(x, "x");
  const normalizedY = validateNumberArray(y, "y");

  if (normalizedX.length !== normalizedY.length) {
    throw new Error("pearsonCorrelation requires arrays of equal length");
  }

  if (normalizedX.length < 2) {
    throw new Error("pearsonCorrelation requires at least two values");
  }

  const stddevX = stddev(normalizedX, true);
  const stddevY = stddev(normalizedY, true);

  if (stddevX === 0 || stddevY === 0) {
    return 0;
  }

  return covariance(normalizedX, normalizedY, true) / (stddevX * stddevY);
}

export function covarianceMatrix(
  returnSeries: number[][],
  sample = true,
): number[][] {
  const normalizedSeries = validateMatrix(returnSeries, "returnSeries");

  if (normalizedSeries.length === 0) {
    return [];
  }

  const expectedLength = normalizedSeries[0]!.length;
  if (expectedLength === 0) {
    throw new Error("covarianceMatrix requires non-empty series");
  }

  for (const series of normalizedSeries) {
    if (series.length !== expectedLength) {
      throw new Error(
        "covarianceMatrix requires all series to have equal length",
      );
    }
  }

  return normalizedSeries.map((seriesA) =>
    normalizedSeries.map((seriesB) => covariance(seriesA, seriesB, sample)),
  );
}

export function matrixMultiply(a: number[][], b: number[][]): number[][] {
  const matrixA = validateMatrix(a, "a");
  const matrixB = validateMatrix(b, "b");

  if (matrixA.length === 0 || matrixB.length === 0) {
    throw new Error("matrixMultiply requires non-empty matrices");
  }

  const columnsA = matrixA[0]!.length;
  const rowsB = matrixB.length;
  const columnsB = matrixB[0]!.length;

  if (columnsA === 0 || columnsB === 0) {
    throw new Error(
      "matrixMultiply requires matrices with at least one column",
    );
  }

  for (const row of matrixA) {
    if (row.length !== columnsA) {
      throw new Error("matrixMultiply requires matrix a to be rectangular");
    }
  }

  for (const row of matrixB) {
    if (row.length !== columnsB) {
      throw new Error("matrixMultiply requires matrix b to be rectangular");
    }
  }

  if (columnsA !== rowsB) {
    throw new Error("matrixMultiply dimension mismatch");
  }

  return matrixA.map((rowA) =>
    Array.from({ length: columnsB }, (_, columnIndex) =>
      rowA.reduce(
        (sum, valueA, rowIndex) =>
          sum + valueA * matrixB[rowIndex]![columnIndex]!,
        0,
      ),
    ),
  );
}

export function matrixVectorMultiply(
  matrix: number[][],
  vector: number[],
): number[] {
  const normalizedMatrix = validateMatrix(matrix, "matrix");
  const normalizedVector = validateNumberArray(vector, "vector");

  if (normalizedMatrix.length === 0) {
    throw new Error("matrixVectorMultiply requires a non-empty matrix");
  }

  const columnCount = normalizedMatrix[0]!.length;
  if (columnCount !== normalizedVector.length) {
    throw new Error("matrixVectorMultiply dimension mismatch");
  }

  for (const row of normalizedMatrix) {
    if (row.length !== columnCount) {
      throw new Error("matrixVectorMultiply requires a rectangular matrix");
    }
  }

  return normalizedMatrix.map((row) =>
    row.reduce(
      (sum, value, index) => sum + value * normalizedVector[index]!,
      0,
    ),
  );
}

export function vectorDot(a: number[], b: number[]): number {
  const vectorA = validateNumberArray(a, "a");
  const vectorB = validateNumberArray(b, "b");

  if (vectorA.length !== vectorB.length) {
    throw new Error("vectorDot requires vectors of equal length");
  }

  return vectorA.reduce(
    (sum, value, index) => sum + value * vectorB[index]!,
    0,
  );
}

export function portfolioVariance(
  weights: number[],
  covarianceMatrixInput: number[][],
): number {
  const normalizedWeights = validateNumberArray(weights, "weights");
  const matrix = validateMatrix(covarianceMatrixInput, "covarianceMatrixInput");

  if (matrix.length !== normalizedWeights.length) {
    throw new Error(
      "portfolioVariance requires covariance matrix size to match weights length",
    );
  }

  for (const row of matrix) {
    if (row.length !== normalizedWeights.length) {
      throw new Error("portfolioVariance requires a square covariance matrix");
    }
  }

  const weighted = matrixVectorMultiply(matrix, normalizedWeights);
  return vectorDot(normalizedWeights, weighted);
}

export function zScore(confidenceLevel: number): number {
  validateFiniteNumber(confidenceLevel, "confidenceLevel");

  if (confidenceLevel === 0.95) return 1.645;
  if (confidenceLevel === 0.99) return 2.326;

  throw new Error(
    "Unsupported confidence level. Supported values are 0.95 and 0.99",
  );
}

export function valueAtRisk(
  notional: number,
  volatility: number,
  confidenceLevel: number,
): number {
  validateFiniteNumber(notional, "notional");
  validateFiniteNumber(volatility, "volatility");

  if (volatility < 0) {
    throw new Error("volatility must be non-negative");
  }

  return Math.abs(notional) * volatility * zScore(confidenceLevel);
}

function validateNumberArray(values: number[], name: string): number[] {
  if (!Array.isArray(values)) {
    throw new Error(`${name} must be an array`);
  }

  values.forEach((value, index) =>
    validateFiniteNumber(value, `${name}[${index}]`),
  );
  return values;
}

function validateMatrix(matrix: number[][], name: string): number[][] {
  if (!Array.isArray(matrix)) {
    throw new Error(`${name} must be an array`);
  }

  matrix.forEach((row, rowIndex) => {
    if (!Array.isArray(row)) {
      throw new Error(`${name}[${rowIndex}] must be an array`);
    }

    row.forEach((value, columnIndex) =>
      validateFiniteNumber(value, `${name}[${rowIndex}][${columnIndex}]`),
    );
  });

  return matrix;
}

function validateFiniteNumber(value: number, name: string): void {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${name} must be a finite number`);
  }
}
