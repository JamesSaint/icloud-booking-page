// Availability and calendar-file logic: node tests/slots.test.mjs
import assert from 'node:assert/strict';
import { freeSlots, zonedToUtc, parseBusy, icsFor } from '../public/assets/lib/slots.js';

const TZ = 'Europe/London';
assert.equal(new Date(zonedToUtc(TZ, 2027, 1, 15, 9, 30)).toISOString(), '2027-01-15T09:30:00.000Z');
assert.equal(new Date(zonedToUtc(TZ, 2027, 7, 15, 9, 30)).toISOString(), '2027-07-15T08:30:00.000Z');
assert.equal(new Date(zonedToUtc(TZ, 2027, 3, 28, 9, 30)).toISOString(), '2027-03-28T08:30:00.000Z');
assert.equal(new Date(zonedToUtc(TZ, 2027, 10, 31, 9, 30)).toISOString(), '2027-10-31T09:30:00.000Z');
assert.equal(new Date(zonedToUtc('America/New_York', 2027, 1, 15, 9, 0)).toISOString(), '2027-01-15T14:00:00.000Z');

const rules = { timezone: TZ, weeklyHours: { 1: [['09:30', '12:00']] }, slotStepMinutes: 30, bufferMinutes: 15, minNoticeHours: 24, horizonDays: 7 };
const now = Date.parse('2027-01-08T12:00:00Z'); // Friday
const hhmm = (a) => a.map((t) => new Date(t).toISOString().slice(11, 16));
assert.deepEqual(hhmm(freeSlots(rules, 30, [], now)), ['09:30', '10:00', '10:30', '11:00', '11:30']);
assert.deepEqual(hhmm(freeSlots(rules, 60, [], now)), ['09:30', '10:00', '10:30', '11:00']);
const busy = parseBusy({ busy: [['2027-01-11T10:30:00Z', '2027-01-11T11:00:00Z'], ['bad', 'x']] });
assert.deepEqual(hhmm(freeSlots(rules, 30, busy, now)), ['09:30', '11:30']);
assert.deepEqual(hhmm(freeSlots(rules, 30, [], Date.parse('2027-01-10T10:00:00Z'))), ['10:00', '10:30', '11:00', '11:30']);
assert.equal(hhmm(freeSlots(rules, 30, [], Date.parse('2027-07-09T12:00:00Z')))[0], '08:30');
assert.deepEqual(freeSlots({ ...rules, closedDates: ['2027-01-11'] }, 30, [], now), []);

const ics = icsFor({ start: Date.parse('2027-01-11T09:30:00Z'), minutes: 30, title: 'Call, test; x', description: 'a\nb', location: 'Video', uid: 'u1' });
assert.match(ics, /DTSTART:20270111T093000Z\r\nDTEND:20270111T100000Z/);
assert.ok(ics.includes('SUMMARY:Call\\, test\\; x'));
assert.ok(ics.includes('METHOD:PUBLISH'));
assert.ok(!icsFor({ start: 0, minutes: 30, title: '', description: '', location: '', uid: 'u', stored: true }).includes('METHOD'));

// Visitor text can never start a new property, whatever line break it hides.
const evil = icsFor({ start: 0, minutes: 30, uid: 'u', title: 'a\rATTENDEE:mailto:x@y.z', description: 'b\u2028ATTENDEE:mailto:x@y.z\nc', location: 'd',
  organizer: { name: 'O', email: 'o@example.com' }, attendees: [{ name: 'Eve\r\nATTENDEE:mailto:x@y.z', email: 'e@example.com', accepted: true }] });
assert.equal(evil.split(/\r\n|\r|\n|\u2028/).filter((l) => /^ATTENDEE.*mailto:x@y\.z/.test(l)).length, 0);
assert.match(evil.replace(/\r\n /g, ''), /ATTENDEE;CN="EveATTENDEEmailtox@y.z";ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:e@example.com/);

// Folding never splits a character and keeps lines within 75 bytes.
const wide = icsFor({ start: 0, minutes: 30, uid: 'u', title: 'é'.repeat(80) + '😀'.repeat(30), description: '', location: '' });
assert.ok(wide.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
assert.ok(wide.replace(/\r\n /g, '').includes('é'.repeat(80) + '😀'.repeat(30)));

// No organiser block without invitees (a plain event in your own calendar).
assert.ok(!icsFor({ start: 0, minutes: 30, uid: 'u', title: '', description: '', location: '', organizer: { name: 'O', email: 'o@x.y' }, attendees: [] }).includes('ORGANIZER'));
console.log('slot tests passed');
