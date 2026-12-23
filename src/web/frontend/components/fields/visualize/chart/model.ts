// 图表配置模型 —— 对应 MiniMax GenUI 的 `src/gen-ui-sandbox/widgets/chart/model.ts`。
//
// 这是 `<viz-chart>` 的**契约层**：卡片怎么写配置、哪些写法会被拒绝。
// 校验失败一律抛 ChartConfigError（元素会把它渲染成错误条，而不是白屏）。

export function chartModelModule() {
  const CHART_TYPES = [
    'line',
    'area',
    'stackedArea',
    'bar',
    'horizontalBar',
    'stackedBar',
    'horizontalStackedBar',
    'stackedBar100',
    'horizontalStackedBar100',
    'sparkline',
    'scatter',
    'pie',
    'histogram',
    'waterfall',
    'heatmap',
    'leaderboard',
    'rankedList',
    'funnel',
    'boxPlot',
    'sankey',
  ];
  const MAX_ROWS = 2000;
  const RESERVED_COLUMNS = new Set(['__proto__', 'constructor', 'prototype']);
  const DEFAULT_HEIGHT = 280;

  class ChartConfigError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'ChartConfigError';
    }
  }

  function fail(message: string): never {
    throw new ChartConfigError(message);
  }

  function isRecord2(value: unknown): value is Record<string, any> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function isScalar(value: unknown): boolean {
    return value === null || ['string', 'number', 'boolean'].includes(typeof value);
  }

  function readColumns(raw: unknown): string[] {
    if (!Array.isArray(raw) || raw.length === 0) fail('columns must be a non-empty array');
    const seen = new Set<string>();
    for (const column of raw as unknown[]) {
      if (typeof column !== 'string' || !column.trim()) fail('column names must be non-empty text');
      if (RESERVED_COLUMNS.has(column)) fail(`column name "${column}" is not allowed`);
      if (seen.has(column)) fail(`duplicate column "${column}"`);
      seen.add(column);
    }
    return raw as string[];
  }

  function tupleRow(columns: string[], tuple: unknown, index: number): Record<string, any> {
    if (!Array.isArray(tuple) || tuple.length !== columns.length) {
      fail(`row ${index + 1} must have ${columns.length} values`);
    }
    const row: Record<string, any> = Object.create(null);
    columns.forEach((column, at) => {
      const cell = (tuple as unknown[])[at];
      if (!isScalar(cell)) fail(`row ${index + 1}: "${column}" must be text, a number or null`);
      row[column] = cell;
    });
    return row;
  }

  function objectRow(raw: unknown, index: number): Record<string, any> {
    if (!isRecord2(raw)) fail(`row ${index + 1} must be an object`);
    const row: Record<string, any> = Object.create(null);
    for (const [key, cell] of Object.entries(raw)) {
      if (RESERVED_COLUMNS.has(key)) fail(`column name "${key}" is not allowed`);
      if (!isScalar(cell)) fail(`row ${index + 1}: "${key}" must be text, a number or null`);
      row[key] = cell;
    }
    return row;
  }

  function readRows(raw: any): Record<string, any>[] {
    if (!Array.isArray(raw.rows)) fail('rows must be an array');
    if (raw.rows.length > MAX_ROWS) fail(`at most ${MAX_ROWS} rows per chart`);
    if (raw.columns !== undefined) {
      const columns = readColumns(raw.columns);
      return raw.rows.map((row: unknown, index: number) => (
        Array.isArray(row) ? tupleRow(columns, row, index) : objectRow(row, index)
      ));
    }
    return raw.rows.map((row: unknown, index: number) => objectRow(row, index));
  }

  function readText(value: unknown, name: string, max: number): string {
    if (typeof value !== 'string' || !value.trim()) fail(`${name} must be non-empty text`);
    return value.slice(0, max);
  }

  function optionalText(value: unknown, max: number): string | null {
    return typeof value === 'string' && value.trim() ? value.slice(0, max) : null;
  }

  function readHeight(value: unknown): number | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('height must be a number');
    return Math.min(800, Math.max(120, Math.round(value)));
  }

  function readSpec(value: unknown): Record<string, any> {
    if (!isRecord2(value) || typeof value.type !== 'string') fail('spec.type is required');
    if (!CHART_TYPES.includes(value.type)) {
      fail(`unsupported chart type "${value.type}"; supported: ${CHART_TYPES.join(', ')}`);
    }
    return value;
  }

  function readChart(raw: unknown): any {
    if (!isRecord2(raw)) fail('chart config must be an object');
    return {
      id: readText(raw.id, 'id', 1000),
      title: readText(raw.title, 'title', 1000),
      description: optionalText(raw.description, 10000),
      summary: optionalText(raw.summary, 10000),
      showHeader: raw.showHeader !== false,
      height: readHeight(raw.height),
      spec: readSpec(raw.spec),
      rows: readRows(raw),
    };
  }

  /** 一张图，或一组对比图（2~3 张，id 必须互不相同）。 */
  function readChartConfig(raw: unknown): any[] {
    if (isRecord2(raw) && raw.charts !== undefined) {
      if (!Array.isArray(raw.charts) || raw.charts.length < 2 || raw.charts.length > 3) {
        fail('a comparison needs 2 or 3 charts');
      }
      const charts = raw.charts.map(readChart);
      if (new Set(charts.map((chart) => chart.id)).size !== charts.length) {
        fail('comparison charts need distinct ids');
      }
      return charts;
    }
    return [readChart(raw)];
  }

  function requireField(rows: Record<string, any>[], field: unknown, name: string): string {
    if (typeof field !== 'string' || !field) fail(`spec.${name} must name a column`);
    if (rows.length > 0 && !rows.some((row) => field in row)) {
      fail(`spec.${name}: column "${field}" not found`);
    }
    return field;
  }

  function numberOrNull(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const number = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function labelOf(value: unknown): string {
    return value === null || value === undefined ? '' : String(value);
  }

  function readMeasures(rows: Record<string, any>[], measure: unknown, seriesField: unknown, name: string): any {
    const fields = Array.isArray(measure) ? measure : [measure];
    if (fields.length === 0) fail(`spec.${name} must name at least one column`);
    const checked = fields.map((field) => requireField(rows, field, name));
    if (seriesField === undefined) {
      return { series: checked.map((field) => ({ name: field, field })) };
    }
    if (checked.length !== 1) fail('spec.series needs a single measure column');
    const by = requireField(rows, seriesField, 'series');
    const names = [...new Set(rows.map((row) => labelOf(row[by])))].filter(Boolean);
    return {
      series: names.map((series) => ({ name: series, field: checked[0], filter: series })),
      seriesField: by,
    };
  }

  function measureValues(
    rows: Record<string, any>[],
    categories: string[],
    categoryField: string,
    series: any,
    seriesField: string | undefined,
  ): (number | null)[] {
    const values = new Map<string, number | null>();
    for (const row of rows) {
      if (series.filter !== undefined && seriesField && labelOf(row[seriesField]) !== series.filter) continue;
      const key = labelOf(row[categoryField]);
      if (values.has(key)) fail(`duplicate "${key}" for ${series.name}`);
      values.set(key, numberOrNull(row[series.field]));
    }
    return categories.map((category) => values.get(category) ?? null);
  }

  function uniqueLabels(rows: Record<string, any>[], field: string): string[] {
    return [...new Set(rows.map((row) => labelOf(row[field])))];
  }

  return {
    CHART_TYPES,
    DEFAULT_HEIGHT,
    ChartConfigError,
    readChartConfig,
    readChart,
    requireField,
    numberOrNull,
    labelOf,
    readMeasures,
    measureValues,
    uniqueLabels,
  };
}
