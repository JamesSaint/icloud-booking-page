// POST /api/book: re-checks the slot live, then writes a confirmed event into the booking
// calendar with the guest invited (iCloud emails them the invite and later changes).
import { config as booking, settings, corsFor, originAllowed } from '../lib/config.mjs';
import { freeSlots, icsFor } from '../../public/assets/lib/slots.js';
import { listCalendars, hasClash, putEvent, deleteEvent, bookedEvents, ownAddresses } from '../lib/caldav.mjs';
import { bankHolidays } from '../lib/holidays.mjs';
import { tokenFor } from '../lib/token.mjs';

const MIN = 60_000;
const DAY = 86_400_000;
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

export function createBookHandler(env = process.env, now = () => Date.now(), holidays = bankHolidays) {
  return async (req) => {
    const s = settings(env);
    const headers = { ...corsFor(req, s, 'POST, OPTIONS'), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (req.method !== 'POST') return reply(405, { error: 'method' });
    if (!originAllowed(req, s)) return reply(403, { error: 'origin' });

    let b;
    try { b = await req.json(); } catch { return reply(400, { error: 'json' }); }
    const str = (k, max) => String(b[k] ?? '').trim().slice(0, max);
    const name = str('name', 120), email = str('email', 200).toLowerCase(), organisation = str('organisation', 160), notes = str('notes', 2000);
    const type = booking.meetingTypes.find((t) => t.id === b.type);
    const toolId = str('tool', 20);
    const tool = booking.meetingTools.find((t) => t.id === toolId);
    const guestHosts = booking.guestHostsOption && toolId === booking.guestHostsOption.id;
    const start = Number(b.start);
    const t = now();
    if (b.botcheck) return reply(200, { ok: true });
    if (!type || !name || !notes || !EMAIL.test(email) || (!tool && !guestHosts)) return reply(400, { error: 'fields' });
    if (!freeSlots(booking, type.minutes, [], t).includes(start)) return reply(409, { error: 'unavailable' });
    if (!s.configured) return reply(503, { error: 'not-configured' });

    const end = start + type.minutes * MIN;
    const buf = booking.bufferMinutes * MIN;
    try {
      try {
        if ((await holidays(booking.bankHolidays, t)).some(([a, z]) => start < z && end > a)) return reply(409, { error: 'unavailable' });
      } catch { /* GOV.UK unreachable: the page already hides bank holidays */ }

      const calendars = await listCalendars(s.caldav);
      const target = calendars.find((cal) => cal.name.toLowerCase() === s.bookingCalendar);
      if (!target) return reply(503, { error: 'calendar-missing' });

      // Limits, so the form can't be used to send invites from the owner's account in bulk.
      const booked = await bookedEvents(s.caldav, target, t - DAY, t + (booking.horizonDays + 2) * DAY);
      if (booked.filter((e) => e.guests.includes(email)).length >= booking.limits.upcomingPerGuest) return reply(429, { error: 'guest-limit' });
      if (booked.filter((e) => t - e.made < DAY).length >= booking.limits.newPerDay) return reply(429, { error: 'daily-limit' });

      const blocking = calendars.filter((cal) => s.busyCalendars.includes(cal.name.toLowerCase()));
      if (await hasClash(s.caldav, blocking, start - buf, end + buf, booking.timezone)) return reply(409, { error: 'unavailable' });

      const who = organisation ? `${name} (${organisation})` : name;
      const id = crypto.randomUUID();
      const uid = `${id}@booking`;
      const cancelUrl = `${s.siteUrl || new URL(req.url).origin}/book/cancel/?b=${id}&t=${tokenFor(s.secret, id)}`;
      const organizer = { name: booking.owner.name, email: s.organizerEmail };
      // Booking with one of the owner's own addresses: inviting it would give them a second copy.
      const self = email === organizer.email || ownAddresses.has(email) || s.ownerEmails.includes(email);
      const join = tool
        ? (tool.url ? `Meeting on ${tool.name}: join from the link above.` : `${tool.name}: ${booking.owner.name} will email you the link.`)
        : 'Please reply with your meeting link.';
      await putEvent(s.caldav, target, uid, icsFor({
        start, minutes: type.minutes, uid, status: 'CONFIRMED', alarm: false, stored: true,
        // Booking a time is the guest's acceptance: no reply is needed.
        organizer, attendees: self ? [] : [{ name: who, email, accepted: true }],
        title: `${type.name}: ${booking.owner.name} & ${who}`,
        description: [join, '', `To change the time or cancel, use this link rather than replying to the invite: ${cancelUrl}`, '', `Notes from ${name}:`, notes].join('\n'),
        location: tool?.url || (tool ? tool.name : 'Guest to send link'),
      }));

      // Two visitors confirming the same slot at once both pass the clash check: look again,
      // and if another booking overlaps, the later one withdraws.
      const rivals = (await bookedEvents(s.caldav, target, start - buf, end + buf)).filter((e) => e.uid !== uid);
      const mine = (await bookedEvents(s.caldav, target, start, end)).find((e) => e.uid === uid);
      if (rivals.some((r) => r.made < (mine?.made ?? Infinity) || (r.made === mine?.made && r.uid < uid))) {
        await deleteEvent(s.caldav, target, uid);
        return reply(409, { error: 'unavailable' });
      }
      return reply(200, { ok: true, cancelUrl, invited: !self });
    } catch (err) {
      console.error('booking failed:', err instanceof Error ? err.message : 'unknown');
      return reply(502, { error: 'calendar' });
    }
  };
}

export default createBookHandler();
export const config = { path: '/api/book' };
