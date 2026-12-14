// Availability and calendar-file logic shared by the booking page (browser) and
// the Netlify functions (Node). No dependencies. Tested in tests/slots.test.mjs.

const MIN = 60_000;
const formatters = new Map();

function partsIn(timeZone, ms) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  const p = {};
  for (const { type, value } of f.formatToParts(new Date(ms))) if (type !== 'literal') p[type] = Number(value);
  return p;
}

function offsetAt(timeZone, ms) {
  const p = partsIn(timeZone, ms);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** Wall-clock time in `timeZone` → UTC ms. Handles daylight-saving changes. */
export function zonedToUtc(timeZone, y, m, d, h, min) {
  const guess = Date.UTC(y, m - 1, d, h, min);
  const first = guess - offsetAt(timeZone, guess);
  return guess - offsetAt(timeZone, first);
}

/** `{ busy: [[isoStart, isoEnd], ...] }` → sorted [[ms, ms], ...]; ignores malformed rows. */
export function parseBusy(data) {
  const list = data && data.busy;
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list) {
    if (!Array.isArray(item) || item.length !== 2) continue;
    const s = Date.parse(String(item[0]));
    const e = Date.parse(String(item[1]));
    if (Number.isFinite(s) && Number.isFinite(e) && e > s) out.push([s, e]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * Start times (UTC ms) of free slots of `minutes` length.
 * rules: { timezone, weeklyHours, slotStepMinutes, bufferMinutes, minNoticeHours, horizonDays, closedDates? }
 */
export function freeSlots(rules, minutes, busy, now = Date.now()) {
  const earliest = now + rules.minNoticeHours * 60 * MIN;
  const latest = now + rules.horizonDays * 24 * 60 * MIN;
  const buf = rules.bufferMinutes * MIN;
  const blocked = busy.map(([s, e]) => [s - buf, e + buf]);
  const closed = new Set(rules.closedDates || []);
  const today = partsIn(rules.timezone, now);
  const out = [];

  for (let i = 0; i <= rules.horizonDays + 1; i++) {
    const day = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
    const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate();
    if (closed.has(`${y}-${pad(m)}-${pad(d)}`)) continue;
    const isoWeekday = day.getUTCDay() || 7;
    for (const [from, to] of rules.weeklyHours[isoWeekday] || []) {
      const [fh, fm] = from.split(':').map(Number);
      const [th, tm] = to.split(':').map(Number);
      const windowStart = zonedToUtc(rules.timezone, y, m, d, fh, fm);
      const windowEnd = zonedToUtc(rules.timezone, y, m, d, th, tm);
      for (let s = windowStart; s + minutes * MIN <= windowEnd; s += rules.slotStepMinutes * MIN) {
        const e = s + minutes * MIN;
        if (s < earliest || s > latest) continue;
        if (blocked.some(([bs, be]) => s < be && e > bs)) continue;
        out.push(s);
      }
    }
  }
  return out;
}

/**
 * RFC 5545 calendar file for one meeting.
 * opts: { start, minutes, title, description, location, url?, uid, status?, alarm?, stored?,
 *         organizer?: {name, email}, attendees?: [{name, email, accepted?}] }
 * `stored: true` for an event saved on a calendar server (no METHOD line).
 */
export function icsFor(opts) {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  // Every kind of line break becomes an escaped \n and control characters go, so text
  // from a visitor can never start a new property (such as an extra ATTENDEE).
  const clean = (s) => String(s).replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '');
  const esc = (s) => clean(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
  // Display names lose quotes, colons and semicolons, so no calendar app can misread one as an address.
  const cn = (s) => `"${String(s).replace(/[":;\\\u0000-\u001f\u007f\u0085\u2028\u2029]/g, '').slice(0, 120)}"`;
  // Fold at 73 UTF-8 bytes without splitting a character (the limit is 75).
  const enc = new TextEncoder();
  const fold = (line) => {
    const out = [];
    let cur = '', bytes = 0;
    for (const ch of line) {
      const n = enc.encode(ch).length;
      if (bytes + n > 73) { out.push(cur); cur = ' '; bytes = 1; }
      cur += ch; bytes += n;
    }
    out.push(cur);
    return out.join('\r\n');
  };
  const attendees = opts.attendees || [];
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//icloud-booking-page//EN', 'CALSCALE:GREGORIAN',
    ...(opts.stored ? [] : ['METHOD:PUBLISH']),
    'BEGIN:VEVENT',
    `UID:${opts.uid}`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(opts.start)}`,
    `DTEND:${stamp(opts.start + opts.minutes * MIN)}`,
    `SUMMARY:${esc(opts.title)}`,
    `DESCRIPTION:${esc(opts.description)}`,
    `LOCATION:${esc(opts.location)}`,
    ...(opts.url ? [`URL:${opts.url}`] : []),
    ...(opts.status ? [`STATUS:${opts.status}`] : []),
    // With an organiser and invitees, a scheduling server (iCloud) emails each invitee
    // and sends them updates when the organiser moves or cancels the event.
    ...(opts.organizer && attendees.length ? [
      `ORGANIZER;CN=${cn(opts.organizer.name)}:mailto:${opts.organizer.email}`,
      `ATTENDEE;CN=${cn(opts.organizer.name)};ROLE=CHAIR;PARTSTAT=ACCEPTED:mailto:${opts.organizer.email}`,
    ] : []),
    ...attendees.map((a) => `ATTENDEE;CN=${cn(a.name)};ROLE=REQ-PARTICIPANT;${a.accepted ? 'PARTSTAT=ACCEPTED;RSVP=FALSE' : 'PARTSTAT=NEEDS-ACTION;RSVP=TRUE'}:mailto:${a.email}`),
    ...(opts.alarm === false ? [] : ['BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'END:VALARM']),
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
