// Checks public/booking.config.json before every deploy (Netlify runs `npm test`).
import { readFileSync } from 'node:fs';

const file = new URL('../public/booking.config.json', import.meta.url);
let c;
try { c = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { fail(`booking.config.json is not valid JSON: ${e.message}`); }
const problems = [];
const warn = [];
const need = (ok, msg) => { if (!ok) problems.push(msg); };

need(c.owner?.name, 'owner.name is required');
need(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.owner?.email ?? ''), 'owner.email must be an email address');
if (/example\.com$/.test(c.owner?.email ?? '')) warn.push('owner.email is still the example address');
try { new Intl.DateTimeFormat('en', { timeZone: c.timezone }); } catch { problems.push(`timezone "${c.timezone}" is not a valid IANA time zone (e.g. Europe/London)`); }
const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
for (const [day, windows] of Object.entries(c.weeklyHours ?? {})) {
  need(/^[1-7]$/.test(day), `weeklyHours key "${day}" must be 1 (Monday) to 7 (Sunday)`);
  for (const w of windows) need(Array.isArray(w) && w.length === 2 && hhmm.test(w[0]) && hhmm.test(w[1]) && w[0] < w[1], `weeklyHours ${day}: ${JSON.stringify(w)} must be ["HH:MM", "HH:MM"] with start before end`);
}
need(Object.keys(c.weeklyHours ?? {}).length, 'weeklyHours needs at least one day');
for (const k of ['slotStepMinutes', 'bufferMinutes', 'minNoticeHours', 'horizonDays']) need(Number.isInteger(c[k]) && c[k] >= 0, `${k} must be a whole number`);
need(c.slotStepMinutes > 0 && c.horizonDays > 0, 'slotStepMinutes and horizonDays must be above 0');
need(Array.isArray(c.meetingTypes) && c.meetingTypes.length, 'meetingTypes needs at least one entry');
const ids = new Set();
for (const t of c.meetingTypes ?? []) {
  need(t.id && !ids.has(t.id), `meeting type ids must be unique: "${t.id}"`); ids.add(t.id);
  need(t.name && Number.isInteger(t.minutes) && t.minutes > 0 && t.minutes <= 480, `meeting type "${t.id}" needs a name and minutes (1–480)`);
}
need(Array.isArray(c.meetingTools), 'meetingTools must be a list (it can be empty)');
for (const t of c.meetingTools ?? []) {
  need(t.id && t.name, 'each meeting tool needs an id and a name');
  need(t.url === '' || /^https:\/\//.test(t.url ?? ''), `meeting tool "${t.id}" url must start with https:// or be ""`);
  if (!t.url) warn.push(`meeting tool "${t.id}" has no link: guests will be told you will email one`);
}
need(c.meetingTools?.length || c.guestHostsOption, 'offer at least one meeting tool or the guestHostsOption');
need(String(c.bankHolidays ?? '').split(',').map((r) => r.trim()).filter(Boolean).every((r) => ['uk', 'england-and-wales', 'scotland', 'northern-ireland'].includes(r)),
  'bankHolidays must be "", "uk" (all nations), "england-and-wales", "scotland", "northern-ireland", or a comma-separated list of these');
for (const d of c.closedDates ?? []) need(/^\d{4}-\d{2}-\d{2}$/.test(d), `closedDates entry "${d}" must be YYYY-MM-DD`);
need(c.limits?.upcomingPerGuest > 0 && c.limits?.newPerDay > 0, 'limits.upcomingPerGuest and limits.newPerDay must be above 0');
need(c.limits?.changesPerBooking === undefined || (Number.isInteger(c.limits.changesPerBooking) && c.limits.changesPerBooking >= 0), 'limits.changesPerBooking must be a whole number (0 turns off moving bookings)');
if (!c.web3formsKey) warn.push('web3formsKey is empty: you will not get booking emails (events still land in your calendar)');

for (const w of warn) console.warn(`warning: ${w}`);
if (problems.length) fail(problems.map((p) => `- ${p}`).join('\n'));
console.log('config check passed');

function fail(msg) { console.error(`booking.config.json has problems:\n${msg}`); process.exit(1); }
