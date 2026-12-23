// 数值格式化 —— 对应 MiniMax GenUI 的 `src/gen-ui-sandbox/widgets/chart/format.ts`。
//
// 轴刻度用紧凑记法（12.3K），提示框用完整记法；货币与小数位按 spec 走。

export function chartFormatModule() {
  function locale(): string {
    const api = (window as unknown as { minimax?: { locale?: string } }).minimax;
    return api?.locale ?? navigator.language;
  }

  function digits(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 15 ? value : undefined;
  }

  function numberFormatOptions(spec: any): Record<string, unknown> {
    const format = spec.valueFormat ?? {};
    const style = format.style ?? (spec.currency ? 'currency' : 'decimal');
    const options: Record<string, unknown> = { style };
    if (style === 'currency') options.currency = format.currency ?? spec.currency ?? 'CNY';
    const min = digits(format.minimumFractionDigits);
    const max = digits(format.maximumFractionDigits) ?? digits(spec.valueDecimals);
    if (min !== undefined) options.minimumFractionDigits = min;
    if (max !== undefined) options.maximumFractionDigits = Math.max(max, min ?? 0);
    if (min === undefined && max === undefined && style !== 'currency') options.maximumSignificantDigits = 6;
    return options;
  }

  function createFormatter(spec: any): { full: (value: number | null) => string; tick: (value: number) => string } {
    const options = numberFormatOptions(spec);
    let full: Intl.NumberFormat;
    let tick: Intl.NumberFormat;
    try {
      full = new Intl.NumberFormat(locale(), options as Intl.NumberFormatOptions);
      tick = new Intl.NumberFormat(locale(), {
        style: options.style as string,
        currency: options.currency as string,
        notation: 'compact',
        maximumFractionDigits: 1,
      } as Intl.NumberFormatOptions);
    } catch {
      full = new Intl.NumberFormat(locale(), { maximumSignificantDigits: 6 });
      tick = new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 });
    }
    return {
      full: (value) => (value === null ? '\u2014' : full.format(value)),
      tick: (value) => tick.format(value),
    };
  }

  function createSignedFormatter(spec: any): (value: number) => string {
    const options = { ...numberFormatOptions(spec), signDisplay: 'exceptZero' };
    try {
      const format = new Intl.NumberFormat(locale(), options as Intl.NumberFormatOptions);
      return (value) => format.format(value);
    } catch {
      return (value) => (value > 0 ? `+${value}` : String(value));
    }
  }

  function percent(value: number): string {
    return new Intl.NumberFormat(locale(), { style: 'percent', maximumFractionDigits: 1 }).format(value);
  }

  return { locale, createFormatter, createSignedFormatter, percent };
}
