---
name: icloud-booking-page
description: Set up, customise or troubleshoot a self-hosted booking page (a Calendly alternative) that books meetings straight into the user's iCloud Calendar, using the icloud-booking-page repository on Netlify. Use when someone wants their own booking or scheduling page for Apple Calendar.
---

# iCloud booking page

You are helping someone run their own booking page from the `icloud-booking-page` repository. Visitors pick a free slot, and a Netlify function writes a confirmed event into the person's iCloud calendar with the guest invited. iCloud emails the guest the invite and any later changes. Read `README.md` and `DEPLOYMENT.md` in the repository before starting; they are the reference for every step below.

## 1. Ask for what you need, in one go

Ask these together, offering the defaults shown, and accept "use the defaults":

1. **Name and contact email** shown on the page (`owner.name`, `owner.email`).
2. **Website address** for "Back to site" links (`page.homeUrl`).
3. **Time zone**, as a city or region. Convert it to an IANA name such as `Europe/London`.
4. **Bookable hours** per weekday (default Mon–Thu 09:30–17:30, Fri 09:30–15:00), **notice** (default 24 hours), **how far ahead** (default 28 days) and **buffer** between meetings (default 15 minutes).
5. **Meeting types**: names and lengths (default a 30-minute intro call and a 60-minute working session). Ask which Zoom plan they have if they offer Zoom: the free Basic plan ends meetings at 40 minutes, so keep every length at 40 or less (for example 20 and 40).
6. **Video tools** and a standing link for each (Zoom Personal Meeting Room, a reusable Teams meeting, a Google Meet "meeting for later"). Tools without a link make guests wait for an emailed link, so suggest dropping unused ones.
7. **Booking calendar**: the exact name in Apple Calendar, and whether any other calendars should also make them busy.
8. **Bank holidays**: all UK nations (`"uk"`), England and Wales, Scotland, Northern Ireland or none, plus any extra closed dates.
9. **Email notifications** through Web3Forms: yes or no.
10. **Moving bookings**: guests can move a booking themselves from the link in their invite (default up to 5 times per booking; `limits.changesPerBooking`, `0` turns it off).

Never ask the person to paste their Apple ID password or app-specific password into the chat. They type it into Netlify themselves.

## 2. Write the configuration

Edit `public/booking.config.json` from their answers. Keep the JSON valid, then run `npm test`: it checks the file the same way Netlify will. Fix every error, and pass the warnings on to them in plain words.

## 3. Deploy

Follow `DEPLOYMENT.md` sections 2–4 with them:

- **App-specific password:** account.apple.com → Sign-In and Security → App-Specific Passwords. They do this step, because it needs their two-factor code.
- **Deploy to Netlify:** the button in `README.md`, or import a fork. Netlify needs four variables:
  - `CALDAV_USER`: their Apple ID.
  - `CALDAV_PASSWORD`: the app-specific password. They paste it into Netlify themselves.
  - `BOOKING_CALENDAR`: the exact calendar name.
  - `BOOKING_SECRET`: a random string. You may generate it with `openssl rand -base64 32`.
- **Optional variables:**
  - `BUSY_CALENDARS`: other calendars that make them busy.
  - `OWNER_EMAILS`: their other addresses.
  - `SITE_URL`: a custom domain.
- **Redeploy after any variable change.** Variables apply only to new deploys.

If you can operate their browser, sign-in pages and pop-ups (GitHub, Netlify, Apple) usually need the person's own click or passkey. Ask them for that click, then carry on.

## 4. Verify, don't assume

1. Open `/api/busy`. It should return `{"busy":[…]}` with times only.
   - `not-configured`: a variable is missing or wasn't redeployed.
   - `calendar`: the sign-in or the calendar name is wrong. The function log in Netlify gives the reason.
2. Book a test call with an address that is **not on their Apple ID**, such as a Gmail plus-address (`name+test@gmail.com`). Then check:
   - one event in the booking calendar, with the guest listed;
   - the guest received the iCloud invite, with the meeting link;
   - the slot has gone from the page;
   - the "Booking:" email arrived, if Web3Forms is on. Mail can take a few minutes to fetch it, so check again before calling it missing.
3. Move it from the invite's link (**Choose another time**). Check that the event moved in the calendar, the guest got an updated invite, and the "Moved:" email arrived.
4. Cancel from the same link. Check that the event is gone, the guest got a cancellation, the slot is back, and the "Cancelled:" email arrived.

## Known pitfalls (all real, all seen)

- **Duplicate event after a test booking.** The test address belongs to their Apple ID, so iCloud added a second copy for "them". Use a plus-address, or add the address to `OWNER_EMAILS`.
- **Days unexpectedly unavailable.** An all-day event in a counted calendar blocks the whole day. Move reminders (bins, family travel) to a calendar that isn't counted, or narrow `BUSY_CALENDARS`.
- **Guests' accept or decline doesn't show in Calendar.** Replies go to the organiser's email. They update Calendar only if that email is hosted by iCloud. Bookings are already confirmed, and the invite tells guests to use its change-or-cancel link rather than replying, so explain this rather than "fixing" it.
- **A 60-minute meeting cut off at 40 minutes.** The organiser is on Zoom's free plan. Set every meeting type to 40 minutes or less.
- **No calendar notification to approve bookings.** That's by design: bookings are confirmed instantly and the organiser is never asked to accept their own event. The Web3Forms email is the heads-up.
- **"Build blocked: unrecognized Git contributor" on Netlify.** On the free plan with a private repository, connect GitHub under Team settings → Members → Git contributors, then trigger a deploy.
- **Everything stopped after an Apple ID password change.** App-specific passwords are revoked. Make a new one, update `CALDAV_PASSWORD` and redeploy.

## Customising

- **Look:** change the variables at the top of `public/assets/booking.css`.
- **Text:** edit `page` in the config.
- **New fields or behaviour:** `public/assets/booking.js` (page), `netlify/functions/book.mjs` and `reschedule.mjs` (server). Run `npm test`, and `npm run test:caldav` if Radicale is installed, before they deploy.
- **Don't relax the protections:** escaping in `icsFor`, origin checks, per-guest, daily and per-booking change limits, and the race checks after writing exist because the form can send invites from the owner's account.
