// Chart.js 插件 —— 对应 MiniMax GenUI 的 `src/gen-ui-sandbox/widgets/chart/plugins.ts`。
//
// 五个插件：参考线与参考带、数值标签、误差棒、箱线图叠层、圆环中心文字。

export function chartPluginsModule() {
  /** 刻度值 → 像素坐标（分类轴传字符串标签，数值轴传数字）。 */
  function pixel(scale: any, value: unknown): number | null {
    if (!scale) return null;
    if (typeof value === 'string') {
      const index = (scale.getLabels?.() ?? []).indexOf(value);
      return index < 0 ? null : scale.getPixelForValue(index);
    }
    return scale.getPixelForValue(value as number);
  }

  function linePixel(chart: any, line: any): number | null {
    const scale = chart.scales[line.axis];
    if (!line.between) return pixel(scale, line.value);
    const start = pixel(scale, line.between[0]);
    const end = pixel(scale, line.between[1]);
    if (start === null || end === null) return null;
    return start + (end - start) * (line.fraction ?? 0.5);
  }

  function drawLabel(ctx: any, text: string, x: number, y: number, color: string): void {
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  const referencesPlugin = {
    id: 'minimaxReferences',
    beforeDatasetsDraw(chart: any, _args: any, options: any) {
      if (!options?.bands?.length) return;
      const { ctx, chartArea: area } = chart;
      ctx.save();
      for (const band of options.bands) {
        const from = pixel(chart.scales[band.axis], band.from);
        const to = pixel(chart.scales[band.axis], band.to);
        if (from === null || to === null) continue;
        ctx.fillStyle = options.bandColor;
        if (band.axis === 'y') {
          ctx.fillRect(area.left, Math.min(from, to), area.width, Math.abs(to - from));
        } else {
          ctx.fillRect(Math.min(from, to), area.top, Math.abs(to - from), area.height);
        }
        ctx.font = `11px ${chart.options.font?.family ?? 'sans-serif'}`;
        if (band.axis === 'y') {
          ctx.textAlign = 'left';
          drawLabel(ctx, band.label, area.left + 4, Math.min(from, to) + 12, options.textColor);
        } else {
          const left = Math.min(from, to);
          const right = Math.max(from, to);
          const width = ctx.measureText(band.label).width;
          const alignRight = left + 4 + width > area.right;
          ctx.textAlign = alignRight ? 'right' : 'left';
          const labelX = alignRight ? Math.min(area.right - 2, right - 4) : Math.max(area.left + 2, left + 4);
          drawLabel(ctx, band.label, labelX, area.top + 12, options.textColor);
        }
      }
      ctx.restore();
    },
    afterDatasetsDraw(chart: any, _args: any, options: any) {
      if (!options) return;
      const { ctx, chartArea: area } = chart;
      ctx.save();
      ctx.font = `11px ${chart.options.font?.family ?? 'sans-serif'}`;
      ctx.strokeStyle = options.color;
      ctx.setLineDash([4, 3]);
      for (const line of options.lines ?? []) {
        const at = linePixel(chart, line);
        if (at === null) continue;
        ctx.beginPath();
        if (line.axis === 'y') {
          ctx.moveTo(area.left, at);
          ctx.lineTo(area.right, at);
        } else {
          ctx.moveTo(at, area.top);
          ctx.lineTo(at, area.bottom);
        }
        ctx.stroke();
        if (line.axis === 'y') {
          ctx.textAlign = 'right';
          const y = at - 4 < area.top + 11 ? Math.min(area.bottom - 2, at + 12) : at - 4;
          drawLabel(ctx, line.label, area.right - 2, y, options.textColor);
        } else {
          const pad = 4;
          const width = ctx.measureText(line.label).width;
          const fitsRight = at + pad + width <= area.right;
          const alignRight = !fitsRight && at - area.left >= area.right - at;
          ctx.textAlign = alignRight ? 'right' : 'left';
          const labelX = alignRight ? Math.min(area.right - 2, at - pad) : Math.max(area.left + 2, at + pad);
          drawLabel(ctx, line.label, labelX, area.top + 12, options.textColor);
        }
      }
      ctx.setLineDash([]);
      for (const point of options.points ?? []) {
        const element2 = chart.getDatasetMeta(point.datasetIndex)?.data?.[point.index];
        if (!element2) continue;
        const { x, y } = element2.tooltipPosition();
        ctx.fillStyle = options.textColor;
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.textAlign = x > area.left + area.width / 2 ? 'right' : 'left';
        drawLabel(
          ctx,
          point.label,
          x + (ctx.textAlign === 'right' ? -6 : 6),
          Math.max(area.top + 10, y - 8),
          options.textColor,
        );
      }
      ctx.restore();
    },
  };

  const valueLabelsPlugin = {
    id: 'minimaxValueLabels',
    afterDatasetsDraw(chart: any, _args: any, options: any) {
      if (!options?.enabled) return;
      const { ctx } = chart;
      const horizontal = chart.options.indexAxis === 'y';
      ctx.save();
      ctx.font = `11px ${chart.options.font?.family ?? 'sans-serif'}`;
      ctx.fillStyle = options.color;
      chart.data.datasets.forEach((dataset: any, datasetIndex: number) => {
        const meta = chart.getDatasetMeta(datasetIndex);
        if (meta.hidden || dataset.mmNoLabels) return;
        meta.data.forEach((element2: any, index: number) => {
          const raw = dataset.data[index];
          const value = Array.isArray(raw)
            ? raw[1] - raw[0]
            : (typeof raw === 'object' && raw !== null ? raw.y : raw);
          if (typeof value !== 'number' || !Number.isFinite(value)) return;
          const text2 = options.format(value, datasetIndex, index);
          const position = element2.tooltipPosition();
          ctx.textAlign = horizontal && !options.stacked ? 'left' : 'center';
          ctx.textBaseline = options.stacked ? 'middle' : (horizontal ? 'middle' : 'bottom');
          const hasBase = typeof element2.base === 'number' && Number.isFinite(element2.base);
          const x = options.stacked && horizontal && hasBase && typeof element2.x === 'number'
            ? (element2.x + element2.base) / 2
            : (!options.stacked && horizontal ? position.x + 4 : position.x);
          const y = options.stacked && !horizontal && hasBase && typeof element2.y === 'number'
            ? (element2.y + element2.base) / 2
            : (!options.stacked && !horizontal ? position.y - 4 : position.y);
          ctx.fillText(text2, x, y);
        });
      });
      ctx.restore();
    },
  };

  const errorBarsPlugin = {
    id: 'minimaxErrorBars',
    afterDatasetsDraw(chart: any, _args: any, options: any) {
      if (!options?.ranges) return;
      const { ctx } = chart;
      const horizontal = chart.options.indexAxis === 'y';
      const valueScale = chart.scales[horizontal ? 'x' : 'y'];
      ctx.save();
      ctx.strokeStyle = options.color;
      ctx.lineWidth = 1.2;
      for (const [key, ranges] of Object.entries(options.ranges as Record<string, any>)) {
        const meta = chart.getDatasetMeta(Number(key));
        if (meta.hidden) continue;
        ranges.forEach((range: number[] | null, index: number) => {
          const element2 = meta.data[index];
          if (!range || !element2) return;
          const low = valueScale.getPixelForValue(range[0]);
          const high = valueScale.getPixelForValue(range[1]);
          const center = horizontal ? element2.y : element2.x;
          ctx.beginPath();
          if (horizontal) {
            ctx.moveTo(low, center);
            ctx.lineTo(high, center);
            ctx.moveTo(low, center - 4);
            ctx.lineTo(low, center + 4);
            ctx.moveTo(high, center - 4);
            ctx.lineTo(high, center + 4);
          } else {
            ctx.moveTo(center, low);
            ctx.lineTo(center, high);
            ctx.moveTo(center - 4, low);
            ctx.lineTo(center + 4, low);
            ctx.moveTo(center - 4, high);
            ctx.lineTo(center + 4, high);
          }
          ctx.stroke();
        });
      }
      ctx.restore();
    },
  };

  const boxPlotPlugin = {
    id: 'minimaxBoxPlot',
    afterDatasetsDraw(chart: any, _args: any, options: any) {
      if (!options?.boxes) return;
      const { ctx } = chart;
      const meta = chart.getDatasetMeta(0);
      const scale = chart.scales.y;
      ctx.save();
      options.boxes.forEach((box: any, index: number) => {
        const element2 = meta.data[index];
        if (!box || !element2) return;
        const half = (element2.width ?? 20) / 2;
        const x = element2.x;
        ctx.strokeStyle = options.color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (const [from, to] of [[box.whiskerHigh, box.q3], [box.whiskerLow, box.q1]]) {
          ctx.moveTo(x, scale.getPixelForValue(from));
          ctx.lineTo(x, scale.getPixelForValue(to));
          ctx.moveTo(x - half / 2, scale.getPixelForValue(from));
          ctx.lineTo(x + half / 2, scale.getPixelForValue(from));
        }
        ctx.stroke();
        ctx.strokeStyle = options.medianColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - half, scale.getPixelForValue(box.median));
        ctx.lineTo(x + half, scale.getPixelForValue(box.median));
        ctx.stroke();
        ctx.fillStyle = options.color;
        for (const outlier of box.outliers) {
          ctx.beginPath();
          ctx.arc(x, scale.getPixelForValue(outlier), 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.restore();
    },
  };

  const centerTextPlugin = {
    id: 'minimaxCenterText',
    afterDraw(chart: any, _args: any, options: any) {
      if (!options?.value) return;
      const meta = chart.getDatasetMeta(0);
      const arc = meta?.data?.[0];
      if (!arc) return;
      const { ctx } = chart;
      const family = chart.options.font?.family ?? 'sans-serif';
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = options.color;
      ctx.font = `600 18px ${family}`;
      ctx.fillText(options.value, arc.x, arc.y - (options.label ? 8 : 0));
      if (options.label) {
        ctx.fillStyle = options.muted;
        ctx.font = `12px ${family}`;
        ctx.fillText(options.label, arc.x, arc.y + 12);
      }
      ctx.restore();
    },
  };

  const CHART_PLUGINS = [
    referencesPlugin,
    valueLabelsPlugin,
    errorBarsPlugin,
    boxPlotPlugin,
    centerTextPlugin,
  ];

  return { CHART_PLUGINS };
}
