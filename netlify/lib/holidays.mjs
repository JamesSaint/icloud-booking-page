// UK bank holidays from GOV.UK, cached for a day per function instance.
// region: "uk" (England and Wales, Scotland and Northern Ireland combined), one of
// "england-and-wales" | "scotland" | "northern-ireland", a comma-separated list, or "" (off).
import { zonedToUtc } from '../../public/assets/lib/slots.js';

const DAY = 86_400_000;
const ALL = ['england-and-wales', 'scotland', 'northern-ireland'];
const cache = new Map();

export function regionsFor(region) {
  const list = String(region || '').split(',').map((r) => r.trim().toLowerCase()).filter(Boolean);
  return [...new Set(list.flatMap((r) => (r === 'uk' ? ALL : [r])))];
}

export async function bankHolidays(region, now = Date.now()) {
  const regions = regionsFor(region);
  if (!regions.length) return [];
  const key = regions.join(',');
  const hit = cache.get(key);
  if (hit && now - hit.at < DAY) return hit.days;
  const res = await fetch('https://www.gov.uk/bank-holidays.json', { signal: AbortSignal.timeout(8000) });
  const data = await res.json();
  const dates = new Set(regions.flatMap((r) => (data[r]?.events ?? []).map((e) => e.date)));
  if (!dates.size) throw new Error('No bank holidays from GOV.UK');
  const days = [...dates].map((date) => {
    const [y, m, d] = date.split('-').map(Number);
    return [zonedToUtc('Europe/London', y, m, d, 0, 0), zonedToUtc('Europe/London', y, m, d + 1, 0, 0)];
  });
  cache.set(key, { at: now, days });
  return days;
}
