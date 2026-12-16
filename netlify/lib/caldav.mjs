// Minimal CalDAV client, built for iCloud and standard enough for other CalDAV servers.
// iCloud needs an app-specific password (account.apple.com → Sign-In and Security).
import { zonedToUtc } from '../../public/assets/lib/slots.js';

const tag = (name) => `<(?:[A-Za-z0-9_-]+:)?${name}(?:\\s[^>]*)?>`;
const endTag = (name) => `</(?:[A-Za-z0-9_-]+:)?${name}>`;
const inner = (xml, name) => xml.match(new RegExp(`${tag(name)}([\\s\\S]*?)${endTag(name)}`, 'i'))?.[1];
const hrefIn = (xml) => xml && inner(xml, 'href')?.trim();
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const unfold = (s) => s.replace(/\r?\n[ \t]/g, '');

/** Email addresses the server treats as the account owner's (filled by listCalendars). */
export const ownAddresses = new Set();

async function dav(c, url, method, body, headers = {}) {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: 'Basic ' + Buffer.from(`${c.user}:${c.password}`).toString('base64'),
      ...(body ? { 'Content-Type': method === 'PUT' ? 'text/calendar; charset=utf-8' : 'application/xml; charset=utf-8' } : {}),
      ...headers,
    },
    body,
    redirect: 'follow',
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  if (res.status === 401) throw new Error('CalDAV sign-in refused: check CALDAV_USER and CALDAV_PASSWORD');
  return { status: res.status, text, url: res.url || url };
}

function responses(xml) {
  return xml.split(new RegExp(tag('response'), 'i')).slice(1).map((chunk) => chunk.split(new RegExp(endTag('response'), 'i'))[0]);
}

const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const parseStamp = (v) => {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
};
const durationMs = (v) => {
  const m = v.match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  const [w, d, h, mi, s] = m.slice(1).map((x) => Number(x || 0));
  return ((((w * 7 + d) * 24 + h) * 60 + mi) * 60 + s) * 1000;
};

/** An all-day event's span from midnight to midnight in `timeZone`; null if timed. */
function allDaySpan(ev, timeZone) {
  const ds = ev.match(/^DTSTART[^:\r\n]*VALUE=DATE[^:\r\n]*:(\d{4})(\d{2})(\d{2})/m);
  if (!ds) return null;
  const s = zonedToUtc(timeZone, +ds[1], +ds[2], +ds[3], 0, 0);
  const de = ev.match(/^DTEND[^:\r\n]*VALUE=DATE[^:\r\n]*:(\d{4})(\d{2})(\d{2})/m);
  const e = de ? zonedToUtc(timeZone, +de[1], +de[2], +de[3], 0, 0) : zonedToUtc(timeZone, +ds[1], +ds[2], +ds[3] + 1, 0, 0);
  return e > s ? [s, e] : null;
}

/** All calendars of the account: [{ href, name }]. */
export async function listCalendars(c) {
  const prop = (p) => `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${p}</d:prop></d:propfind>`;
  const root = await dav(c, c.base, 'PROPFIND', prop('<d:current-user-principal/>'), { Depth: '0' });
  const principal = hrefIn(inner(root.text, 'current-user-principal'));
  if (!principal) throw new Error(`CalDAV: no principal (HTTP ${root.status})`);
  const p = await dav(c, new URL(principal, root.url).href, 'PROPFIND', prop('<c:calendar-home-set/><c:calendar-user-address-set/>'), { Depth: '0' });
  for (const m of (inner(p.text, 'calendar-user-address-set') ?? '').matchAll(/mailto:([^<\s]+)/gi)) ownAddresses.add(decode(m[1]).toLowerCase());
  const home = hrefIn(inner(p.text, 'calendar-home-set'));
  if (!home) throw new Error(`CalDAV: no calendar home (HTTP ${p.status})`);
  const list = await dav(c, new URL(home, p.url).href, 'PROPFIND',
    prop('<d:displayname/><d:resourcetype/><c:supported-calendar-component-set/>'), { Depth: '1' });
  return responses(list.text)
    .filter((r) => new RegExp(tag('calendar') + '|<(?:[A-Za-z0-9_-]+:)?calendar\\s*/>', 'i').test(inner(r, 'resourcetype') ?? ''))
    .filter((r) => !/comp\s+name="VTODO"/i.test(r) || /comp\s+name="VEVENT"/i.test(r))
    .map((r) => ({ href: new URL(decode(hrefIn(r) ?? ''), list.url).href, name: decode(inner(r, 'displayname')?.trim() ?? '') }));
}

const query = (start, end, expand) => `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
  <d:prop><c:calendar-data>${expand ? `<c:expand start="${stamp(start)}" end="${stamp(end)}"/>` : ''}</c:calendar-data></d:prop>
  <c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">
    <c:time-range start="${stamp(start)}" end="${stamp(end)}"/>
  </c:comp-filter></c:comp-filter></c:filter>
</c:calendar-query>`;

async function events(c, cal, start, end, expand) {
  const res = await dav(c, cal.href, 'REPORT', query(start, end, expand), { Depth: '1' });
  if (res.status >= 400) throw new Error(`CalDAV: query refused (HTTP ${res.status})`);
  return responses(res.text).flatMap((r) =>
    unfold(decode(inner(r, 'calendar-data') ?? '')).split('BEGIN:VEVENT').slice(1).map((e) => e.split('END:VEVENT')[0]));
}

