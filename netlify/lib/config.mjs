// Settings: public ones from public/booking.config.json, secrets from Netlify's environment.
import config from '../../public/booking.config.json' with { type: 'json' };

export { config };

export function settings(env = process.env) {
  const bookingCalendar = (env.BOOKING_CALENDAR || '').trim();
  return {
    caldav: { base: env.CALDAV_URL || 'https://caldav.icloud.com/', user: env.CALDAV_USER || '', password: env.CALDAV_PASSWORD || '' },
    secret: env.BOOKING_SECRET || '',
    bookingCalendar: bookingCalendar.toLowerCase(),
    busyCalendars: (env.BUSY_CALENDARS || bookingCalendar).split(',').map((n) => n.trim().toLowerCase()).filter(Boolean),
    organizerEmail: (env.ORGANIZER_EMAIL || env.CALDAV_USER || config.owner.email || '').toLowerCase(),
    ownerEmails: [config.owner.email, ...(env.OWNER_EMAILS || '').split(',')].map((e) => String(e || '').trim().toLowerCase()).filter(Boolean),
    siteUrl: (env.SITE_URL || env.URL || '').replace(/\/$/, ''),
    allowedOrigins: (env.ALLOWED_ORIGINS || env.URL || '').split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean),
    configured: Boolean(env.CALDAV_USER && env.CALDAV_PASSWORD && env.BOOKING_SECRET && bookingCalendar),
  };
}

/** CORS headers for an allowed origin; same-origin requests need none. */
export function corsFor(req, s, methods) {
  const origin = req.headers.get('origin');
  const allowed = origin && s.allowedOrigins.includes(origin) ? origin : '';
  return {
    ...(allowed ? { 'Access-Control-Allow-Origin': allowed, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

/** Writes must come from the booking page itself (or an allowed embedding site). */
export function originAllowed(req, s) {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  if (s.allowedOrigins.includes(origin)) return true;
  try { return origin === new URL(req.url).origin; } catch { return false; }
}
