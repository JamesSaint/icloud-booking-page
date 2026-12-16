// Guest cancel page: /book/cancel/?b=<id>&t=<token>
const cfg = await fetch('/booking.config.json', { cache: 'no-cache' }).then((r) => r.json());
const root = document.querySelector('[data-cancel-page]');
const $ = (sel) => root.querySelector(sel);
const status = $('[data-status]');
const q = new URLSearchParams(location.search);
const api = `${cfg.apiBase || ''}/api/cancel?${new URLSearchParams({ b: q.get('b') || '', t: q.get('t') || '' })}`;
const when = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const ownerWhen = new Intl.DateTimeFormat('en-GB', { timeZone: cfg.timezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });

document.title = `Change or cancel a booking | ${cfg.owner.name}`;
for (const a of document.querySelectorAll('[data-owner-home]')) { a.textContent = cfg.owner.name; a.href = cfg.page.homeUrl || '/'; }
for (const a of document.querySelectorAll('[data-home]')) a.href = cfg.page.homeUrl || '/';

const messages = {
  'not-found': `This link is not valid. Please email ${cfg.owner.email}.`,
  gone: 'This booking has already been cancelled or moved. You can book another time.',
  past: 'This call has already taken place.',
};

async function show() {
  try {
    const res = await fetch(api, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { status.textContent = messages[data.error] || `Something went wrong. Please email ${cfg.owner.email}.`; return; }
    status.hidden = true;
    $('[data-home-only]').hidden = true;
    $('[data-what]').textContent = data.summary || 'Your call';
    if (Number.isFinite(data.start)) $('[data-when]').textContent = when.format(data.start) + (data.minutes ? ` · ${data.minutes} minutes` : '');
    $('[data-change]').href = `/book/?${new URLSearchParams({ change: q.get('b') || '', t: q.get('t') || '' })}`;
    if (cfg.limits?.changesPerBooking === 0) $('[data-change]').hidden = true;
    $('[data-confirm]').hidden = false;
  } catch {
    status.textContent = `Your booking could not be loaded right now. Please email ${cfg.owner.email}.`;
  }
}

$('[data-go]').addEventListener('click', async () => {
  const btn = $('[data-go]');
  btn.disabled = true;
  try {
    const res = await fetch(api, { method: 'POST', signal: AbortSignal.timeout(20_000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error);
    $('[data-confirm]').hidden = true;
    $('[data-done]').hidden = false;
    if (cfg.web3formsKey) {
      const at = Number.isFinite(data.start) ? ownerWhen.format(data.start) : '';
      fetch('https://api.web3forms.com/submit', {
        method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          access_key: cfg.web3formsKey, subject: `Cancelled: ${data.summary}${at ? ', ' + at : ''}`,
          from_name: 'Booking page', name: 'Booking page', email: cfg.owner.email,
          message: `The guest cancelled "${data.summary}"${at ? ' on ' + at : ''} from the link in their invite. It has been removed from your calendar and they have been sent a cancellation.`,
        }),
      }).catch(() => {});
    }
  } catch {
    btn.disabled = false;
    status.hidden = false;
    status.textContent = `That did not go through. Please try again, or email ${cfg.owner.email}.`;
  }
});

show();
