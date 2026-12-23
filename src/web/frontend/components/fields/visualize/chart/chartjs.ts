// 笛卡尔图族（Chart.js 绘制）—— 对应 MiniMax GenUI 的
// `src/gen-ui-sandbox/widgets/chart/chartjs-families.ts` 里的 cartesian 部分。
//
// 覆盖 line / area / stackedArea / bar / horizontalBar / stackedBar /
// horizontalStackedBar / stackedBar100 / horizontalStackedBar100 / sparkline。
//
// 依赖由参数传入（不引用模块作用域）：这段源码会被 toString() 后原样注入沙箱。

export function chartCartesianModule(deps: any) {
  const { colors, format, model: m } = deps;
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

  /** 参考线 / 参考带 / 标注点（交给 minimaxReferences 插件画）。 */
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

  function cartesianShape(type: string): any {
    const bar = type.toLowerCase().includes('bar');
    return {
      horizontal: type.startsWith('horizontal'),
      bar,
      stacked: type.includes('stacked') || type.includes('Stacked'),
      normalized: type.endsWith('100'),
      sparkline: type === 'sparkline',
      line: !bar,
      fill: type === 'area' || type === 'stackedArea',
    };
  }

  function sortCategories(categories: string[], totals: number[], order: string): number[] {
    const indexes = categories.map((_unused, index) => index);
    if (order === 'ascending') indexes.sort((a, b) => totals[a] - totals[b]);
    if (order === 'descending') indexes.sort((a, b) => totals[b] - totals[a]);
    return indexes;
  }

  function rowsByCategory(rows: any[], categoryField: string, filter: (row: any) => boolean): Map<string, any> {
    const map = new Map<string, any>();
    for (const row of rows) if (filter(row)) map.set(m.labelOf(row[categoryField]), row);
    return map;
  }

  function readSeries(model: any, shape: any): any {
    const { spec, rows } = model;
    const categoryField = m.requireField(rows, shape.horizontal ? spec.y : spec.x, shape.horizontal ? 'y' : 'x');
    const measures = m.readMeasures(rows, shape.horizontal ? spec.x : spec.y, spec.series, shape.horizontal ? 'x' : 'y');
    let categories = m.uniqueLabels(rows, categoryField);
    let series = measures.series.map((measure: any) => {
      const byCategory = rowsByCategory(
        rows,
        categoryField,
        (row: any) => measure.filter === undefined || m.labelOf(row[measures.seriesField]) === measure.filter,
      );
      return {
        name: measure.name,
        field: measure.field,
        values: m.measureValues(rows, categories, categoryField, measure, measures.seriesField),
        rows: categories.map((category: string) => byCategory.get(category)),
      };
    });
    if (shape.bar && spec.sortOrder && spec.sortOrder !== 'original') {
      const totals = categories.map(
        (_unused: string, index: number) => series.reduce((sum: number, item: any) => sum + (item.values[index] ?? 0), 0),
      );
      const order = sortCategories(categories, totals, spec.sortOrder);
      categories = order.map((index) => categories[index]);
      series = series.map((item: any) => ({
        ...item,
        values: order.map((index) => item.values[index]),
        rows: order.map((index) => item.rows[index]),
      }));
    }
    return { categoryField, categories, series, seriesField: measures.seriesField };
  }

  /** 100% 堆叠：每类按合计归一。 */
  function normalize(series: any[], categories: string[]): void {
    categories.forEach((_unused, index) => {
      const total = series.reduce((sum, item) => sum + Math.abs(item.values[index] ?? 0), 0);
      for (const item of series) {
        const value = item.values[index];
        item.values[index] = value === null || value === undefined || total === 0 ? null : value / total;
      }
    });
  }

  function lineDataset(name: string, values: any, color: string, shape: any, index: number): any {
    const many = values.length > 60;
    return {
      type: 'line',
      label: name,
      data: values,
      borderColor: color,
      backgroundColor: colors.withAlpha3(color, shape.fill ? 0.18 : 0.15),
      borderWidth: shape.sparkline ? 1.5 : 2,
      pointRadius: shape.sparkline || many ? 0 : 2.5,
      pointHoverRadius: 4,
      tension: 0,
      spanGaps: false,
      fill: shape.fill ? (shape.stacked && index > 0 ? '-1' : 'origin') : false,
      clip: shape.sparkline ? 2 : { top: 6, right: 6, bottom: shape.fill ? 0 : 6, left: 6 },
    };
  }

  function barDataset(name: string, values: any, color: any): any {
    return {
      type: 'bar',
      label: name,
      data: values,
      backgroundColor: color,
      borderRadius: 3,
      maxBarThickness: 44,
    };
  }

  /** 不确定区间画成带（band）：上下界各一条 dataset。 */
  function bandDatasets(model: any, categories: string[], categoryField: string, color: string, numericXValues: number[] | undefined): any[] {
    const uncertainty = model.spec.uncertainty;
    const byCategory = rowsByCategory(model.rows, categoryField, () => true);
    const pick = (field: string) => categories.map((category, index) => {
      const value = m.numberOrNull(byCategory.get(category)?.[field]);
      return numericXValues ? { x: numericXValues[index], y: value } : value;
    });
    const base = { type: 'line', pointRadius: 0, borderWidth: 0, [AUX]: true, mmNoLabels: true };
    return [
      {
        ...base,
        label: `${uncertainty.label ?? 'Interval'} \u2191`,
        data: pick(uncertainty.upper),
        backgroundColor: colors.withAlpha3(color, 0.14),
        fill: '+1',
      },
      {
        ...base,
        label: `${uncertainty.label ?? 'Interval'} \u2193`,
        data: pick(uncertainty.lower),
        fill: false,
      },
    ];
  }

  function errorRanges(model: any, rows: any[]): (number[] | null)[] {
    const { lower, upper } = model.spec.uncertainty;
    return rows.map((row: any) => {
      const low = m.numberOrNull(row?.[lower]);
      const high = m.numberOrNull(row?.[upper]);
      return low === null || high === null ? null : [low, high];
    });
  }

  function annotationPoints(model: any, categories: string[], series: any[], categoryField: string): any[] {
    const rowIdField = model.spec.rowId;
    return (model.spec.annotations ?? []).flatMap((note: any) => {
      const datasetIndex = series.findIndex((item: any) => item.field === note.field || item.name === note.field);
      if (datasetIndex < 0) return [];
      let category = note.at === undefined ? undefined : String(note.at);
      if (note.rowId !== undefined && rowIdField) {
        const row = model.rows.find((candidate: any) => String(candidate[rowIdField]) === String(note.rowId));
        category = row ? m.labelOf(row[categoryField]) : undefined;
      }
      const index = category === undefined ? -1 : categories.indexOf(category);
      return index < 0 ? [] : [{ datasetIndex, index, label: note.label }];
    });
  }

  function tooltipFieldLines(spec: any, row: any, locale: string): string[] {
    if (!row || !spec.tooltipFields) return [];
    return spec.tooltipFields.map(({ field, label }: any) => {
      const value = row[field];
      return `${label}: ${typeof value === 'number' ? value.toLocaleString(locale) : m.labelOf(value)}`;
    });
  }

  function valueAxis(model: any, shape: any, fmt: any, palette: any, headroom = false): any {
    const { spec } = model;
    const label = shape.horizontal ? spec.xLabel : spec.yLabel;
    const domain = shape.horizontal ? spec.xDomain : spec.yDomain;
    const scale = shape.horizontal ? spec.xScale : spec.yScale;
    const isLog = scale === 'log' && !shape.stacked && !shape.normalized;
    return {
      type: isLog ? 'logarithmic' : 'linear',
      display: !shape.sparkline,
      stacked: shape.stacked,
      beginAtZero: !isLog && (shape.bar || shape.fill || spec.startAtZero === true),
      min: shape.normalized ? 0 : domain?.[0],
      max: shape.normalized ? 1 : domain?.[1],
      ...(headroom && !shape.normalized && !domain && !shape.sparkline ? { grace: '8%' } : {}),
      position: shape.horizontal ? 'bottom' : (spec.yAxisPosition ?? 'left'),
      title: axisTitle(label, palette),
      grid: { display: !shape.sparkline },
      ticks: {
        callback: (value: number) => (shape.normalized ? format.percent(value) : fmt.tick(value)),
      },
    };
  }

  function categoryAxis(model: any, shape: any, palette: any): any {
    const label = shape.horizontal ? model.spec.yLabel : model.spec.xLabel;
    return {
      type: 'category',
      display: !shape.sparkline,
      stacked: shape.stacked,
      grid: { display: false },
      title: axisTitle(label, palette),
      ticks: { autoSkip: true, maxRotation: 0 },
    };
  }

  function numericXAxis(model: any, shape: any, palette: any, locale: string): any {
    const { spec } = model;
    return {
      type: spec.xScale === 'log' ? 'logarithmic' : 'linear',
      display: !shape.sparkline,
      min: spec.xDomain?.[0],
      max: spec.xDomain?.[1],
      grid: { display: false },
      title: axisTitle(spec.xLabel, palette),
      ticks: {
        autoSkip: true,
        maxRotation: 0,
        callback: (value: number) => (
          Number.isInteger(value) && value >= 1000 && value <= 9999 ? String(value) : Number(value).toLocaleString(locale)
        ),
      },
    };
  }

  function buildCartesian(model: any, context: any): any {
    const { spec } = model;
    const { palette } = context;
    const shape = cartesianShape(spec.type);
    const { categoryField, categories, series } = readSeries(model, shape);
    if (shape.normalized) normalize(series, categories);
    const parsedXValues = !shape.bar && !shape.horizontal
      ? categories.map((category: string) => m.numberOrNull(category))
      : null;
    const numericXValues = parsedXValues && parsedXValues.length > 0 && parsedXValues.every((value: number | null) => value !== null)
      ? parsedXValues
      : undefined;
    const fmt = format.createFormatter(spec);
    const single = series.length === 1;
    const datasets = series.map((item: any, index: number) => {
      const color = colors.seriesColor(palette, spec.colors, item.name, index);
      if (!shape.bar) {
        const points = numericXValues
          ? item.values.map((value: number | null, at: number) => ({ x: numericXValues[at], y: value }))
          : item.values;
        return lineDataset(item.name, points, color, shape, index);
      }
      const perCategory = single && spec.colors && categories.some((category: string) => spec.colors?.[category]);
      return barDataset(
        item.name,
        item.values,
        perCategory ? categories.map((category: string, at: number) => colors.seriesColor(palette, spec.colors, category, at)) : color,
      );
    });
    const errorBars: Record<number, any> = {};
    if (spec.uncertainty && single) {
      if (spec.uncertainty.style === 'band' && !shape.bar) {
        datasets.push(...bandDatasets(model, categories, categoryField, datasets[0].borderColor, numericXValues));
      } else {
        errorBars[0] = errorRanges(model, series[0].rows);
      }
    }
    const indexKey = shape.horizontal ? 'y' : 'x';
    const valueKey = shape.horizontal ? 'x' : 'y';
    const needsTopValueRoom = !shape.horizontal && !shape.stacked && spec.showValues === true;
    const needsTopPadding = needsTopValueRoom
      || (spec.referenceLines?.length ?? 0) > 0
      || (spec.annotations?.length ?? 0) > 0;
    const topPadding = needsTopPadding ? 20 : (shape.line ? (shape.sparkline ? 2 : 6) : 0);
    return {
      type: shape.bar ? 'bar' : 'line',
      data: numericXValues ? { datasets } : { labels: categories, datasets },
      options: {
        indexAxis: shape.horizontal ? 'y' : 'x',
        ...(topPadding > 0 ? { layout: { padding: { top: topPadding } } } : {}),
        interaction: { mode: shape.bar ? 'nearest' : 'index', intersect: shape.bar },
        scales: {
          [indexKey]: numericXValues
            ? numericXAxis(model, shape, palette, context.locale)
            : categoryAxis(model, shape, palette),
          [valueKey]: valueAxis(model, shape, fmt, palette, needsTopValueRoom),
        },
        plugins: {
          legend: legend(!shape.sparkline && (spec.showLegend ?? !single), palette),
          tooltip: tooltip(palette, {
            label: (item: any) => {
              const rawValue = typeof item.raw === 'object' && item.raw !== null ? item.raw.y : item.raw;
              return `${item.dataset.label}: ${shape.normalized ? format.percent(rawValue) : fmt.full(rawValue)}`;
            },
            afterLabel: (item: any) => tooltipFieldLines(spec, series[item.datasetIndex]?.rows[item.dataIndex], context.locale),
          }),
          minimaxReferences: referenceOptions(spec, palette, annotationPoints(model, categories, series, categoryField)),
          minimaxValueLabels: {
            enabled: spec.showValues === true,
            format: (value: number) => (shape.normalized ? format.percent(value) : fmt.full(value)),
            color: palette.text,
            stacked: shape.stacked,
          },
          minimaxErrorBars: { ranges: errorBars, color: palette.text },
        },
      },
    };
  }

  function sparklineDefaultHeight(): number {
    return 64;
  }

  return { buildCartesian, sparklineDefaultHeight, cartesianShape };
}
