export function formatTokenCount(value: number, locale: string, lowerBound = false): string {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  if (value < 1000) return number.format(value);
  const millions = value >= 1_000_000 || (!lowerBound && Math.round(value / 10) >= 100_000);
  const scale = millions ? 1_000_000 : 1000;
  const compact = lowerBound ? Math.floor(value / (scale / 100)) / 100 : value / scale;
  return `${number.format(compact)}${millions ? "M" : "K"}`;
}
