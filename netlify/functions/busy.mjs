// GET /api/busy: busy times for the booking page. Start and end only, never titles.
import { config as booking, settings, corsFor } from '../lib/config.mjs';
import { listCalendars, busyBetween } from '../lib/caldav.mjs';
import { bankHolidays } from '../lib/holidays.mjs';

const DAY = 86_400_000;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export function createBusyHandler(env = process.env, holidays = bankHolidays) {
  return async (req) => {
    const s = settings(env);
    const headers = { ...corsFor(req, s, 'GET, OPTIONS'), 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'GET') return new Response('{"error":"method"}', { status: 405, headers });
    if (!s.configured) return new Response('{"error":"not-configured"}', { status: 503, headers: { ...headers, 'Cache-Control': 'no-store' } });
    const now = Date.now();
    const end = now + (booking.horizonDays + 2) * DAY;
    try {
      const calendars = (await listCalendars(s.caldav)).filter((cal) => s.busyCalendars.includes(cal.name.toLowerCase()));
      if (!calendars.length) throw new Error('no calendar matches BUSY_CALENDARS / BOOKING_CALENDAR');
      const busy = await busyBetween(s.caldav, calendars, now, end, booking.timezone);
      try { busy.push(...(await holidays(booking.bankHolidays, now)).filter(([a, b]) => b > now && a < end)); }
      catch { /* holidays are a convenience: never block booking on them */ }
      busy.sort((a, b) => a[0] - b[0]);
      return new Response(JSON.stringify({ busy: busy.map(([a, b]) => [iso(a), iso(b)]) }), { status: 200, headers });
    } catch (err) {
      console.error('busy failed:', err instanceof Error ? err.message : 'unknown');
      return new Response('{"error":"calendar"}', { status: 502, headers: { ...headers, 'Cache-Control': 'no-store' } });
    }
  };
}

export default createBusyHandler();
export const config = { path: '/api/busy' };
