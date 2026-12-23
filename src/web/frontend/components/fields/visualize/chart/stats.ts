// 统计小工具 —— 对应 MiniMax GenUI 的 `src/gen-ui-sandbox/widgets/chart/stats.ts`。
// 分位数 / 箱线摘要 / 直方图分箱 / 最小二乘拟合 / 坐标轴刻度。

export function chartStatsModule() {
  function quantile(sorted: number[], fraction: number): number {
    if (sorted.length === 0) return Number.NaN;
    const position = (sorted.length - 1) * fraction;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
  }

  function whiskerRange(sorted: number[], q1: number, q3: number, whiskers: any): [number, number] {
    if (whiskers === 'minMax') return [sorted[0], sorted[sorted.length - 1]];
    if (typeof whiskers === 'object' && whiskers !== null) {
      const [low, high] = whiskers.percentiles;
      return [quantile(sorted, low / 100), quantile(sorted, high / 100)];
    }
    const fence = 1.5 * (q3 - q1);
    const inside = sorted.filter((value) => value >= q1 - fence && value <= q3 + fence);
    return [inside[0] ?? q1, inside[inside.length - 1] ?? q3];
  }

  function boxSummary(values: number[], whiskers: any): any {
    const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (sorted.length === 0) return null;
    const q1 = quantile(sorted, 0.25);
    const q3 = quantile(sorted, 0.75);
    const [whiskerLow, whiskerHigh] = whiskerRange(sorted, q1, q3, whiskers);
    return {
      min: sorted[0],
      q1,
      median: quantile(sorted, 0.5),
      q3,
      max: sorted[sorted.length - 1],
      whiskerLow,
      whiskerHigh,
      outliers: sorted.filter((value) => value < whiskerLow || value > whiskerHigh),
      count: sorted.length,
    };
  }

  /** 把步长取整成「好看」的数（1 / 2 / 2.5 / 5 / 10 × 10ⁿ）。 */
  function niceStep(raw: number): number {
    const power = 10 ** Math.floor(Math.log10(raw));
    const unit = raw / power;
    const nice = unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10;
    return nice * power;
  }

  function binValues(values: number[]): { lower: number; upper: number; count: number }[] {
    const data = values.filter(Number.isFinite);
    if (data.length === 0) return [];
    const min = Math.min(...data);
    const max = Math.max(...data);
    if (min === max) return [{ lower: min, upper: min + 1, count: data.length }];
    const count = Math.min(50, Math.max(5, Math.ceil(Math.log2(data.length) + 1)));
    const step = niceStep((max - min) / count);
    const start = Math.floor(min / step) * step;
    const total = Math.max(1, Math.ceil((max - start) / step + 1e-9));
    const bins = Array.from({ length: total }, (_unused, index) => ({
      lower: start + index * step,
      upper: start + (index + 1) * step,
      count: 0,
    }));
    for (const value of data) {
      const index = Math.min(total - 1, Math.floor((value - start) / step));
      bins[index].count += 1;
    }
    return bins;
  }

  /** 最小二乘拟合（返回系数升幂排列）。 */
  function leastSquares(points: [number, number][], degree: number): number[] | null {
    if (points.length <= degree) return null;
    const size = degree + 1;
    const matrix = Array.from({ length: size }, () => new Array(size + 1).fill(0));
    for (const [x, y] of points) {
      for (let row = 0; row < size; row += 1) {
        for (let column = 0; column < size; column += 1) matrix[row][column] += x ** (row + column);
        matrix[row][size] += y * x ** row;
      }
    }
    for (let pivot = 0; pivot < size; pivot += 1) {
      const divisor = matrix[pivot][pivot];
      if (Math.abs(divisor) < 1e-12) return null;
      for (let column = pivot; column <= size; column += 1) matrix[pivot][column] /= divisor;
      for (let row = 0; row < size; row += 1) {
        if (row === pivot) continue;
        const factor = matrix[row][pivot];
        for (let column = pivot; column <= size; column += 1) {
          matrix[row][column] -= factor * matrix[pivot][column];
        }
      }
    }
    return matrix.map((row) => row[size]);
  }

  function evaluatePolynomial(coefficients: number[], x: number): number {
    return coefficients.reduce((sum, coefficient, power) => sum + coefficient * x ** power, 0);
  }

  function niceTicks(min: number, max: number, target = 5): number[] {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
    if (min === max) return [min];
    const step = niceStep((max - min) / target);
    const ticks: number[] = [];
    const end = Math.ceil(max / step - 1e-9) * step;
    for (let value = Math.floor(min / step + 1e-9) * step; value <= end + step * 1e-9; value += step) {
      ticks.push(Number(value.toPrecision(12)));
    }
    return ticks;
  }

  return { quantile, boxSummary, niceStep, binValues, leastSquares, evaluatePolynomial, niceTicks };
}
