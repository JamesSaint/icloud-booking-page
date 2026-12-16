// /api/cancel?b=<id>&t=<token>: GET describes the booking (for the change and cancel
// pages), POST cancels it. Deleting as organiser makes iCloud email the guest a cancellation.
import { config as booking, settings, corsFor, originAllowed } from '../lib/config.mjs';
import { listCalendars, getEvent, deleteEvent, eventTimes } from '../lib/caldav.mjs';
import { tokenOk } from '../lib/token.mjs';

export function createCancelHandler(env = process.env, now = () => Date.now()) {
  return async (req) => {
    const s = settings(env);
    const headers = { ...corsFor(req, s, 'GET, POST, OPTIONS'), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'GET' && req.method !== 'POST') return reply(405, { error: 'method' });
    if (req.method === 'POST' && !originAllowed(req, s)) return reply(403, { error: 'origin' });
    const q = new URL(req.url).searchParams;
    const id = q.get('b') ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id) || !s.secret || !tokenOk(s.secret, id, q.get('t') ?? '')) return reply(404, { error: 'not-found' });
    if (!s.configured) return reply(503, { error: 'not-configured' });
    try {
      const target = (await listCalendars(s.caldav)).find((cal) => cal.name.toLowerCase() === s.bookingCalendar);
      if (!target) return reply(503, { error: 'calendar-missing' });
      const uid = `${id}@booking`;
      const ics = await getEvent(s.caldav, target, uid);
      if (!ics) return reply(410, { error: 'gone' });
      const ev = ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/)?.[0] ?? '';
      const field = (n) => ev.match(new RegExp(`^${n}[^:\\r\\n]*:(.+)$`, 'm'))?.[1].trim() ?? '';
      const unesc = (v) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
      const times = eventTimes(ics, booking.timezone);
      const start = times?.start ?? NaN;
      const minutes = times ? Math.round((times.end - times.start) / 60_000) : 0;
      const summary = unesc(field('SUMMARY'));
      const where = unesc(field('LOCATION'));
      const join = /^https:\/\/\S+$/.test(where) ? where : '';
      if (Number.isFinite(start) && start < now()) return reply(410, { error: 'past', summary, start });
      if (req.method === 'GET') return reply(200, { summary, start, minutes, join });
      await deleteEvent(s.caldav, target, uid);
      return reply(200, { ok: true, summary, start });
    } catch (err) {
      console.error('cancel failed:', err instanceof Error ? err.message : 'unknown');
      return reply(502, { error: 'calendar' });
    }
  };
}

export default createCancelHandler();
export const config = { path: '/api/cancel' };
