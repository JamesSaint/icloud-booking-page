// Booking page. Reads public/booking.config.json; talks to /api/busy and /api/book.
// With ?change=<id>&t=<token> (the link in a guest's invite) it moves that booking instead,
// using /api/cancel to look it up and /api/reschedule to move it.
import { freeSlots, parseBusy, icsFor } from './lib/slots.js';

const root = document.querySelector('[data-booker]');
const $ = (sel) => root.querySelector(sel);
const statusEl = $('[data-status]');
const daysEl = $('[data-days]');
const timesEl = $('[data-times]');
const form = $('[data-form]');
const errorEl = $('[data-error]');
const submitBtn = $('[data-submit]');
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const cfg = await fetch('/booking.config.json', { cache: 'no-cache' }).then((r) => r.json());
const api = (path) => `${cfg.apiBase || ''}/api/${path}`;
const ownerEmail = cfg.owner.email;

// Text from the config, set as text (never markup).
document.title = `${cfg.page.title} | ${cfg.owner.name}`;
for (const a of document.querySelectorAll('[data-owner-home]')) { a.textContent = cfg.owner.name; a.href = cfg.page.homeUrl || '/'; }
for (const a of document.querySelectorAll('[data-home]')) a.href = cfg.page.homeUrl || '/';
$('[data-title]').textContent = cfg.page.title;
$('[data-intro-text]').textContent = cfg.page.intro;
$('[data-privacy]').textContent = cfg.page.privacyNote || '';
$('[data-questions]').textContent = `Questions before we meet? Email ${ownerEmail}.`;

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
}

// Meeting types and tools from the config.
cfg.meetingTypes.forEach((t, i) => {
  const input = el('input', { type: 'radio', name: 'meeting', value: t.id, checked: i === 0 });
  $('[data-types]').append(el('label', { className: 'choice' }, input, el('strong', {}, t.name), el('span', { className: 'faint small' }, `${t.minutes} minutes`), el('span', { className: 'muted small' }, t.description || '')));
});
[...cfg.meetingTools, ...(cfg.guestHostsOption ? [cfg.guestHostsOption] : [])].forEach((t, i) => {
  $('[data-tools]').append(el('label', { className: 'pill' }, el('input', { type: 'radio', name: 'tool', value: t.id, checked: i === 0 }), t.name));
});

{
  const city = (zone.split('/').pop() || zone).replace(/_/g, ' ');
  const abbr = new Intl.DateTimeFormat('en-GB', { timeZone: zone, timeZoneName: 'short' }).formatToParts(Date.now()).find((p) => p.type === 'timeZoneName')?.value;
  $('[data-zone]').textContent = `Times shown in ${zone === 'Europe/London' ? 'UK' : city} time${abbr ? ` (${abbr})` : ''}.`;
}

