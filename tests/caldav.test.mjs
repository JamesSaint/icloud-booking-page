// End-to-end test of the functions against a real CalDAV server (Radicale), no iCloud needed.
//   pip install radicale && npm run test:caldav
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (spawnSync('python3', ['-m', 'radicale', '--version']).status !== 0) {
  console.log('skipped: Radicale is not installed (pip install radicale)');
  process.exit(0);
}

const dir = mkdtempSync(join(tmpdir(), 'caldav-'));
const port = 5300 + Math.floor(Math.random() * 500);
writeFileSync(join(dir, 'users'), 'owner@example.com:secret\n');
writeFileSync(join(dir, 'config'), `[server]\nhosts = 127.0.0.1:${port}\n[auth]\ntype = htpasswd\nhtpasswd_filename = ${dir}/users\nhtpasswd_encryption = plain\n[storage]\nfilesystem_folder = ${dir}/data\n[rights]\ntype = owner_only\n`);
const server = spawn('python3', ['-m', 'radicale', '--config', join(dir, 'config')], { stdio: 'ignore' });
process.on('exit', () => server.kill());
await new Promise((r) => setTimeout(r, 1500));

const BASE = `http://127.0.0.1:${port}/`;
const auth = { Authorization: 'Basic ' + Buffer.from('owner@example.com:secret').toString('base64') };
const home = `${BASE}owner@example.com/`;
await fetch(home, { method: 'PROPFIND', headers: { ...auth, Depth: '0' } });
for (const [path, name] of [['work', 'Work'], ['home', 'Home']]) {
  const r = await fetch(`${home}${path}/`, { method: 'MKCALENDAR', headers: { ...auth, 'Content-Type': 'application/xml' },
    body: `<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:set><d:prop><d:displayname>${name}</d:displayname></d:prop></d:set></c:mkcalendar>` });
  assert.equal(r.status, 201, `create ${name}`);
}
const put = (cal, id, body) => fetch(`${home}${cal}/${id}.ics`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'text/calendar' },
  body: `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\nBEGIN:VEVENT\r\nUID:${id}\r\nDTSTAMP:20270101T000000Z\r\n${body}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n` });
// Monday 11 Jan 2027 is the first bookable day (now = Friday 8 Jan, 24h notice).
await put('work', 'meeting', 'DTSTART:20270111T100000Z\r\nDTEND:20270111T110000Z\r\nSUMMARY:SECRET client meeting');
await put('work', 'weekly', 'DTSTART:20270112T090000Z\r\nDURATION:PT45M\r\nRRULE:FREQ=WEEKLY;COUNT=2\r\nSUMMARY:SECRET standup');
await put('work', 'free', 'DTSTART:20270111T140000Z\r\nDTEND:20270111T150000Z\r\nTRANSP:TRANSPARENT\r\nSUMMARY:free');
await put('work', 'leave', 'DTSTART;VALUE=DATE:20270114\r\nDTEND;VALUE=DATE:20270115\r\nSUMMARY:SECRET leave');
await put('home', 'dentist', 'DTSTART:20270111T150000Z\r\nDTEND:20270111T160000Z\r\nSUMMARY:SECRET dentist');

