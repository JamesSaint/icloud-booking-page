# Deployment, step by step

About 20 minutes. You need your Apple ID (with two-factor authentication), a GitHub account and a Netlify account. Netlify's free plan is enough.

## 1. Choose your booking calendar

In Apple Calendar, decide which calendar bookings go into, for example **Work**. Note its exact name as shown in the sidebar.

- That calendar's events make you busy on the page. To count others too (say Personal), you'll list them in `BUSY_CALENDARS`.
- All-day events in a counted calendar block the whole day. Keep reminders like bin days in a calendar that isn't counted.

## 2. Create an app-specific password

1. Go to [account.apple.com](https://account.apple.com) and sign in.
2. Open **Sign-In and Security → App-Specific Passwords**, then choose **+**.
3. Name it "Booking page" and copy the password it shows (`xxxx-xxxx-xxxx-xxxx`). You can't see it again, but you can always make a new one.

## 3. Deploy

1. Open the repository on GitHub and click **Deploy to Netlify**.
2. Connect GitHub when asked. Netlify creates a copy of the repository in your account.
3. Fill in the four values:
   - `CALDAV_USER`: your Apple ID email.
   - `CALDAV_PASSWORD`: the app-specific password from step 2.
   - `BOOKING_CALENDAR`: the calendar name from step 1, exactly.
   - `BOOKING_SECRET`: a long random string. Run `openssl rand -base64 32` in Terminal, or use a password manager's generator.
4. Click **Deploy**. The first deploy takes about a minute.

Without the button: fork the repository, then in Netlify choose **Add new project → Import an existing project**, pick your fork, and add the four variables under **Project configuration → Environment variables**. Build settings come from `netlify.toml`.

> **"Build blocked: unrecognized Git contributor"?** On the free plan, Netlify only builds private-repository commits from a connected Git account. Go to **Team settings → Members → Git contributors** and connect GitHub, then **Deploys → Trigger deploy**.

## 4. Check the connection

Open `https://<your-site>.netlify.app/api/busy`.

- `{"busy":[…]}` means it can read your calendar. The list holds only start and end times.
- `{"error":"not-configured"}`: one of the four variables is missing. Add it, then **Trigger deploy**, because variables apply only after a new deploy.
- `{"error":"calendar"}`: sign-in failed or the calendar name doesn't match. Check `CALDAV_USER`, make a fresh app-specific password, and compare `BOOKING_CALENDAR` with the name in Calendar, including capitals and brackets. **Deploys → your deploy → Functions → busy** shows the exact reason in its log.

## 5. Make it yours

Edit `public/booking.config.json` in your repository. GitHub's web editor is fine. Netlify redeploys on every commit, and the deploy fails with a clear message if something in the file is wrong. Each successful deploy uses 15 of the free plan's 300 monthly credits, so make all your edits, then commit once.

1. **`owner`**: your name and the email guests should contact.
2. **`page`**: title, intro text and `homeUrl` (your main website, for the "Back to site" links).
3. **`timezone`** and **`weeklyHours`**: when you can be booked.
4. **`meetingTypes`**: names and lengths.
5. **`meetingTools`**: paste a standing link for each tool you use, and delete the others.
   - **Zoom:** Profile → Personal Meeting ID → copy the invite link. Turn on the **waiting room**, because everyone gets the same room.
   - **Teams:** create one meeting (or use "Meet now") and copy its join link. The lobby lets you admit people.
   - **Google Meet:** meet.google.com → New meeting → **Create a meeting for later**. The link doesn't expire.
6. **`bankHolidays`** and **`closedDates`**: set to your region, or `""`.

### Email notifications (optional)

1. Go to [web3forms.com](https://web3forms.com), enter your email, and copy the access key you're sent.
2. Paste it into `web3formsKey`. It's public by design and can only send to that address.

You'll get "Booking: …", "Moved: …" and "Cancelled: …" emails, plus an alert if the page ever can't reach your calendar.

## 6. Test it properly

1. Open `/book/`. Your hours, meeting types and tools should show, without your existing meetings.
2. Book a slot using an address **that is not on your Apple ID**, for example `yourname+test@gmail.com`. Addresses on your Apple ID count as you, and you'd get a duplicate event.
3. Check:
   - **The event:** it's in your booking calendar with the guest listed.
   - **The guest's invite:** it arrived from iCloud with the meeting link, and the slot is gone from the page.
   - **Your notification:** if Web3Forms is set up, you got a "Booking:" email.
4. Open the invite and click the change-or-cancel link, then **Choose another time** and pick a new slot. The event moves in your calendar, the guest gets an updated invite, and you get a "Moved:" email.
5. Use the same link again and choose **Cancel this call**. The event disappears, the guest gets a cancellation, the slot returns, and you get a "Cancelled:" email.

## 7. Go live

- Link to `https://<your-site>.netlify.app/book/` from your website and email signature.
- Or give it your own address: **Domain management → Add a domain** (for example `book.yourdomain.com`), follow Netlify's DNS steps, then set `SITE_URL=https://book.yourdomain.com` so change and cancel links use it, and redeploy.

## Keeping it running

- **Changed your Apple ID password?** Make a new app-specific password, update `CALDAV_PASSWORD` and trigger a deploy.
- **A day off:** add an all-day event to the booking calendar.
- **Updates from this repository:** use GitHub's **Sync fork**, or copy the changed files. Your `booking.config.json` is the only file you normally edit, so merges stay simple.
