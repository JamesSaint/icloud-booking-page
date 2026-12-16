# Booking page for iCloud Calendar

A self-hosted alternative to Calendly for people who live in Apple Calendar. Visitors pick a free slot; the meeting goes straight into your iCloud calendar and they get a real calendar invite, with your Zoom, Teams or Google Meet link. No subscription, no third-party account holding your calendar, and it runs on Netlify's free plan.

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/JamesSaint/icloud-booking-page)

## What it does

- **Live availability.** Free times are read from your calendar at the moment someone looks; nothing is synced or copied. Only start and end times leave your account, never titles.
- **Confirmed instantly.** The booking is written to your calendar as a confirmed event with the guest invited. iCloud emails them a proper invite, and if you move or cancel the meeting in Calendar, they are told automatically.
- **Video links built in.** Guests choose Zoom, Teams or Google Meet (whichever you offer), or "my organisation's link" for corporate clients who must host on their own system.
- **Guests can move or cancel.** Every invite carries a private "change or cancel" link. Moving keeps the meeting's length, link and notes, checks the new time live, and iCloud sends the guest an updated invite. Cancelling frees the slot and sends a cancellation. You get an email either way.
- **Fits free video plans.** Set meeting lengths to suit your plan; for example, keep every meeting at 40 minutes or less if you use Zoom's free Basic plan, which ends meetings at 40 minutes.
- **Days off in one tap.** Add an all-day event to your booking calendar and that day disappears from the page. UK bank holidays are blocked automatically (optional: one nation or all of them), and you can list any other closed dates.
- **Works in any time zone.** You set your hours in yours; each visitor sees times in theirs. Daylight-saving changes are handled.
- **Safe by default.** Live clash checks with a buffer either side of every meeting, one winner when two people grab the same slot, per-guest and per-day limits so your account can't be used to send invites in bulk, input that cannot inject anything into calendar files, and change and cancel links signed so they cannot be guessed.
- **Clean and accessible.** One small page with no framework and no tracking, light and dark mode, keyboard and screen-reader friendly, and brand colours in one stylesheet.

## How it works

```
Visitor ──▶ /book/ (static page)
              │  GET  /api/busy    ← reads your calendar over CalDAV (times only)
              │  POST /api/book    ← re-checks, writes the event, invites the guest
              │  POST /api/reschedule ← guest moves it (from the link in the invite)
              │  POST /api/cancel  ← guest cancels it
              ▼
        Netlify Functions ──CalDAV──▶ iCloud Calendar ──▶ invite email to the guest
              │
              └─ optional: Web3Forms email to you ("Booking: …", "Moved: …", "Cancelled: …")
```

Everything is one Netlify site: the page in `public/`, four small functions in `netlify/functions/`. Your settings live in one file, `public/booking.config.json`; your secrets live in Netlify's environment variables.

## What you need

- An Apple ID with two-factor authentication, so you can create an **app-specific password**.
- A free **Netlify** account and a **GitHub** account.
- Optional: a free **Web3Forms** access key, if you want an email each time someone books or cancels. Without it, bookings still land in your calendar.
- Optional: standing links for Zoom (Personal Meeting Room), Teams (a reusable meeting) and/or Google Meet (a "meeting for later").

Other CalDAV calendars (Fastmail, Nextcloud and similar) should work by setting `CALDAV_URL`, but iCloud is the one tested.

## Set it up

The short version is below. **[DEPLOYMENT.md](DEPLOYMENT.md)** walks through every click, and if you use Claude, the skill in [`skill/SKILL.md`](skill/SKILL.md) will ask for your details and do the setup with you.

1. Click **Deploy to Netlify** above. Netlify copies this repository to your GitHub and asks for four values:
   - `CALDAV_USER`: your Apple ID email.
   - `CALDAV_PASSWORD`: an app-specific password (account.apple.com → Sign-In and Security → App-Specific Passwords).
   - `BOOKING_CALENDAR`: the exact name of the calendar bookings go into, as shown in the Calendar app.
   - `BOOKING_SECRET`: any long random string.
2. In your copy of the repository, edit **`public/booking.config.json`**: your name and email, time zone, working hours, meeting types and video links. Commit; Netlify redeploys in about 30 seconds.
3. Open `https://<your-site>.netlify.app/book/`, book a test call with a throwaway address, check the invite arrives, then use the link in the invite to move it and then cancel it.
4. Link to `/book/` from your website, or add a custom domain such as `book.yourdomain.com` in Netlify.

## Configuration

`public/booking.config.json`:

