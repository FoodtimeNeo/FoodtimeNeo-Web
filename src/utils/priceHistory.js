import { formatPrice } from './mediaUrl.js';

export const PRICE_UNITS = Object.freeze({
  unspecified: '元',
  serving: '份',
  piece: '个',
  bowl: '碗',
  jin: '斤',
  '100g': '100克',
  kg: '公斤',
});
export function recordedPrice(price, unit) {
  if (price === null || price === undefined) return '价格未知';
  if (!unit || unit === 'unspecified') return `${formatPrice(price)} 元`;
  return `${formatPrice(price)}/${PRICE_UNITS[unit] || '元'}`;
}

export function axisAmount(value) {
  if (value >= 100000000) return `${Number((value / 100000000).toFixed(2))}亿`;
  if (value >= 10000) return `${Number((value / 10000).toFixed(2))}万`;
  return value.toFixed(2);
}

/** One run per uninterrupted unit/known-price interval; equal adjacent observations add no marker. */
export function priceRuns(history) {
  if (!history?.records?.length) return [];
  const start = history.windowStart ? Date.parse(history.windowStart) : null;
  const end = Date.parse(history.windowEnd);
  const runs = [];
  let active = null;
  for (const entry of history.records) {
    const time = Math.max(start ?? -Infinity, Date.parse(entry.recordedAt));
    if (active && (entry.price === null || entry.priceUnit !== active.unit)) {
      active.end = time;
      active = null;
    }
    if (entry.price === null) continue;
    const price = Number(entry.price);
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(time))
      continue;
    if (!active) {
      active = { unit: entry.priceUnit, start: time, end, points: [] };
      runs.push(active);
    }
    const last = active.points.at(-1);
    if (!last || Math.round(last.price * 100) !== Math.round(price * 100))
      active.points.push({ entry, time, price });
  }
  return runs;
}

export function stepCoordinates(run, width = 360, height = 210, axisSize = 12) {
  const prices = run.points.map((p) => p.price);
  const rawMin = prices.length ? Math.min(...prices) : 0;
  const rawMax = prices.length ? Math.max(...prices) : 1;
  let minimum;
  let maximum;
  if (rawMax === rawMin) {
    if (rawMax === 0) {
      minimum = 0;
      maximum = 2;
    } else {
      const pad =
        rawMax < 2
          ? Number(Math.max(0.5, rawMax * 0.5).toFixed(2))
          : Math.max(1, Math.ceil(rawMax * 0.15));
      minimum = Math.max(0, Number((rawMax - pad).toFixed(2)));
      maximum = Number((rawMax + pad).toFixed(2));
    }
  } else {
    const spread = rawMax - rawMin;
    const pad = Math.max(0.5, Number((spread * 0.25).toFixed(2)));
    minimum = Math.max(0, Number((rawMin - pad).toFixed(2)));
    maximum = Number((rawMax + pad).toFixed(2));
  }
  const mid = Number(((minimum + maximum) / 2).toFixed(2));
  const ticks = [minimum, mid, maximum];
  const labelLength = Math.max(
    ...ticks.map((value) => axisAmount(value).length),
  );
  const left = Math.min(
    width - 80,
    Math.max(46, labelLength * (axisSize * 0.72) + 14),
  );
  const right = width - 16;
  const top = 18;
  const bottom = height - 32;
  const span = Math.max(1, run.end - run.start);
  const valueSpan = Math.max(0.01, maximum - minimum);
  const x = (time) => left + ((time - run.start) / span) * (right - left);
  const y = (price) =>
    bottom - ((price - minimum) / valueSpan) * (bottom - top);
  const points = run.points.map((p) => ({ ...p, x: x(p.time), y: y(p.price) }));
  let path = '';
  for (const [i, point] of points.entries())
    path += i ? ` H ${point.x} V ${point.y}` : `M ${point.x} ${point.y}`;
  if (points.length) path += ` H ${right}`;
  const areaPath = points.length
    ? `${path} V ${bottom} H ${points[0].x} Z`
    : '';
  const endPoint = points.length
    ? { x: right, y: points.at(-1).y, price: points.at(-1).price }
    : null;
  return {
    path,
    areaPath,
    points,
    endPoint,
    left,
    right,
    top,
    bottom,
    minimum,
    maximum,
    ticks,
  };
}