const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayLabel = new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: 'short', day: 'numeric', month: 'short' });
const timeLabel = new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: 'numeric', minute: '2-digit' });
const timeZoneLabel = new Intl.DateTimeFormat(undefined, { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const fullLabel = new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const dayOnly = new Intl.DateTimeFormat(undefined, { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' });
const ownerLabel = new Intl.DateTimeFormat('en-GB', { timeZone: cfg.timezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });

let busy = [];
let selectedDay = '';
let selectedStart = 0;
const taken = new Set();

const params = new URLSearchParams(location.search);
const change = params.get('change') && params.get('t') ? { b: params.get('change'), t: params.get('t') } : null;
let current = null; // the booking being moved: { summary, start, minutes, join }

const meeting = () => current
  ? { id: 'change', name: current.summary || 'Your call', minutes: current.minutes }
  : cfg.meetingTypes.find((t) => t.id === root.querySelector('input[name=meeting]:checked')?.value) ?? cfg.meetingTypes[0];

function pill(text, pressed, onClick) {
  const b = el('button', { type: 'button', className: 'pill', textContent: text });
  b.setAttribute('aria-pressed', String(pressed));
  b.addEventListener('click', onClick);
  return b;
}

function emailInstead(prefix) {
  statusEl.textContent = prefix + ' ';
  statusEl.append(el('a', { href: `mailto:${ownerEmail}?subject=${encodeURIComponent('Meeting request')}`, textContent: `Email ${ownerEmail}.` }));
}

function render() {
  const slots = freeSlots(cfg, meeting().minutes, busy).filter((s) => !taken.has(s) && s !== current?.start);
  const byDay = new Map();
  for (const s of slots) {
    const k = dayKey.format(s);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(s);
  }
  daysEl.replaceChildren();
  timesEl.replaceChildren();
  if (!byDay.size) { emailInstead('No times are free in the next few weeks.'); form.hidden = true; $('[data-move]').hidden = true; return; }
  statusEl.textContent = '';
  if (!byDay.has(selectedDay)) selectedDay = byDay.keys().next().value;
  for (const [k, list] of byDay) daysEl.append(pill(dayLabel.format(list[0]), k === selectedDay, () => { selectedDay = k; selectedStart = 0; render(); }));
  const today = byDay.get(selectedDay);
  if (!today.includes(selectedStart)) selectedStart = 0;
  for (const s of today) timesEl.append(pill(timeLabel.format(s), s === selectedStart, () => {
    selectedStart = s; render();
    (change ? $('[data-move]') : form).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  form.hidden = !selectedStart || !!change;
  $('[data-move]').hidden = !selectedStart || !change;
  if (selectedStart) {
    $('[data-chosen]').textContent = `${meeting().name}, ${meeting().minutes} min · ${fullLabel.format(selectedStart)}`;
    $('[data-move-chosen]').textContent = `New time: ${fullLabel.format(selectedStart)}`;
  }
}
root.querySelectorAll('input[name=meeting]').forEach((i) => i.addEventListener('change', () => { selectedStart = 0; render(); }));

// Tell the owner (at most once a day per browser) when the calendar can't be reached.
function alertOwner(status) {
  if (!cfg.web3formsKey) return;
  try {
    if (Date.now() - Number(localStorage.getItem('booking-alert') || 0) < 86_400_000) return;
    localStorage.setItem('booking-alert', String(Date.now()));
  } catch { /* storage off: still send */ }
  notify('Booking page cannot reach your calendar',
    `A visitor could not see your availability (HTTP ${status}). Bookings fall back to email until this is fixed. Most likely: the app-specific password in Netlify (CALDAV_PASSWORD) was revoked, or your Apple ID password changed. Make a new one at account.apple.com, update it in Netlify and redeploy.`);
}

function notify(subject, message, replyTo = ownerEmail) {
  if (!cfg.web3formsKey) return Promise.resolve();
  return fetch('https://api.web3forms.com/submit', {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ access_key: cfg.web3formsKey, subject, from_name: 'Booking page', name: 'Booking page', email: replyTo, message }),
  });
}

// Look up the booking being moved: its title, length and current time.
async function loadChange() {
  try {
    const res = await fetch(`${api('cancel')}?${new URLSearchParams(change)}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !(data.minutes > 0)) {
      root.querySelectorAll('[data-step]').forEach((n) => (n.hidden = true));
      const msg = data.error === 'gone' ? 'This booking has already been cancelled. You can book a new time.'
        : data.error === 'past' ? 'This call has already taken place.'
        : 'This change link is not working.';
      $('[data-moving]').hidden = false;
      $('[data-moving-what]').textContent = msg;
      if (data.error === 'gone' || data.error === 'past') $('[data-moving-when]').replaceChildren(el('a', { href: '/book/', textContent: 'Book a new time' }));
      else $('[data-moving-when]').textContent = `Please email ${ownerEmail} and I will move it for you.`;
      return false;
    }
    current = { summary: String(data.summary || ''), start: Number(data.start), minutes: Number(data.minutes), join: String(data.join || '') };
  } catch {
    emailInstead('Your booking could not be loaded right now.');
    return false;
  }
  $('[data-moving]').hidden = false;
  $('[data-moving-what]').textContent = current.summary;
  $('[data-moving-when]').textContent = `Currently ${fullLabel.format(current.start)}. Choose a new time below.`;
  $('[data-step-type]').hidden = true;
  $('[data-time-label]').textContent = '1 · New time';
  $('[data-move-keep]').href = `/book/cancel/?${new URLSearchParams(change)}`;
  $('[data-title]').textContent = 'Change your booking';
  $('[data-intro-text]').textContent = 'Pick a new time. Your meeting link and notes stay the same, and you will get an updated invite.';
  document.title = `Change your booking | ${cfg.owner.name}`;
  return true;
}

async function load() {
  if (change && !(await loadChange())) return;
  try {
    const res = await fetch(api('busy'), { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (res.status === 502 || res.status === 503) alertOwner(res.status);
    if (!res.ok) throw new Error(String(res.status));
    busy = parseBusy(await res.json());
    // The booking being moved should not block the times around itself.
    if (current) busy = busy.filter(([s, e]) => !(s === current.start && e === current.start + current.minutes * 60_000));
    render();
  } catch {
    emailInstead('Live availability is not available right now.');
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.textContent = '';
  const data = new FormData(form);
  const name = String(data.get('name') ?? '').trim();
  const email = String(data.get('email') ?? '').trim();
  const organisation = String(data.get('organisation') ?? '').trim();
  const notes = String(data.get('notes') ?? '').trim();
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !notes) {
    errorEl.textContent = 'Please add your name, a valid email address and a line on what you would like to discuss.';
    return;
  }
  if (data.get('botcheck')) return;

  const m = meeting();
  const start = selectedStart;
  const toolId = String(data.get('tool') ?? '');
  const tool = cfg.meetingTools.find((t) => t.id === toolId);
  const who = organisation ? `${name} (${organisation})` : name;

  const reset = () => { submitBtn.disabled = false; submitBtn.textContent = 'Confirm booking'; };
  submitBtn.disabled = true;
  submitBtn.textContent = 'Booking…';

  let result;
  try {
    const res = await fetch(api('book'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({ start, type: m.id, tool: toolId, name, email, organisation, notes, zone, botcheck: data.get('botcheck') ? 1 : 0 }),
    });
    const out = await res.json().catch(() => ({}));
    if (res.status === 409) {
      taken.add(start); selectedStart = 0; reset(); render();
      statusEl.textContent = 'Sorry, that time has just been taken. Please choose another.';
      statusEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (res.status === 429) {
      reset();
      errorEl.textContent = out.error === 'guest-limit'
        ? `You already have calls booked with me. To change one, use the link in its calendar invite, or email ${ownerEmail}.`
        : `Bookings are paused for today. Please email ${ownerEmail} and I will find a time.`;
      return;
    }
    if (!res.ok) throw new Error(out.error || String(res.status));
    result = out;
  } catch {
    reset();
    errorEl.textContent = `That did not go through. Please try again, or email ${ownerEmail}.`;
    return;
  }

  // Tell the owner. The booking is already safe in their calendar, so a failure here is not shown.
  const theirTime = zone === cfg.timezone ? [] : [`Their time: ${fullLabel.format(start)}`];
  notify(`Booking: ${m.name}, ${who}, ${ownerLabel.format(start)}`, [
    `${m.name}, ${m.minutes} min · ${ownerLabel.format(start)}`, ...theirTime,
    `Meet on: ${tool ? tool.name : 'their organisation’s link'}`,
    ...(organisation ? [`Organisation: ${organisation}`] : []), '', notes, '',
    result.invited ? `In your calendar. A calendar invite has gone to ${email}.` : `In your calendar. ${email} is one of your own addresses, so no invite was sent.`,
  ].join('\n'), email).catch(() => {});

  taken.add(start);
  $('[data-done-day]').textContent = dayOnly.format(start);
  $('[data-done-time]').textContent = `${timeLabel.format(start)} – ${timeZoneLabel.format(start + m.minutes * 60_000)}`;
  $('[data-s-meeting]').textContent = `${m.name}, ${m.minutes} minutes`;
  $('[data-s-where]').textContent = tool ? (tool.url ? tool.name : `${tool.name}. I will email you the link.`) : 'Your organisation’s link. Please reply to the invite with it.';
  $('[data-s-invite]').textContent = result.invited ? `Sent to ${email}. Not there in a few minutes? Check your spam folder.` : 'Added to the calendar.';
  if (tool?.url) { const j = $('[data-join]'); j.href = tool.url; j.textContent = `Join on ${tool.name}`; j.hidden = false; }
  if (String(result.cancelUrl || '').startsWith('http')) { const c = $('[data-cancel]'); c.href = result.cancelUrl; c.hidden = false; }
  if (!result.invited) {
    const ics = icsFor({ start, minutes: m.minutes, title: `${m.name} with ${cfg.owner.name}`, description: notes, location: tool?.url || tool?.name || '', uid: `${start}@booking-copy` });
    const a = $('[data-ics]'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.hidden = false;
  }
  root.querySelectorAll('[data-step], [data-intro]').forEach((n) => (n.hidden = true));
  form.hidden = true;
  document.title = `Booked: ${dayOnly.format(start)} | ${cfg.owner.name}`;
  const done = $('[data-done]');
  done.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  done.focus({ preventScroll: true });
});

// Moving an existing booking to the chosen time.
$('[data-move-go]').addEventListener('click', async () => {
  if (!change || !current || !selectedStart) return;
  const btn = $('[data-move-go]');
  const err = $('[data-move-error]');
  err.textContent = '';
  btn.disabled = true;
  const start = selectedStart;
  const from = current.start;
  try {
    const res = await fetch(api('reschedule'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({ ...change, start }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.error === 'unavailable') {
      taken.add(start); selectedStart = 0; btn.disabled = false; render();
      statusEl.textContent = 'Sorry, that time has just been taken. Please choose another.';
      statusEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!res.ok) {
      btn.disabled = false;
      err.textContent = data.error === 'too-many-changes' ? `This booking has been changed several times already. Please email ${ownerEmail}.`
        : data.error === 'gone' ? 'This booking has been cancelled.'
        : `That did not go through. Please try again, or email ${ownerEmail}.`;
      return;
    }
  } catch {
    btn.disabled = false;
    err.textContent = `That did not go through. Please try again, or email ${ownerEmail}.`;
    return;
  }

  notify(`Moved: ${current.summary}, now ${ownerLabel.format(start)}`,
    `The guest moved "${current.summary}"\nfrom ${ownerLabel.format(from)}\nto   ${ownerLabel.format(start)}\n\nYour calendar has been updated and they have been sent the updated invite.`).catch(() => {});

  $('[data-done-label]').textContent = 'Booking moved';
  $('[data-done-day]').textContent = dayOnly.format(start);
  $('[data-done-time]').textContent = `${timeLabel.format(start)} – ${timeZoneLabel.format(start + current.minutes * 60_000)}`;
  $('[data-s-meeting]').textContent = `${current.summary}, ${current.minutes} minutes`;
  $('[data-s-where]').textContent = current.join ? new URL(current.join).hostname.replace(/^www\./, '') : 'As in your invite';
  $('[data-s-invite]').textContent = 'An updated invite is on its way to your email. The old time has been released.';
  if (current.join) { const j = $('[data-join]'); j.href = current.join; j.textContent = 'Join link'; j.hidden = false; }
  const c = $('[data-cancel]'); c.href = `/book/cancel/?${new URLSearchParams(change)}`; c.hidden = false;
  root.querySelectorAll('[data-step], [data-intro], [data-moving], [data-move]').forEach((n) => (n.hidden = true));
  document.title = `Moved: ${dayOnly.format(start)} | ${cfg.owner.name}`;
  const done = $('[data-done]');
  done.hidden = false;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  done.focus({ preventScroll: true });
});

load();
