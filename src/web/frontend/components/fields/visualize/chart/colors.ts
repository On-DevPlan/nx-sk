// 图表调色板 —— 对应 MiniMax GenUI 的 `src/gen-ui-sandbox/widgets/chart/colors.ts`。
//
// 卡片里可以写 `colors: { "销售额": "var(--chart-2)" }` 这样的逐系列配色；
// 写不出合法色值就退回调色板顺序取色。语义色（正/负/中性）单独一组。

export function chartColorsModule() {
  const TOKEN_VARIABLES: Record<string, [string, string]> = {
    'var(--chart-1)': ['--chart-1', '#3b82f6'],
    'var(--chart-2)': ['--chart-2', '#10b981'],
    'var(--chart-3)': ['--chart-3', '#f59e0b'],
    'var(--chart-4)': ['--chart-4', '#8b5cf6'],
    'var(--chart-5)': ['--chart-5', '#ef4444'],
    'var(--chart-6)': ['--chart-6', '#14b8a6'],
    'var(--chart-7)': ['--category-orange', '#ff8d28'],
    'var(--chart-8)': ['--category-cyan', '#00c0e8'],
    'var(--positive)': ['--success', '#1a7f4b'],
    'var(--negative)': ['--destructive', '#e5484d'],
    'var(--secondary)': ['--muted-foreground', '#6b6e73'],
    'var(--text)': ['--foreground', '#1d1e20'],
  };
  const SERIES_TOKENS = Object.keys(TOKEN_VARIABLES).slice(0, 8);
  const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;

  function resolveColor(variable: string, fallback: string): string {
    const probe = document.createElement('span');
    probe.hidden = true;
    document.documentElement.appendChild(probe);
    probe.style.color = `var(${variable}, ${fallback})`;
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value || fallback;
  }

  function resolveToken(token: string): string {
    const entry = TOKEN_VARIABLES[token];
    if (!entry) return token;
    return resolveColor(entry[0], entry[1]);
  }

  function readPalette() {
    const series = SERIES_TOKENS.map(resolveToken);
    return {
      series: (index: number) => series[index % series.length],
      token: (value: unknown) => {
        if (!value || typeof value !== 'string') return null;
        const trimmed = value.trim();
        if (HEX.test(trimmed)) return trimmed;
        return trimmed in TOKEN_VARIABLES ? resolveToken(trimmed) : null;
      },
      positive: resolveToken('var(--positive)'),
      negative: resolveToken('var(--negative)'),
      neutral: resolveColor('--muted-foreground', '#6b6e73'),
      grid: resolveColor('--chart-grid', '#e5e6e8'),
      axis: resolveColor('--chart-axis', '#8a8d93'),
      text: resolveColor('--foreground', '#1d1e20'),
      muted: resolveColor('--muted-foreground', '#6b6e73'),
      background: resolveColor('--background', '#ffffff'),
      tooltip: resolveColor('--tooltip-bg', '#1d1e20'),
    };
  }

  /** 给颜色加透明度（rgba 与 hex 两种输入都吃）。 */
  function withAlpha3(color: string, alpha: number): string {
    const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(color);
    if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
    const hex = HEX.exec(color) ? color.slice(1) : null;
    if (!hex) return color;
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    const value = Number.parseInt(full, 16);
    return `rgba(${value >> 16 & 255}, ${value >> 8 & 255}, ${value & 255}, ${alpha})`;
  }

  function seriesColor(palette: any, colors: Record<string, unknown> | undefined, name: string, index: number): string {
    return palette.token(colors?.[name]) ?? palette.series(index);
  }

  return { TOKEN_VARIABLES, readPalette, withAlpha3, seriesColor, resolveColor };
}
