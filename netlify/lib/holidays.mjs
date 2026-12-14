// UK bank holidays from GOV.UK, cached for a day per function instance.
// region: "england-and-wales" | "scotland" | "northern-ireland" | "" (off).
import { zonedToUtc } from '../../public/assets/lib/slots.js';

const DAY = 86_400_000;
const cache = new Map();

export async function bankHolidays(region, now = Date.now()) {
  if (!region) return [];
  const hit = cache.get(region);
  if (hit && now - hit.at < DAY) return hit.days;
  const res = await fetch('https://www.gov.uk/bank-holidays.json', { signal: AbortSignal.timeout(8000) });
  const data = await res.json();
  const days = (data[region]?.events ?? []).map((e) => {
    const [y, m, d] = e.date.split('-').map(Number);
    return [zonedToUtc('Europe/London', y, m, d, 0, 0), zonedToUtc('Europe/London', y, m, d + 1, 0, 0)];
  });
  cache.set(region, { at: now, days });
  return days;
}
