# Square booking pilot

This first release adds read-only booking tracking under **Payments → Square** for a single business. It uses the existing Square checkout and the BrizBuilder calendar. No website edits, tracking scripts, new forms or changes to deposits and cancellation policies are required.

## What the numbers mean

### Where to find a booking

Open **Leads** and search for the customer. A new buyer's confirmed online booking creates a regular **Square** lead in **Appointment Booked** using the date the customer booked. It counts in the list, pipeline and lead CSV. **Calendar → Agenda** shows the appointment by service date. A reschedule updates that appointment. Cancellations and no-shows appear in the lead's appointment history and leave the CRM lead intact.

For a confirmed appointment, opening the lead loads missing phone and email directly from Square for authorized owners and client managers. Calendar also offers **View contact**. The lookup checks the live booking, customer and connection. It never saves those details to the lead, CSV or edit form. Search and exports use the contact information already saved in the CRM.

A repeat booking for the same Square customer can share the same lead. An unambiguous matching open lead retains its original date, stage, source and permissions. Look it up by name with all sources and dates selected. Separate bookings can therefore outnumber leads. Use **Payments → Square** to check sync status.

### Booking counts

- **Confirmed** counts accepted appointments that are still marked accepted. A customer may book more than once. A confirmation does not establish attendance, payment or ad credit.
- **Canceled** and **No-shows** count subsequent outcomes of appointments BrizBuilder previously saw as accepted. A canceled request first seen after cancellation stays out of the calendar. Only its ID, version, status, timestamps and workspace mapping are kept to block stale updates.
- **Waiting** and **Failed** count updates in the processing queue. Several notifications can refer to the same appointment.
- **Meta sharing off** applies to this booking integration. Website lead reporting is unchanged. Creating a Square lead grants no marketing permissions and sends no advertising events, customer messages, reminders or invoices.

The pilot uses Square's [customer booking source](https://developer.squareup.com/reference/square/enums/BookingBookingSource) for one location, all staff and all services. Direct Square links and embedded calendars share this source. Only bookings created on or after activation qualify. A booking requested earlier and accepted later stays out. A reschedule with the same ID updates the existing appointment. A replacement with a new ID is a separate booking.

## Prepare once per environment

1. Run `npm run test:square` on Node 22. The test suite uses simulated Square and Supabase HTTP responses and a temporary PostgreSQL database with synthetic businesses. It needs no seller credentials.
2. In staging, apply the [booking migration](../supabase/migrations/20261217200000_square_booking_sync.sql) after the Square invoicing schema and then the [lead migration](../supabase/migrations/20261219023427_square_booking_leads.sql) before updating the app and Worker. The latter links confirmed bookings already imported on active production connections. Sandbox bookings stay out of Leads. Keep sandbox and production in separate databases and use the matching Square credentials.
3. Verify the Square app ID, application secret, redirect URI and existing encryption key in server settings. Never rotate that key as part of setup. Use the callback path `/api/integrations/square/callback`. Keep the sandbox for testing. Sandbox bookings can appear in test counts and stay off the live CRM calendar.
4. Configure [Square notifications](https://developer.squareup.com/docs/bookings-api/use-webhooks) on the existing subscription at `/api/integrations/square/webhook`. Preserve invoice events and `oauth.authorization.revoked`. Add `booking.created` and `booking.updated`. Set `SQUARE_WEBHOOK_URL` to the exact subscribed URL and `SQUARE_WEBHOOK_SIGNATURE_KEY` to its matching secret. Verify signed delivery and rejection of invalid signatures. A configured key alone does not prove delivery.
5. Deploy the app and Worker together. Verify that the every-minute booking schedule and the 15-minute schedule are both running. Test the full connection and event flow with a sandbox account before production rollout. The production application and database need the same rollout order.

## Repeat for each client

1. Confirm the business approves the intended use of appointment and customer data. Select that business in BrizBuilder. A business owner or authorized agency owner opens **Payments → Square → Connect bookings**. If invoicing is already connected, use **Add booking access** with the same Square seller.
2. The owner signs in directly at Square. A new booking connection requests `MERCHANT_PROFILE_READ`, `APPOINTMENTS_READ`, `APPOINTMENTS_ALL_READ` and `CUSTOMERS_READ`. Check for seller-level access to [appointments](https://developer.squareup.com/docs/bookings-api/use-webhooks). A previously active invoice connection retains its existing invoice permissions.
3. Choose **Find Square locations**, select the branch and use **Preview bookings**. This reads one page of up to 50 appointments starting in the next 30 days. Only the qualifying count, location and availability of further pages come back to the browser. A zero count can mean there are no eligible bookings. Verify an expected booking before relying on the integration.
4. Confirm that all staff and services at this branch belong in the report. Check the authorization box and choose **Start tracking**. For Val, compare the next ordinary online confirmation against the Square calendar. Check **Refresh counts** and reload the CRM calendar. Manage appointment changes inside Square.
5. Repeat from step 1 with the next business. Use a separate seller authorization for each. Each seller maps to exactly one business per environment. Selecting only certain staff or sharing one seller across several client workspaces needs additional work.

## Check failures and stop safely

- The signed event stores only an ID and processing state. The worker reads the current booking from Square. It uses matching email or phone to find one unambiguous existing contact within the business. The projection keeps the customer reference and name, with an optional contact link. It omits notes, payment information, phone and email. If customer lookup is temporarily unavailable, the appointment can still appear while the worker retries.
- Recovery checks [Square's booking list](https://developer.squareup.com/reference/square/bookings-api/list-bookings) every minute, up to five businesses per tick. Each run covers seven 30-day windows, beginning seven days before the scan and ending 203 days after it. A location with more than 14 pages continues on the next tick. A missed webhook outside this rolling period may require manual verification. The last scheduled check refers to the latest successful page.
- Duplicate notifications share one receipt. A worker can reclaim an abandoned job after five minutes. After eight failed attempts, check account permissions and use **Retry sync** to schedule another check. Compare results against Square after the next worker cycle.
- **Pause sync** stops new reads and leaves calendar copies in place. **Resume sync** restarts the rolling check from the original activation cutoff. A long pause can leave gaps outside that window.
- **Disconnect Square** removes the calendar copies, pending work and the stored connection for that business, including invoicing access if shared. It stops live contact lookups. CRM leads and contacts, original Square appointments and invoices remain. Use pause when billing access must stay connected.

## Verified bookings from Meta (optional)

The Ads tab has a **Bookings from ads** panel. An owner can switch on **Send bookings to Meta** in Connections. It is off by default. From then on each new confirmed online booking is sent once as a `Schedule` event with the customer's email and phone hashed, plus the booked service price. Reading prices needs `ITEMS_READ`, granted by reconnecting Square through **Allow price access**. The event uses `system_generated` because Square supplies no browser details. Confirm in Meta Events Manager that these events are received and credited before relying on the verified figures.

## Before adding ad reporting

Follow the [booking automation proposal](./booking-automation.md) for the separate Meta phase. A [Square booking](https://developer.squareup.com/reference/square/objects/Booking) alone does not supply the original browser and page details for a [Meta website event](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/). Verify permitted data use, a truthful event source, customer permissions and test-event delivery before enabling any future sharing. Keep confirmed bookings, accepted events and aggregate ad credit separate.