const env = { CALDAV_URL: BASE, CALDAV_USER: 'owner@example.com', CALDAV_PASSWORD: 'secret', BOOKING_CALENDAR: 'Work', BOOKING_SECRET: 'test-secret', URL: 'https://book.test' };
const now = () => Date.parse('2027-01-08T12:00:00Z');
const noHolidays = async () => [];
// Fix "now" for the functions' own clocks, too.
const realNow = Date.now; Date.now = now;
const { createBusyHandler } = await import('../netlify/functions/busy.mjs');
const { createBookHandler } = await import('../netlify/functions/book.mjs');
const { createCancelHandler } = await import('../netlify/functions/cancel.mjs');
const { createRescheduleHandler } = await import('../netlify/functions/reschedule.mjs');
const { regionsFor } = await import('../netlify/lib/holidays.mjs');
const busyH = createBusyHandler(env, noHolidays);
const book = createBookHandler(env, now, noHolidays);
const cancel = createCancelHandler(env, now);
const reschedule = createRescheduleHandler(env, now, noHolidays);
const post = (body, origin = 'https://book.test') => book(new Request('https://book.test/api/book', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const base = { type: 'intro', tool: 'zoom', name: 'Ada', email: 'ada@example.com', notes: 'Hello' };
const at = (s) => Date.parse(s);

// Busy feed: times only, recurrences expanded, free events skipped, all-day leave blocks the day, other calendars ignored.
const busyRes = await busyH(new Request('https://book.test/api/busy'));
const busyText = await busyRes.text();
assert.equal(busyRes.status, 200);
assert.ok(!busyText.includes('SECRET'), 'titles never leave the server');
const busy = JSON.parse(busyText).busy;
assert.deepEqual(busy.map((b) => b[0]), ['2027-01-11T10:00:00Z', '2027-01-12T09:00:00Z', '2027-01-14T00:00:00Z', '2027-01-19T09:00:00Z']);

// Booking and its checks.
const ok = await post({ ...base, start: at('2027-01-11T12:00:00Z') });
const okBody = await ok.json();
assert.equal(ok.status, 200);
assert.ok(okBody.invited && okBody.cancelUrl.startsWith('https://book.test/book/cancel/?b='));
assert.equal((await post({ ...base, email: 'b@example.com', start: at('2027-01-11T12:00:00Z') })).status, 409, 'same slot');
assert.equal((await post({ ...base, email: 'b@example.com', start: at('2027-01-11T11:00:00Z') })).status, 409, 'inside buffer');
assert.equal((await post({ ...base, email: 'b@example.com', start: at('2027-01-14T12:00:00Z') })).status, 409, 'all-day leave');
assert.equal((await post({ ...base, email: 'b@example.com', start: at('2027-01-11T14:00:00Z') })).status, 200, 'free event does not block');
assert.equal((await post({ ...base, email: 'c@example.com', start: at('2027-01-11T15:00:00Z') })).status, 200, 'other calendars ignored');
assert.equal((await post({ ...base, email: 'b@example.com', start: at('2027-01-11T12:10:00Z') })).status, 409, 'off-grid time');
assert.equal((await post({ ...base, email: 'b@example.com', start: at('2027-01-16T10:00:00Z') })).status, 409, 'weekend');
assert.equal((await post({ ...base, email: 'nope' , start: at('2027-01-13T10:00:00Z') })).status, 400, 'bad email');
assert.equal((await post({ ...base, email: 'd@example.com', start: at('2027-01-13T10:00:00Z') }, 'https://evil.test')).status, 403, 'other website');
await post({ ...base, start: at('2027-01-13T10:00:00Z') });
assert.equal((await post({ ...base, email: 'ADA@example.com', start: at('2027-01-13T13:00:00Z') })).status, 429, 'per-guest limit');
const self = await (await post({ ...base, email: 'owner@example.com', start: at('2027-01-15T10:00:00Z') })).json();
assert.equal(self.invited, false, 'own address is not invited');

// The stored event: guest accepted, owner organises, link shown once, no hostile lines.
const list = await fetch(`${home}work/`, { method: 'PROPFIND', headers: { ...auth, Depth: '1' } }).then((r) => r.text());
const hrefs = [...list.matchAll(/<[^>]*href>([^<]+\.ics)</g)].map((m) => m[1]).filter((h) => /-[0-9a-f]{4}-/.test(h));
const stored = await Promise.all(hrefs.map((h) => fetch(new URL(h, BASE), { headers: auth }).then((r) => r.text()).then((t) => t.replace(/\r\n /g, ''))));
const ev = stored.find((t) => t.includes('mailto:ada@example.com'));
assert.ok(ev, 'guest booking stored');
assert.match(ev, /ORGANIZER;CN="?Your Name"?:mailto:owner@example.com/);
assert.match(ev, /ATTENDEE[^\r\n]*PARTSTAT=ACCEPTED[^\r\n]*RSVP=FALSE[^\r\n]*:mailto:ada@example.com/);
assert.ok(!/^URL:/m.test(ev));

// Cancel link.
const q = new URL(okBody.cancelUrl).search;
const C = (method, qs = q, origin = 'https://book.test') => cancel(new Request(`https://book.test/api/cancel${qs}`, { method, headers: { origin } }));
assert.equal((await C('GET')).status, 200);
assert.equal((await C('GET', q.replace(/t=[^&]+/, 't=AAAAAAAAAAAAAAAAAAAAAAAA'))).status, 404, 'forged token');
assert.equal((await C('POST', q, 'https://evil.test')).status, 403, 'cancel from another site');
assert.equal((await C('POST')).status, 200);
assert.equal((await C('GET')).status, 410, 'already cancelled');
assert.equal((await post({ ...base, email: 'e@example.com', start: at('2027-01-11T12:00:00Z') })).status, 200, 'slot free again');

// Moving a booking: same guest, link and length; new time checked live; iCloud-style TZID events handled.
const mv = await post({ ...base, type: 'working', email: 'f@example.com', start: at('2027-01-19T13:00:00Z') });
const mvq = new URL((await mv.json()).cancelUrl).searchParams;
const R = (start, t = mvq.get('t'), origin = 'https://book.test') => reschedule(new Request('https://book.test/api/reschedule', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ b: mvq.get('b'), t, start }) }));
const looked = await (await cancel(new Request(`https://book.test/api/cancel?${mvq}`))).json();
assert.equal(looked.minutes, 60, 'lookup gives the length');
assert.equal((await R(at('2027-01-11T10:00:00Z'))).status, 409, 'move onto a busy time');
assert.equal((await R(at('2027-01-19T13:00:00Z'))).status, 409, 'move to the same time');
assert.equal((await R(at('2027-01-20T10:10:00Z'))).status, 409, 'move off-grid');
assert.equal((await R(at('2027-01-20T10:00:00Z'), 'AAAAAAAAAAAAAAAAAAAAAAAA')).status, 404, 'move with a forged token');
assert.equal((await R(at('2027-01-20T10:00:00Z'), mvq.get('t'), 'https://evil.test')).status, 403, 'move from another site');
assert.equal((await R(at('2027-01-19T13:30:00Z'))).status, 200, 'move overlapping its own old time');
const evUrl = `${home}work/${encodeURIComponent(mvq.get('b') + '@booking')}.ics`;
let raw = await fetch(evUrl, { headers: auth }).then((r) => r.text());
assert.match(raw, /^DTSTART:20270119T133000Z\r?$/m);
assert.match(raw, /^SEQUENCE:1\r?$/m);
assert.match(raw.replace(/\r\n /g, ''), /ATTENDEE[^\r\n]*:mailto:f@example.com/, 'guest kept');
// Apple Calendar can rewrite times with a TZID and add a VTIMEZONE (which has DTSTART lines of its own).
const tzRaw = raw.replace(/^DTSTART:.*$/m, 'DTSTART;TZID=Europe/London:20270119T133000').replace(/^DTEND:.*$/m, 'DTEND;TZID=Europe/London:20270119T143000')
  .replace('BEGIN:VEVENT', 'BEGIN:VTIMEZONE\r\nTZID:Europe/London\r\nBEGIN:STANDARD\r\nDTSTART:19701025T020000\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0000\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT');
