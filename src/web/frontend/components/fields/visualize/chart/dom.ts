// 自绘家族（不用 Chart.js，直接画 SVG / HTML）—— 对应 MiniMax GenUI 的
// `src/gen-ui-sandbox/widgets/chart/dom-families.ts`。
//
// 覆盖 leaderboard / rankedList / funnel / heatmap / histogram / sankey。

export function chartDomModule(deps: any) {
  const { format, model: m, stats } = deps;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SERIES_VARIABLES = ['--chart-1', '--chart-2', '--chart-3', '--chart-4', '--chart-5', '--chart-6'];

  function seriesVar(index: number): string {
    return `var(${SERIES_VARIABLES[index % SERIES_VARIABLES.length]})`;
  }

  function div(className: string, text?: string): HTMLDivElement {
    const node = document.createElement('div');
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function svg(tag: string, attributes: Record<string, unknown>): SVGElement {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    return node;
  }

  function tip(node: Element, text: string): Element {
    node.setAttribute('data-tooltip', text);
    node.setAttribute('tabindex', '0');
    return node;
  }

  function localeIsChinese(): boolean {
    const api = (window as unknown as { minimax?: { locale?: string } }).minimax;
    const locale = api?.locale ?? navigator.language;
    return locale.toLowerCase().startsWith('zh');
  }

  // ── 排行榜 / 排行列表 ────────────────────────────────────────────────────
  const RANKING_VISIBLE = 10;

  function renderRanking(model: any, host: HTMLElement): void {
    const { spec, rows } = model;
    const categoryField = m.requireField(rows, spec.category, 'category');
    const valueField = m.requireField(rows, spec.value, 'value');
    const items = rows.map((row: any) => ({
      label: m.labelOf(row[categoryField]),
      value: m.numberOrNull(row[valueField]),
    }));
    if (items.some((item: any) => item.value === null || (item.value as number) < 0)) {
      throw new m.ChartConfigError('ranking values must be non-negative numbers');
    }
    if (new Set(items.map((item: any) => item.label)).size !== items.length) {
      throw new m.ChartConfigError('ranking categories must be unique');
    }
    const order = spec.sortOrder ?? 'descending';
    if (order !== 'original') {
      items.sort((a: any, b: any) => (order === 'ascending'
        ? (a.value as number) - (b.value as number)
        : (b.value as number) - (a.value as number)));
    }
    const max = Math.max(...items.map((item: any) => item.value as number), 0) || 1;
    const fmt = format.createFormatter(spec);
    const list = div('mm-rank');
    items.forEach((item: any, index: number) => {
      const row = div('mm-rank-row');
      if (index >= RANKING_VISIBLE) row.hidden = true;
      const fill = div('mm-rank-fill');
      fill.style.width = `${(item.value as number) / max * 100}%`;
      row.append(
        fill,
        div('mm-rank-index', String(index + 1)),
        div('mm-rank-label', item.label),
        div('mm-rank-value', fmt.full(item.value as number)),
      );
      list.append(row);
    });
    host.append(list);
    if (items.length <= RANKING_VISIBLE) return;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn btn-ghost btn-sm mm-rank-more';
    const label = (expanded: boolean) => (expanded
      ? (localeIsChinese() ? '\u6536\u8D77' : 'Show less')
      : `${localeIsChinese() ? '\u663E\u793A\u5168\u90E8' : 'Show all'} (${items.length})`);
    more.textContent = label(false);
    more.addEventListener('click', () => {
      const expanded = more.getAttribute('aria-expanded') !== 'true';
      more.setAttribute('aria-expanded', String(expanded));
      list.querySelectorAll('.mm-rank-row').forEach((row, index) => {
        (row as HTMLElement).hidden = !expanded && index >= RANKING_VISIBLE;
      });
      more.textContent = label(expanded);
    });
    host.append(more);
  }

  // ── 漏斗 ────────────────────────────────────────────────────────────────
  function renderFunnel(model: any, host: HTMLElement): void {
    const { spec, rows } = model;
    const categoryField = m.requireField(rows, spec.category, 'category');
    const valueField = m.requireField(rows, spec.value, 'value');
    const stages = rows.map((row: any) => ({
      label: m.labelOf(row[categoryField]),
      value: m.numberOrNull(row[valueField]),
    }));
    if (stages.some((stage: any) => stage.value !== null && (stage.value as number) < 0)) {
      throw new m.ChartConfigError('funnel values must be non-negative');
    }
    const max = Math.max(...stages.map((stage: any) => stage.value ?? 0), 0) || 1;
    const first = stages[0]?.value ?? null;
    const fmt = format.createFormatter(spec);
    const isZh = localeIsChinese();
    const list = div('mm-funnel');
    stages.forEach((stage: any, index: number) => {
      const row = div('mm-funnel-row');
      const track = div('mm-funnel-track');
      const bar = div('mm-funnel-bar');
      bar.style.width = stage.value === null ? '0' : `${Math.max(1, (stage.value as number) / max * 100)}%`;
      bar.style.background = seriesVar(0);
      track.append(bar);
      const share = stage.value !== null && first ? format.percent((stage.value as number) / first) : '\u2014';
      const previous = index > 0 ? stages[index - 1].value : null;
      const step = stage.value !== null && previous ? format.percent((stage.value as number) / previous) : null;
      const tipText = [
        `${stage.label}: ${fmt.full(stage.value)}`,
        `${isZh ? '\u5360\u7B2C\u4E00\u6B65' : 'Of first'} ${share}`,
        ...(step ? [`${isZh ? '\u8F83\u4E0A\u4E00\u6B65' : 'From previous'} ${step}`] : []),
      ].join(' \xB7 ');
      row.append(
        div('mm-funnel-label', stage.label),
        tip(track, tipText),
        div('mm-funnel-value', `${fmt.full(stage.value)}  ${share}`),
      );
      list.append(row);
    });
    host.append(list);
  }

  // ── 热力图 ──────────────────────────────────────────────────────────────
  function axisOrder(rows: any[], field: string, order: string[] | undefined): string[] {
    if (order?.length) return order.map(String);
    return [...new Set(rows.map((row: any) => m.labelOf(row[field])))];
  }

  function renderHeatmap(model: any, host: HTMLElement): void {
    const { spec, rows } = model;
    const xField = m.requireField(rows, spec.x, 'x');
    const yField = m.requireField(rows, spec.y, 'y');
    const valueField = m.requireField(rows, spec.value, 'value');
    const xs = axisOrder(rows, xField, spec.xOrder);
    const ys = axisOrder(rows, yField, spec.yOrder);
    if (xs.length * ys.length > 2000) throw new m.ChartConfigError('a heatmap takes at most 2,000 cells');
    const cells = new Map<string, any>();
    for (const row of rows) {
      const key = `${m.labelOf(row[xField])}\0${m.labelOf(row[yField])}`;
      if (cells.has(key)) {
        throw new m.ChartConfigError(
          `duplicate heatmap cell ${m.labelOf(row[xField])} / ${m.labelOf(row[yField])}`,
        );
      }
      cells.set(key, row);
    }
    const values = rows.map((row: any) => m.numberOrNull(row[valueField])).filter((value: number | null) => value !== null) as number[];
    const [low, high] = spec.colorDomain ?? [Math.min(...values), Math.max(...values)];
    const span = high - low || 1;
    const fmt = format.createFormatter(spec);
    const grid = div('mm-heat');
    grid.style.gridTemplateColumns = `max-content repeat(${xs.length}, minmax(28px, 1fr))`;
    grid.append(div('mm-heat-corner'));
    for (const x of xs) grid.append(div('mm-heat-head', x));
    for (const y of ys) {
      grid.append(div('mm-heat-rowhead', y));
      for (const x of xs) {
        grid.append(heatCell(cells.get(`${x}\0${y}`), { x, y, valueField, low, span, format: fmt, model }));
      }
    }
    host.append(grid);
    const legend2 = div('mm-heat-legend');
    legend2.append(div('', fmt.full(low)), div('mm-heat-scale'), div('', fmt.full(high)));
    host.append(legend2);
  }

  function heatCell(row: any, context: any): Element {
    const value = row ? m.numberOrNull(row[context.valueField]) : null;
    const cell = div('mm-heat-cell');
    if (value === null) {
      cell.classList.add('mm-heat-missing');
      if (context.model.spec.hideMissingCells) cell.classList.add('mm-heat-hidden');
      return tip(cell, `${context.y} \xB7 ${context.x}: \u2014`);
    }
    const share = Math.min(1, Math.max(0, (value - context.low) / context.span));
    cell.style.background = `color-mix(in srgb, var(--chart-1) ${Math.round(12 + share * 88)}%, var(--background))`;
    if (share > 0.55) cell.classList.add('mm-heat-strong');
    if (context.model.spec.showValues) cell.textContent = context.format.full(value);
    const extra = (context.model.spec.tooltipFields ?? []).map(
      ({ field, label }: any) => `${label}: ${m.labelOf(row?.[field])}`,
    );
    return tip(cell, [`${context.y} \xB7 ${context.x}: ${context.format.full(value)}`, ...extra].join(' \xB7 '));
  }

  // ── 直方图 ──────────────────────────────────────────────────────────────
  function histogramBins(model: any): { bins: any[]; proportional: boolean } {
    const { spec, rows } = model;
    if (spec.input === 'binned') {
      const x = spec.x;
      if (!x || typeof x !== 'object' || !(x as any).lower || !(x as any).upper || !(x as any).label) {
        throw new m.ChartConfigError('binned histogram needs x: { lower, upper, label }');
      }
      const yField = m.requireField(rows, spec.y, 'y');
      const bins = rows.map((row: any) => ({
        lower: m.numberOrNull(row[(x as any).lower]) ?? Number.NaN,
        upper: m.numberOrNull(row[(x as any).upper]) ?? Number.NaN,
        label: m.labelOf(row[(x as any).label]),
        count: m.numberOrNull(row[yField]) ?? 0,
      }));
      if (bins.some(
        (bin: any, index: number) => !(bin.lower < bin.upper) || (index > 0 && bin.lower < bins[index - 1].upper),
      )) {
        throw new m.ChartConfigError('bins must be increasing, non-overlapping intervals with lower < upper');
      }
      return { bins, proportional: spec.binLayout === 'proportional' };
    }
    const xField = m.requireField(rows, spec.x, 'x');
    const values = rows.map((row: any) => m.numberOrNull(row[xField])).filter((value: number | null) => value !== null) as number[];
    return { bins: stats.binValues(values), proportional: false };
  }

  function statisticValue(bin: any, total: number, statistic: string): number {
    if (statistic === 'frequency') return total ? bin.count / total : 0;
    if (statistic === 'density') return total ? bin.count / total / (bin.upper - bin.lower) : 0;
    return bin.count;
  }

  const MARGIN = { top: 12, right: 8, bottom: 30, left: 44 };

  function renderHistogram(model: any, host: HTMLElement, width: number, height: number): void {
    const { spec } = model;
    const { bins, proportional } = histogramBins(model);
    const total = bins.reduce((sum: number, bin: any) => sum + bin.count, 0);
    const values = bins.map((bin: any) => statisticValue(bin, total, spec.statistic));
    const fmt = spec.statistic === 'frequency'
      ? { full: (v: number | null) => (v === null ? '\u2014' : format.percent(v)), tick: (v: number) => format.percent(v) }
      : format.createFormatter({});
    const ticks = stats.niceTicks(0, Math.max(...values, 0) || 1);
    const top = ticks[ticks.length - 1] ?? 1;
    const root2 = svg('svg', {
      viewBox: `0 0 ${width} ${height}`,
      width: '100%',
      height,
      role: 'img',
      'aria-label': model.title,
    });
    const bottomMargin = spec.xLabel ? 42 : MARGIN.bottom;
    const plotWidth = width - MARGIN.left - MARGIN.right;
    const plotHeight = Math.max(20, height - MARGIN.top - bottomMargin);
    const y = (value: number) => MARGIN.top + plotHeight - (value / top) * plotHeight;
    for (const tick of ticks) {
      root2.append(
        svg('line', {
          x1: MARGIN.left,
          x2: width - MARGIN.right,
          y1: y(tick),
          y2: y(tick),
          class: 'mm-grid',
        }),
      );
      const label = svg('text', {
        x: MARGIN.left - 6,
        y: y(tick) + 4,
        'text-anchor': 'end',
        class: 'mm-tick',
      });
      label.textContent = fmt.tick(tick);
      root2.append(label);
    }
    const first = bins[0]?.lower ?? 0;
    const last = bins[bins.length - 1]?.upper ?? 1;
    const xOf = (index: number, edge: string) => (proportional
      ? MARGIN.left + ((bins[index][edge] - first) / (last - first || 1)) * plotWidth
      : MARGIN.left + ((index + (edge === 'upper' ? 1 : 0)) / bins.length) * plotWidth);
    const labelEvery = Math.max(1, Math.ceil((bins.length * 56) / plotWidth));
    bins.forEach((bin: any, index: number) => {
      const left = xOf(index, 'lower') + 1;
      const barWidth = Math.max(1, xOf(index, 'upper') - xOf(index, 'lower') - 2);
      const name = bin.label ?? `${fmt.tick(bin.lower)}\u2013${fmt.tick(bin.upper)}`;
      const rect = svg('rect', {
        x: left,
        y: y(values[index]),
        width: barWidth,
        height: Math.max(0, MARGIN.top + plotHeight - y(values[index])),
        rx: 2,
        fill: seriesVar(0),
      });
      root2.append(
        tip(
          rect,
          `${name}: ${fmt.full(values[index])}${spec.statistic && spec.statistic !== 'count' ? ` (n = ${bin.count})` : ''}`,
        ),
      );
      if (spec.showValues) {
        const text2 = svg('text', {
          x: left + barWidth / 2,
          y: y(values[index]) - 4,
          'text-anchor': 'middle',
          class: 'mm-tick',
        });
        text2.textContent = fmt.full(values[index]);
        root2.append(text2);
      }
      if (index % labelEvery !== 0) return;
      const label = svg('text', {
        x: left + barWidth / 2,
        y: height - bottomMargin + 14,
        'text-anchor': 'middle',
        class: 'mm-tick',
      });
      label.textContent = name;
      root2.append(label);
    });
    if (spec.xLabel) {
      const label = svg('text', {
        x: MARGIN.left + plotWidth / 2,
        y: height - 6,
        'text-anchor': 'middle',
        class: 'mm-axis-title',
      });
      label.textContent = spec.xLabel;
      root2.append(label);
    }
    host.append(root2);
  }

  // ── 桑基图 ──────────────────────────────────────────────────────────────
  function sankeyGraph(model: any): any {
    const { spec, rows } = model;
    const stages = spec.stages;
    if (!Array.isArray(stages) || stages.length < 2 || stages.length > 4) {
      throw new m.ChartConfigError('spec.stages must list 2 to 4 columns');
    }
    stages.forEach((stage: string, index: number) => m.requireField(rows, stage, `stages[${index}]`));
    const valueField = m.requireField(rows, spec.value, 'value');
    const columns = stages.map(() => new Map<string, any>());
    const links = new Map<string, any>();
    const paths = new Set<string>();
    for (const row of rows) {
      const value = m.numberOrNull(row[valueField]);
      if (value === null || value <= 0) {
        throw new m.ChartConfigError('sankey values must be positive numbers');
      }
      const labels = stages.map((stage: string) => m.labelOf(row[stage]));
      if (labels.some((label) => !label)) {
        throw new m.ChartConfigError('sankey stage values must be non-empty text');
      }
      const path = labels.join('\0');
      if (paths.has(path)) throw new m.ChartConfigError(`duplicate sankey path ${labels.join(' \u2192 ')}`);
      paths.add(path);
      const nodes = labels.map((label, stage) => {
        const key = `${stage}:${label}`;
        const node = columns[stage].get(key) ?? {
          key,
          stage,
          label,
          value: 0,
          y: 0,
          height: 0,
          inOffset: 0,
          outOffset: 0,
          color: '',
        };
        columns[stage].set(key, node);
        return node;
      });
      nodes.forEach((node) => { node.value += value; });
      for (let index = 0; index + 1 < nodes.length; index += 1) {
        const key = `${nodes[index].key}\0${nodes[index + 1].key}`;
        const link = links.get(key) ?? { source: nodes[index], target: nodes[index + 1], value: 0 };
        link.value += value;
        links.set(key, link);
      }
    }
    return { nodes: columns.map((column) => [...column.values()]), links: [...links.values()] };
  }

  const NODE_WIDTH = 10;
  const NODE_GAP = 8;

  function layoutSankey(graph: any, height: number): number {
    const maxNodes = Math.max(...graph.nodes.map((column: any[]) => column.length));
    const gap = maxNodes > 1
      ? Math.max(0, Math.min(NODE_GAP, (height - maxNodes) / (maxNodes - 1), (height * 0.6) / (maxNodes - 1)))
      : NODE_GAP;
    const scale = Math.max(
      0,
      Math.min(
        ...graph.nodes.map((column: any[]) => {
          const total = column.reduce((sum: number, node: any) => sum + node.value, 0);
          const available = Math.max(0, height - gap * Math.max(0, column.length - 1));
          return available / (total || 1);
        }),
      ),
    );
    graph.nodes[0].forEach((node: any, index: number) => { node.color = seriesVar(index); });
    for (const column of graph.nodes) {
      for (const node of column) node.height = Math.max(1, node.value * scale);
      const used = column.reduce((sum: number, node: any) => sum + node.height, 0) + gap * Math.max(0, column.length - 1);
      let y = Math.max(0, (height - used) / 2);
      for (const node of column) {
        node.y = y;
        y += node.height + gap;
      }
    }
    for (const link of graph.links) if (!link.target.color) link.target.color = link.source.color;
    graph.links.sort((a: any, b: any) => a.source.y - b.source.y || a.target.y - b.target.y);
    return scale;
  }

  function renderSankey(model: any, host: HTMLElement, width: number, height: number): void {
    const graph = sankeyGraph(model);
    const scale = layoutSankey(graph, Math.max(16, height - 8));
    const total = graph.nodes[0].reduce((sum: number, node: any) => sum + node.value, 0);
    const stageX = (stage: number) => 2 + ((width - NODE_WIDTH - 4) * stage) / (graph.nodes.length - 1);
    const fmt = format.createFormatter({});
    const root2 = svg('svg', {
      viewBox: `0 0 ${width} ${height}`,
      width: '100%',
      height,
      role: 'img',
      'aria-label': model.title,
    });
    for (const link of graph.links) {
      const thickness = Math.max(1, link.value * scale);
      const x0 = stageX(link.source.stage) + NODE_WIDTH;
      const x1 = stageX(link.target.stage);
      const y0 = 4 + link.source.y + Math.min(Math.max(0, link.source.height - thickness / 2), link.source.outOffset + thickness / 2);
      const y1 = 4 + link.target.y + Math.min(Math.max(0, link.target.height - thickness / 2), link.target.inOffset + thickness / 2);
      link.source.outOffset += thickness;
      link.target.inOffset += thickness;
      const middle = (x0 + x1) / 2;
      const path = svg('path', {
        d: `M${x0},${y0} C${middle},${y0} ${middle},${y1} ${x1},${y1}`,
        fill: 'none',
        stroke: link.source.color,
        'stroke-opacity': 0.35,
        'stroke-width': thickness,
        class: 'mm-sankey-link',
      });
      root2.append(
        tip(
          path,
          `${link.source.label} \u2192 ${link.target.label}: ${fmt.full(link.value)} (${format.percent(link.value / total)})`,
        ),
      );
    }
    for (const column of graph.nodes) {
      for (const node of column) {
        const x = stageX(node.stage);
        root2.append(
          tip(
            svg('rect', {
              x,
              y: 4 + node.y,
              width: NODE_WIDTH,
              height: node.height,
              rx: 2,
              fill: node.color,
            }),
            `${node.label}: ${fmt.full(node.value)}`,
          ),
        );
        if (node.height < 11) continue;
        const last = node.stage === graph.nodes.length - 1;
        const text2 = svg('text', {
          x: last ? x - 6 : x + NODE_WIDTH + 6,
          y: 4 + node.y + node.height / 2 + 4,
          'text-anchor': last ? 'end' : 'start',
          class: 'mm-sankey-label',
        });
        text2.textContent = `${node.label} ${fmt.tick(node.value)}`;
        root2.append(text2);
      }
    }
    host.append(root2);
  }

  return { renderRanking, renderFunnel, renderHeatmap, renderHistogram, renderSankey };
}
