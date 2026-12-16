// POST /api/reschedule { b, t, start }: moves a booking to a new start time, keeping its
// length, guest, meeting link and notes. Uses the same signed link as /api/cancel.
// Rewriting the event as organiser makes iCloud email the guest the updated invite.
import { config as booking, settings, corsFor, originAllowed } from '../lib/config.mjs';
import { freeSlots } from '../../public/assets/lib/slots.js';
import { listCalendars, getEvent, replaceEvent, hasClash, bookedEvents, eventTimes } from '../lib/caldav.mjs';
import { bankHolidays } from '../lib/holidays.mjs';
import { tokenOk } from '../lib/token.mjs';

const MIN = 60_000;
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Replace one property (with any folded continuation lines), or add it after UID. */
function setProp(ev, name, value) {
  const line = new RegExp(`^${name}(?:[;:][^\\r\\n]*)(?:\\r?\\n[ \\t][^\\r\\n]*)*$`, 'm');
  if (line.test(ev)) return ev.replace(line, `${name}:${value}`);
  return ev.replace(/^(UID:[^\r\n]*(?:\r?\n[ \t][^\r\n]*)*)$/m, `$1\r\n${name}:${value}`);
}

/**
 * The stored event moved to [start, end), with a new DTSTAMP and a higher SEQUENCE.
 * Only the VEVENT changes: a VTIMEZONE block keeps its own DTSTART lines.
 */
export function moved(ics, start, end, now) {
  const m = ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/);
  if (!m) throw new Error('no VEVENT');
  const ev = m[0];
  const sequence = Number(ev.replace(/\r?\n[ \t]/g, '').match(/^SEQUENCE:(\d+)/m)?.[1] ?? 0) + 1;
  let out = setProp(ev, 'DTSTART', stamp(start));
  out = setProp(out, 'DTEND', stamp(end));
  out = setProp(out, 'DTSTAMP', stamp(now));
  out = setProp(out, 'SEQUENCE', String(sequence));
  return { ics: ics.slice(0, m.index) + out + ics.slice(m.index + ev.length), sequence };
}

export function createRescheduleHandler(env = process.env, now = () => Date.now(), holidays = bankHolidays) {
  return async (req) => {
    const s = settings(env);
    const headers = { ...corsFor(req, s, 'POST, OPTIONS'), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return reply(405, { error: 'method' });
    if (!originAllowed(req, s)) return reply(403, { error: 'origin' });
    let b;
    try { b = await req.json(); } catch { return reply(400, { error: 'json' }); }
    const id = String(b.b ?? '');
    if (!/^[0-9a-f-]{36}$/.test(id) || !s.secret || !tokenOk(s.secret, id, String(b.t ?? ''))) return reply(404, { error: 'not-found' });
    if (!s.configured) return reply(503, { error: 'not-configured' });
    const uid = `${id}@booking`;
    const start = Number(b.start);
    const t = now();
    const maxChanges = booking.limits?.changesPerBooking ?? 5;

    try {
      const calendars = await listCalendars(s.caldav);
      const target = calendars.find((cal) => cal.name.toLowerCase() === s.bookingCalendar);
      if (!target) return reply(503, { error: 'calendar-missing' });
      const old = await getEvent(s.caldav, target, uid, { raw: true });
      if (!old) return reply(410, { error: 'gone' });
      if ((old.match(/^BEGIN:VEVENT/gm) ?? []).length !== 1) return reply(409, { error: 'unsupported' });
      const was = eventTimes(old, booking.timezone);
      if (!was) return reply(409, { error: 'unsupported' });
      if (was.start < t) return reply(410, { error: 'past' });
      const minutes = Math.round((was.end - was.start) / MIN);
      const end = start + minutes * MIN;

      // The new time must be one the page could offer for this length, and free.
      if (start === was.start || !freeSlots(booking, minutes, [], t).includes(start)) return reply(409, { error: 'unavailable' });
      try {
        if ((await holidays(booking.bankHolidays, t)).some(([a, z]) => start < z && end > a)) return reply(409, { error: 'unavailable' });
      } catch { /* GOV.UK unreachable: the page already hides bank holidays */ }
      const buf = booking.bufferMinutes * MIN;
      const blocking = calendars.filter((cal) => s.busyCalendars.includes(cal.name.toLowerCase()));
      if (await hasClash(s.caldav, blocking, start - buf, end + buf, booking.timezone, uid)) return reply(409, { error: 'unavailable' });

      const next = moved(old, start, end, t);
      if (next.sequence > maxChanges) return reply(429, { error: 'too-many-changes' });
      await replaceEvent(s.caldav, target, uid, next.ics);

      // Someone booking the same new time at this moment: the later change withdraws.
      const rivals = (await bookedEvents(s.caldav, target, start - buf, end + buf)).filter((e) => e.uid !== uid);
      if (rivals.some((r) => r.made <= t)) {
        await replaceEvent(s.caldav, target, uid, moved(old, was.start, was.end, now()).ics);
        return reply(409, { error: 'unavailable' });
      }
      const ev = (next.ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/)?.[0] ?? '').replace(/\r?\n[ \t]/g, '');
      const summary = (ev.match(/^SUMMARY[^:\r\n]*:(.+)$/m)?.[1] ?? '').trim().replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');
      return reply(200, { ok: true, summary, from: was.start, start, minutes });
    } catch (err) {
      console.error('reschedule failed:', err instanceof Error ? err.message : 'unknown');
      return reply(502, { error: 'calendar' });
    }
  };
}

export default createRescheduleHandler();
export const config = { path: '/api/reschedule' };
