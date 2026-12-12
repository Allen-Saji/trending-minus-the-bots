export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/** Population standard deviation. */
export function stddev(values: readonly number[]): number {
  const m = mean(values);
  let squares = 0;
  for (const v of values) squares += (v - m) ** 2;
  return Math.sqrt(squares / values.length);
}

/**
 * Coefficient of variation (stddev / mean). Low values mean regular, machine-like
 * series. Null when the series is too short or its mean is zero.
 */
export function coefficientOfVariation(values: readonly number[], minLength = 2): number | null {
  if (values.length < minLength) return null;
  const m = mean(values);
  if (m === 0) return null;
  return stddev(values) / m;
}

/** Share of values that fall in the most populated bucket. */
export function dominantBucketShare<T>(values: readonly T[], bucketOf: (value: T) => string | number): number | null {
  if (values.length === 0) return null;
  const counts = new Map<string | number, number>();
  let top = 0;
  for (const v of values) {
    const key = bucketOf(v);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > top) top = count;
  }
  return top / values.length;
}