assert.ok((await fetch(evUrl, { method: 'PUT', headers: { ...auth, 'Content-Type': 'text/calendar' }, body: tzRaw })).status < 300);
const tzLook = await (await cancel(new Request(`https://book.test/api/cancel?${mvq}`))).json();
assert.equal(tzLook.start, at('2027-01-19T13:30:00Z'), 'TZID time read from the VEVENT, not the VTIMEZONE');
assert.equal((await R(at('2027-01-20T10:00:00Z'))).status, 200, 'move a TZID event');
raw = await fetch(evUrl, { headers: auth }).then((r) => r.text());
assert.match(raw, /^SEQUENCE:2\r?$/m);
assert.equal((await cancel(new Request(`https://book.test/api/cancel?${mvq}`)).then((r) => r.json())).start, at('2027-01-20T10:00:00Z'));
for (const s of ['2027-01-20T13:00:00Z', '2027-01-21T10:00:00Z', '2027-01-21T13:00:00Z']) assert.equal((await R(at(s))).status, 200, `move ${s}`);
assert.equal((await R(at('2027-01-22T10:00:00Z'))).status, 429, 'change limit');
assert.deepEqual(regionsFor('uk'), ['england-and-wales', 'scotland', 'northern-ireland']);
assert.deepEqual(regionsFor('scotland, england-and-wales'), ['scotland', 'england-and-wales']);

// Simultaneous bookings of one slot: exactly one wins.
const race = await Promise.all(['r1', 'r2', 'r3'].map((n) => post({ ...base, email: `${n}@example.com`, start: at('2027-01-18T10:00:00Z') })));
assert.deepEqual(race.map((r) => r.status).sort(), [200, 409, 409]);

Date.now = realNow;
console.log('caldav tests passed');
process.exit(0);
