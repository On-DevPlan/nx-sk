// 其余 Chart.js 家族：散点 / 饼环 / 瀑布 / 箱线 —— 对应 MiniMax GenUI 的
// `src/gen-ui-sandbox/widgets/chart/chartjs-families.ts` 里 scatter 之后的四个家族。

export function chartExtraModule(deps: any) {
  const { colors, format, model: m, stats } = deps;
  const AUX = 'mmAux';

  function legend(display: boolean, palette: any): any {
    return {
      display,
      position: 'bottom',
      labels: {
        color: palette.muted,
        boxWidth: 10,
        boxHeight: 10,
        filter: (item: any, data: any) => !data.datasets[item.datasetIndex]?.[AUX],
      },
    };
  }

  function tooltip(palette: any, callbacks: any): any {
    return {
      backgroundColor: palette.tooltip,
      titleColor: '#fff',
      bodyColor: '#fff',
      filter: (item: any) => !item.dataset?.[AUX],
      callbacks,
    };
  }

  function axisTitle(text: string | undefined, palette: any): any {
    return text ? { display: true, text, color: palette.muted } : { display: false };
  }

  function referenceOptions(spec: any, palette: any, points: any): any {
    return {
      lines: (spec.referenceLines ?? []).map((line: any) => ({
        axis: line.axis,
        value: line.value ?? '',
        between: line.between,
        fraction: line.fraction,
        label: line.label,
      })),
      bands: spec.referenceBands ?? [],
      points,
      color: palette.axis,
      textColor: palette.text,
      bandColor: colors.withAlpha3(palette.series(0), 0.08),
    };
  }

  function tooltipFieldLines(spec: any, row: any, locale: string): string[] {
    if (!row || !spec.tooltipFields) return [];
    return spec.tooltipFields.map(({ field, label }: any) => {
      const value = row[field];
      return `${label}: ${typeof value === 'number' ? value.toLocaleString(locale) : m.labelOf(value)}`;
    });
  }

  function errorRanges(model: any, rows: any[]): (number[] | null)[] {
    const { lower, upper } = model.spec.uncertainty;
    return rows.map((row: any) => {
      const low = m.numberOrNull(row?.[lower]);
      const high = m.numberOrNull(row?.[upper]);
      return low === null || high === null ? null : [low, high];
    });
  }

  // ── 散点 ────────────────────────────────────────────────────────────────
  function scatterGroups(model: any, xField: string, yField: string): Map<string, any> {
    const { spec, rows } = model;
    const seriesField = spec.series ? m.requireField(rows, spec.series, 'series') : undefined;
    const groups = new Map<string, any>();
    for (const row of rows) {
      const x = m.numberOrNull(row[xField]);
      const y = m.numberOrNull(row[yField]);
      if (x === null || y === null) continue;
      const key = seriesField ? m.labelOf(row[seriesField]) : yField;
      const group = groups.get(key) ?? { points: [], rows: [] };
      group.points.push({ x, y });
      group.rows.push(row);
      groups.set(key, group);
    }
    return groups;
  }

  /** 最小二乘拟合线（散点的 trend line）。 */
  function fitDataset(points: any[], degree: number, color: string, name: string): any {
    const coefficients = stats.leastSquares(
      points.map((point: any) => [point.x, point.y] as [number, number]),
      degree,
    );
    if (!coefficients) return null;
    const xs = points.map((point: any) => point.x);
    const min = Math.min(...xs);
    const max = Math.max(...xs);
    const data = Array.from({ length: 41 }, (_unused, step) => {
      const x = min + ((max - min) * step) / 40;
      return { x, y: stats.evaluatePolynomial(coefficients, x) };
    });
    return {
      type: 'line',
      label: `${name} fit`,
      data,
      borderColor: color,
      borderDash: [5, 4],
      borderWidth: 1.5,
      pointRadius: 0,
      [AUX]: true,
      mmNoLabels: true,
    };
  }

  function scatterAnnotationPoints(spec: any, groups: [string, any][], xField: string, yField: string): any[] {
    const rowIdField = spec.rowId;
    return (spec.annotations ?? []).flatMap((note: any) => {
      const fieldMatches = (groupName: string) => note.field === yField || note.field === xField || note.field === groupName;
      for (let datasetIndex = 0; datasetIndex < groups.length; datasetIndex += 1) {
        const [groupName, group] = groups[datasetIndex];
        if (!fieldMatches(groupName)) continue;
        let index = -1;
        if (note.rowId !== undefined && rowIdField) {
          index = group.rows.findIndex(
            (row: any) => row[rowIdField] !== null && row[rowIdField] !== undefined && String(row[rowIdField]) === String(note.rowId),
          );
        } else if (note.at !== undefined) {
          index = group.rows.findIndex(
            (row: any) => String(row[xField]) === String(note.at) || (typeof note.at === 'number' && m.numberOrNull(row[xField]) === note.at),
          );
        }
        if (index >= 0) return [{ datasetIndex, index, label: note.label }];
      }
      return [];
    });
  }

  function buildScatter(model: any, context: any): any {
    const { spec, rows } = model;
    const { palette } = context;
    const xField = m.requireField(rows, spec.x, 'x');
    const yField = m.requireField(rows, spec.y, 'y');
    const fmt = format.createFormatter(spec);
    const groups = [...scatterGroups(model, xField, yField)];
    const datasets = groups.map(([name, group]: [string, any], index: number) => ({
      type: 'scatter',
      label: name,
      data: group.points,
      backgroundColor: colors.withAlpha3(colors.seriesColor(palette, spec.colors, name, index), 0.75),
      pointRadius: group.points.length > 300 ? 2 : 3.5,
      clip: 6,
    }));
    if (spec.fit) {
      groups.forEach(([name, group]: [string, any], index: number) => {
        const line = fitDataset(
          group.points,
          spec.fit === 'quadratic' ? 2 : 1,
          colors.seriesColor(palette, spec.colors, name, index),
          name,
        );
        if (line) datasets.push(line);
      });
    }
    const errorBars: Record<number, any> = {};
    if (spec.uncertainty && groups.length === 1) errorBars[0] = errorRanges(model, groups[0][1].rows);
    const axis = (key: string, label: string) => ({
      type: (key === 'x' ? spec.xScale : spec.yScale) === 'log' ? 'logarithmic' : 'linear',
      min: (key === 'x' ? spec.xDomain : spec.yDomain)?.[0],
      max: (key === 'x' ? spec.xDomain : spec.yDomain)?.[1],
      beginAtZero: spec.startAtZero === true,
      position: key === 'y' ? (spec.yAxisPosition ?? 'left') : 'bottom',
      title: axisTitle(label, palette),
      ticks: {
        callback: (value: number) => (key === 'y' ? fmt.tick(value) : Number(value).toLocaleString(context.locale)),
      },
    });
    const scatterTopPadding = (spec.referenceLines?.length ?? 0) > 0 ? 20 : 6;
    return {
      type: 'scatter',
      data: { datasets },
      options: {
        layout: { padding: { top: scatterTopPadding } },
        scales: { x: axis('x', spec.xLabel ?? xField), y: axis('y', spec.yLabel ?? yField) },
        plugins: {
          legend: legend(spec.showLegend ?? groups.length > 1, palette),
          tooltip: tooltip(palette, {
            label: (item: any) => `${item.dataset.label}: ${Number(item.raw.x).toLocaleString(context.locale)}, ${fmt.full(item.raw.y)}`,
            afterLabel: (item: any) => tooltipFieldLines(spec, groups[item.datasetIndex]?.[1].rows[item.dataIndex], context.locale),
          }),
          minimaxReferences: referenceOptions(spec, palette, scatterAnnotationPoints(spec, groups, xField, yField)),
          minimaxErrorBars: { ranges: errorBars, color: palette.text },
        },
      },
    };
  }

  // ── 饼 / 环 ─────────────────────────────────────────────────────────────
  const DEFAULT_INNER_RADIUS = 54 / 82;

  function buildPie(model: any, context: any): any {
    const { spec, rows } = model;
    const { palette } = context;
    const categoryField = m.requireField(rows, spec.category, 'category');
    const valueField = m.requireField(rows, spec.value, 'value');
    const labels = rows.map((row: any) => m.labelOf(row[categoryField]));
    if (new Set(labels).size !== labels.length) throw new m.ChartConfigError('pie categories must be unique');
    if (labels.length > 40) throw new m.ChartConfigError('a pie takes at most 40 categories');
    const values = rows.map((row: any) => m.numberOrNull(row[valueField]));
    if (values.some((value: number | null) => value === null || (value as number) < 0)) {
      throw new m.ChartConfigError('pie values must be non-negative numbers');
    }
    const total = values.reduce((sum: number, value: number | null) => sum + (value ?? 0), 0);
    if (total <= 0) throw new m.ChartConfigError('pie values must have a positive total');
    const fmt = format.createFormatter(spec);
    const inner = typeof spec.innerRadius === 'number' && spec.innerRadius >= 0 && spec.innerRadius < 1
      ? spec.innerRadius
      : DEFAULT_INNER_RADIUS;
    const center = spec.centerValue === undefined
      ? undefined
      : (typeof spec.centerValue === 'number' ? fmt.full(spec.centerValue) : spec.centerValue);
    return {
      type: 'doughnut',
      data: {
        labels,
        datasets: [
          {
            label: spec.value ?? '',
            data: values,
            backgroundColor: labels.map((label: string, index: number) => colors.seriesColor(palette, spec.colors, label, index)),
            borderColor: palette.background,
            borderWidth: 2,
          },
        ],
      },
      options: {
        cutout: `${Math.round(inner * 100)}%`,
        plugins: {
          legend: { ...legend(spec.showLegend ?? true, palette), position: 'right' },
          tooltip: tooltip(palette, {
            label: (item: any) => `${item.label}: ${fmt.full(item.raw)} (${format.percent(item.raw / total)})`,
          }),
          minimaxValueLabels: {
            enabled: spec.showValues === true,
            format: (value: number) => format.percent(value / total),
            color: '#fff',
            stacked: true,
          },
          minimaxCenterText: inner > 0 && center
            ? { value: center, label: spec.centerLabel, color: palette.text, muted: palette.muted }
            : undefined,
        },
      },
    };
  }

  // ── 瀑布 ────────────────────────────────────────────────────────────────
  function endLabels(locale: string): [string, string] {
    return locale.toLowerCase().startsWith('zh') ? ['\u671f\u521D', '\u671F\u672B'] : ['Start', 'End'];
  }

  function readTotal(value: unknown, name: string, required: boolean): { value: number; label?: string } | null {
    if (value === undefined || value === null) {
      if (required) throw new m.ChartConfigError(`spec.${name} must be a number`);
      return null;
    }
    if (typeof value === 'number' && Number.isFinite(value)) return { value };
    if (typeof value === 'object' && value !== null) {
      const total = value as Record<string, unknown>;
      if (typeof total.value === 'number' && Number.isFinite(total.value)) {
        return {
          value: total.value,
          ...(typeof total.label === 'string' && total.label ? { label: total.label } : {}),
        };
      }
    }
    throw new m.ChartConfigError(`spec.${name} must be a number or { "label", "value" }`);
  }

  function buildWaterfall(model: any, context: any): any {
    const { spec, rows } = model;
    const { palette } = context;
    const xField = m.requireField(rows, spec.x, 'x');
    const yField = m.requireField(rows, spec.y, 'y');
    const beginning = readTotal(spec.beginning, 'beginning', true)!;
    const declaredEnding = readTotal(spec.ending, 'ending', false);
    const moves = rows.map((row: any, index: number) => {
      const value = m.numberOrNull(row[yField]);
      if (value === null) {
        throw new m.ChartConfigError(
          `waterfall row ${index + 1} has missing or non-numeric movement in "${yField}"`,
        );
      }
      return { label: m.labelOf(row[xField]), value };
    });
    const ending = moves.reduce((sum: number, move: any) => sum + move.value, beginning.value);
    if (declaredEnding && Math.abs(declaredEnding.value - ending) > 1e-9 * Math.max(1, Math.abs(ending))) {
      throw new m.ChartConfigError(
        `spec.ending (${declaredEnding.value}) does not equal beginning plus movements (${ending})`,
      );
    }
    const [defaultStart, defaultEnd] = endLabels(context.locale);
    const startLabel = beginning.label ?? defaultStart;
    const endLabel = declaredEnding?.label ?? defaultEnd;
    const fmt = format.createFormatter(spec);
    const signed = format.createSignedFormatter(spec);
    let running = beginning.value;
    const bars: number[][] = [[0, beginning.value]];
    const colorsList = [palette.neutral];
    for (const move of moves) {
      bars.push([running, running + move.value]);
      colorsList.push(move.value >= 0 ? palette.positive : palette.negative);
      running += move.value;
    }
    bars.push([0, ending]);
    colorsList.push(palette.neutral);
    const labels = [startLabel, ...moves.map((move: any) => move.label), endLabel];
    const isTotal = (index: number) => index === 0 || index === labels.length - 1;
    const describe2 = (index: number) => {
      const [from, to] = bars[index];
      return isTotal(index) ? fmt.full(to) : signed(to - from);
    };
    return {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: spec.y ?? '',
            data: bars,
            backgroundColor: colorsList,
            borderRadius: 2,
            maxBarThickness: 44,
          },
        ],
      },
      options: {
        layout: { padding: { top: 20 } },
        scales: {
          x: {
            grid: { display: false },
            title: axisTitle(spec.xLabel, palette),
            ticks: { maxRotation: 0, autoSkip: true },
          },
          y: {
            grace: '8%',
            title: axisTitle(spec.yLabel, palette),
            ticks: { callback: (value: number) => fmt.tick(value) },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: tooltip(palette, {
            label: (item: any) => describe2(item.dataIndex),
            afterLabel: (item: any) => (isTotal(item.dataIndex) ? '' : `= ${fmt.full(bars[item.dataIndex][1])}`),
          }),
          minimaxValueLabels: {
            enabled: true,
            format: (_value: number, _dataset: number, index: number) => describe2(index),
            color: palette.text,
            stacked: false,
          },
        },
      },
    };
  }

  // ── 箱线 ────────────────────────────────────────────────────────────────
  const SUMMARY_FIELDS = ['minimum', 'lowerQuartile', 'median', 'upperQuartile', 'maximum'];

  function summaryBox(row: any): any {
    const [min, q1, median, q3, max] = SUMMARY_FIELDS.map((field) => m.numberOrNull(row[field]));
    if ([min, q1, median, q3, max].some((value) => value === null)
      || !(min <= q1 && q1 <= median && median <= q3 && q3 <= max)) {
      throw new m.ChartConfigError(
        'five-number summary needs minimum \u2264 lowerQuartile \u2264 median \u2264 upperQuartile \u2264 maximum',
      );
    }
    return {
      min,
      q1,
      median,
      q3,
      max,
      whiskerLow: min,
      whiskerHigh: max,
      outliers: [],
      count: 0,
    };
  }

  function readBoxes(model: any, xField: string, yField: string): { labels: string[]; boxes: any[] } {
    const { rows, spec } = model;
    const summary = rows.length > 0 && SUMMARY_FIELDS.every((field) => field in rows[0]);
    const labels = m.uniqueLabels(rows, xField);
    if (summary) return { labels, boxes: rows.map(summaryBox) };
    const whiskers = spec.whiskers;
    return {
      labels,
      boxes: labels.map(
        (label: string) => stats.boxSummary(
          rows
            .filter((row: any) => m.labelOf(row[xField]) === label)
            .map((row: any) => m.numberOrNull(row[yField]))
            .filter((value: number | null) => value !== null) as number[],
          whiskers,
        ),
      ),
    };
  }

  function buildBoxPlot(model: any, context: any): any {
    const { spec, rows } = model;
    const { palette } = context;
    const xField = m.requireField(rows, spec.x, 'x');
    const yField = typeof spec.y === 'string' ? spec.y : 'value';
    const { labels, boxes } = readBoxes(model, xField, yField);
    const color = palette.series(0);
    const fmt = format.createFormatter({});
    const values = boxes.flatMap((box: any) => (box ? [box.whiskerLow, box.whiskerHigh, ...box.outliers] : []));
    const pad = (Math.max(...values) - Math.min(...values)) * 0.05 || 1;
    return {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: yField,
            data: boxes.map((box: any) => (box ? [box.q1, box.q3] : null)),
            backgroundColor: colors.withAlpha3(color, 0.22),
            borderColor: color,
            borderWidth: 1.2,
            maxBarThickness: 48,
          },
        ],
      },
      options: {
        scales: {
          x: { grid: { display: false }, title: axisTitle(spec.xLabel, palette) },
          y: {
            position: spec.yAxisPosition ?? 'left',
            suggestedMin: Math.min(...values) - pad,
            suggestedMax: Math.max(...values) + pad,
            title: axisTitle(spec.yLabel ?? yField, palette),
            ticks: { callback: (value: number) => fmt.tick(value) },
          },
        },
        plugins: {
          legend: { display: false },
          tooltip: tooltip(palette, {
            label: (item: any) => {
              const box = boxes[item.dataIndex];
              if (!box) return '';
              return [
                `median ${fmt.full(box.median)}`,
                `Q1\u2013Q3 ${fmt.full(box.q1)} \u2013 ${fmt.full(box.q3)}`,
                `whiskers ${fmt.full(box.whiskerLow)} \u2013 ${fmt.full(box.whiskerHigh)}`,
                ...(box.count ? [`n = ${box.count}`] : []),
              ];
            },
          }),
          minimaxBoxPlot: { boxes, color: palette.text, medianColor: color },
        },
      },
    };
  }

  return { buildScatter, buildPie, buildWaterfall, buildBoxPlot };
}