/**
 * Busy [start, end] pairs (UTC ms). Timed events count unless marked free or cancelled;
 * an all-day event blocks its whole day (leave, conferences). Recurrences are expanded by the server.
 */
export async function busyBetween(c, calendars, start, end, timeZone, except = '') {
  const out = [];
  for (const cal of calendars) {
    for (const ev of await events(c, cal, start, end, true)) {
      if (/^STATUS:CANCELLED/m.test(ev)) continue;
      if (except && ev.match(/^UID:(.+)$/m)?.[1].trim() === except) continue;
      const day = allDaySpan(ev, timeZone);
      if (day) { if (day[1] > start && day[0] < end) out.push(day); continue; }
      if (/^TRANSP:TRANSPARENT/m.test(ev)) continue;
      const ds = ev.match(/^DTSTART[^:\r\n]*:(.+)$/m);
      if (!ds) continue;
      const s = parseStamp(ds[1].trim());
      const de = ev.match(/^DTEND[^:\r\n]*:(.+)$/m);
      const du = ev.match(/^DURATION:(.+)$/m);
      const e = de ? parseStamp(de[1].trim()) : s + (du ? durationMs(du[1].trim()) : 0);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s && e > start && s < end) out.push([s, e]);
    }
  }
  return out;
}

/** True if any calendar has a busy event overlapping [start, end), other than the event `except` (a UID). */
export async function hasClash(c, calendars, start, end, timeZone, except = '') {
  return (await busyBetween(c, calendars, start - 86_400_000, end + 86_400_000, timeZone, except))
    .some(([s, e]) => s < end && e > start);
}

function eventUrl(cal, uid) {
  return new URL(encodeURIComponent(uid) + '.ics', cal.href.endsWith('/') ? cal.href : cal.href + '/').href;
}

/** Create an event; fails rather than overwrite. */
export async function putEvent(c, cal, uid, ics) {
  const res = await dav(c, eventUrl(cal, uid), 'PUT', ics, { 'If-None-Match': '*' });
  if (res.status >= 300) throw new Error(`CalDAV: event not saved (HTTP ${res.status})`);
}

/** A stored event, unfolded for reading (raw: exactly as stored, for rewriting). */
export async function getEvent(c, cal, uid, { raw = false } = {}) {
  const res = await dav(c, eventUrl(cal, uid), 'GET');
  return res.status === 200 ? (raw ? res.text : unfold(res.text)) : null;
}

/** Replace an event this tool wrote. As organiser, iCloud emails each invitee the change. */
export async function replaceEvent(c, cal, uid, ics) {
  const res = await dav(c, eventUrl(cal, uid), 'PUT', ics);
  if (res.status >= 300) throw new Error(`CalDAV: event not updated (HTTP ${res.status})`);
}

/**
 * Start and end (UTC ms) of a stored event, from its VEVENT only: an event edited in
 * Apple Calendar can carry a VTIMEZONE block with DTSTART lines of its own.
 */
export function eventTimes(ics, fallbackZone = 'UTC') {
  const ev = unfold(ics.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/)?.[0] ?? '');
  const read = (name) => {
    const m = ev.match(new RegExp(`^${name}((?:;[^:\\r\\n]*)?):(\\d{8}T\\d{6}Z?)\\s*$`, 'm'));
    if (!m) return NaN;
    const [, params, v] = m;
    const n = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/).slice(1);
    if (n[6] === 'Z') return Date.UTC(+n[0], +n[1] - 1, +n[2], +n[3], +n[4], +n[5]);
    const tz = params.match(/TZID=("?)([^";:]+)\1/)?.[2] || fallbackZone;
    try { return zonedToUtc(tz, +n[0], +n[1], +n[2], +n[3], +n[4]) + +n[5] * 1000; } catch { return NaN; }
  };
  const start = read('DTSTART'), end = read('DTEND');
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null;
}

/** Delete an event. As organiser, iCloud sends each invitee a cancellation. */
export async function deleteEvent(c, cal, uid) {
  const res = await dav(c, eventUrl(cal, uid), 'DELETE');
  if (res.status >= 300 && res.status !== 404) throw new Error(`CalDAV: event not deleted (HTTP ${res.status})`);
}

/** Events this tool booked (UID ends `@booking`) overlapping [start, end): uid, guest emails, when made. */
export async function bookedEvents(c, cal, start, end) {
  const out = [];
  for (const ev of await events(c, cal, start, end, false)) {
    const uid = ev.match(/^UID:(.+)$/m)?.[1].trim() ?? '';
    if (!uid.endsWith('@booking')) continue;
    const guests = [...ev.matchAll(/^ATTENDEE[^:\r\n]*ROLE=REQ-PARTICIPANT[^:\r\n]*:mailto:(.+)$/gm)].map((m) => m[1].trim().toLowerCase());
    out.push({ uid, guests, made: parseStamp(ev.match(/^DTSTAMP:(.+)$/m)?.[1].trim() ?? '') });
  }
  return out;
}