| Setting | What it does |
|---|---|
| `owner.name`, `owner.email` | Shown on the page and used as the organiser. Booking with this address never sends yourself an invite. |
| `page.title`, `page.intro`, `page.homeUrl`, `page.privacyNote` | Page text and the "Back to site" link. |
| `timezone` | Your IANA time zone, e.g. `Europe/London`, `America/New_York`. Your hours are in this zone. |
| `weeklyHours` | Bookable windows per weekday, `1` = Monday … `7` = Sunday. Several windows per day are allowed, e.g. `[["09:00","12:00"],["14:00","17:00"]]`. |
| `slotStepMinutes` | Spacing between start times (30 gives :00 and :30). |
| `bufferMinutes` | Kept clear before and after every event in your calendar. |
| `minNoticeHours`, `horizonDays` | How soon and how far ahead people can book. |
| `meetingTypes` | Each `{ id, name, minutes, description }`. On Zoom's free plan, keep `minutes` at 40 or less. |
| `meetingTools` | Each `{ id, name, url }`. Leave `url` empty and guests are told you'll email a link. Remove tools you don't use. |
| `guestHostsOption` | The "my organisation's link" option; set to `null` to hide it. |
| `bankHolidays` | `"uk"` (every nation's holidays), `"england-and-wales"`, `"scotland"`, `"northern-ireland"`, a comma-separated list, or `""` for none. |
| `closedDates` | Extra closed days, `["2026-12-24", "2026-12-31"]`. |
| `limits` | `upcomingPerGuest` and `newPerDay`, to stop the form being abused; `changesPerBooking` (default 5) caps how often one booking can be moved, and `0` turns moving off. |
| `web3formsKey` | Optional. Public by design: it can only send to the address you registered it with. |
| `apiBase` | Optional. Only if the page is hosted somewhere other than this Netlify site. |

Environment variables (Netlify → Project configuration → Environment variables; see `.env.example`):

| Variable | Required | What it does |
|---|---|---|
| `CALDAV_USER` | yes | Apple ID email. |
| `CALDAV_PASSWORD` | yes | App-specific password. Never your Apple ID password. |
| `BOOKING_CALENDAR` | yes | Exact calendar name bookings go into. |
| `BOOKING_SECRET` | yes | Long random string that signs change and cancel links. Changing it breaks existing links. |
| `BUSY_CALENDARS` | no | Calendars that make you busy, comma-separated. Default: just the booking calendar. |
| `OWNER_EMAILS` | no | Your other addresses (see "Testing" below). |
| `SITE_URL` | no | Your custom domain, so change and cancel links use it. |
| `ALLOWED_ORIGINS` | no | Other websites allowed to call the API, if you host the page elsewhere. |
| `CALDAV_URL` | no | Another CalDAV server. Default `https://caldav.icloud.com/`. |

Every deploy runs `npm test`, which checks `booking.config.json` and stops a broken config from going live.

## Good to know

- **Test with an address that is not on your Apple ID.** Every email address attached to your Apple ID counts as you, so iCloud gives "you" a second copy of the event. With Gmail, use a plus-address such as `you+test@gmail.com`: it arrives in your inbox but counts as a different person. Or list your other addresses in `OWNER_EMAILS` and they are never invited.
- **Which calendars count.** Only the booking calendar blocks time unless you set `BUSY_CALENDARS`. In those calendars, timed events block unless marked "free", and **all-day events block the whole day**, so keep bin days and family reminders in other calendars.
- **Guests' replies.** Bookings are confirmed already, so guests don't need to accept. If they do accept or decline from their own calendar, the reply comes to your email; it only shows up in Calendar if your email is hosted by iCloud.
- **Netlify's free plan and private repositories.** Netlify only builds commits from a connected Git account. If deploys say "unrecognized Git contributor", connect GitHub under Team settings → Members → Git contributors.
- **If you change your Apple ID password**, app-specific passwords stop working. The page then offers email instead and, if Web3Forms is set up, emails you once to say so. Make a new app-specific password, update `CALDAV_PASSWORD` and redeploy.
- **Netlify credits.** The free plan gives 300 credits a month with a hard stop. Running the page costs almost nothing (a booking or availability check is about a second of compute), but **every successful production deploy costs 15 credits**, so you get about 20 deploys a month. Batch your config edits into one commit. If you put this inside a bigger repository, add an `ignore` rule to `netlify.toml` so unrelated commits don't trigger a deploy, e.g. `ignore = "git diff --quiet $CACHED_COMMIT_REF $COMMIT_REF -- netlify public"`. If credits ever run out, the page offers email instead until the next cycle.
- **Web3Forms** sends 250 emails a month for free.

## Security

- Your Apple credentials stay in Netlify's environment and are used only server-side. An app-specific password can read and change your iCloud calendars and contacts, so treat it like a password and revoke it at account.apple.com if it is ever exposed.
- The public `/api/busy` returns only busy start and end times.
- Bookings and cancellations are accepted only from your own site, re-validated on the server, rate-limited, and written with all visitor text escaped.
- Change and cancel links are HMAC-signed with `BOOKING_SECRET`. A moved booking keeps its guest, link and length; only the time changes, and only to a time the page itself would offer.

## Development

```sh
npm test               # availability logic, calendar files and config check
pip install radicale   # a small local CalDAV server, once
npm run test:caldav    # the real functions against it: booking, limits, clashes, moving, cancelling, races
```

Change the look in `public/assets/booking.css` (the variables at the top). The page logic is `public/assets/booking.js`; the server logic is `netlify/functions/` and `netlify/lib/`.

## Licence

MIT. See [LICENSE](LICENSE).
