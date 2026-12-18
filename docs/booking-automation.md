# BrizBuilder booking automation

**Build proposal · Pilot with Lashing Out With Val · No live changes**

[Open the interactive walkthrough](./booking-automation.html)

Keep the client's scheduler. When a customer confirms an online appointment, show one booking in BrizBuilder. Send one scheduling event to Meta only when the business has enabled sharing and the event meets Meta's requirements. A failure at Meta must never affect a booking.

## What a client does once

| Step | Client or agency owner | BrizBuilder automates |
| --- | --- | --- |
| 1. Choose the client | Choose **Track bookings** in the correct workspace and pick Square. | Create isolated settings from the standard template. Start in preview with sharing off. |
| 2. Connect the calendar | Sign in at Square, grant read access and confirm the location, staff and services. | Discover locations, show the account name, check access and flag ambiguous ownership. |
| 3. Choose reporting | Choose the Meta ad account and the dataset that receives events, or start with Square only. | Verify read and send permissions separately. Check duplicate event sources, time zone, currency and supported reporting windows. |
| 4. Check and activate | Review the preview and approve the intended data uses. | Test a sample, show what will be included, record the activation time and start monitoring. Enable live sharing separately only after verification. |

**Val's starting template** includes new customer-confirmed appointments for her selected location and staff after activation. It includes direct Square links as well as the embedded calendar. Square's [booking source](https://developer.squareup.com/reference/square/enums/BookingBookingSource) identifies a customer using Square, but cannot establish which website sent that person. Label the source **Square online**. Exclude staff entries, unconfirmed requests and historical imports from conversion counts. No second form, browser Pixel, fee changes or new booking calendar.

## Build in this order

### 1. Prove the two connections first

- **Square.** Configure the BrizBuilder application once per environment. Register the existing public webhook URL for `booking.created` and `booking.updated`, preserve invoice and revocation events, configure the matching signature key and test delivery. Confirm seller-level read access with `APPOINTMENTS_READ` and `APPOINTMENTS_ALL_READ`. Request merchant or customer read access only for features that require it. Check availability on Val's account. [Square instructions](https://developer.squareup.com/docs/bookings-api/use-webhooks)
- **Meta.** Verify the selected dataset belongs to the correct client and is linked to the intended ad account. Use synthetic data in Test Events to test the actual `Schedule` event and proposed source. Record the outcome separately from a connection check. Exclude all test data from live reporting.
- **Critical decision.** A server-to-server event still needs a truthful source. For website events Meta requires the real event URL and browser user agent. A [Square booking](https://developer.squareup.com/reference/square/objects/Booking) alone provides neither. Verify whether a supported source and sufficient data exist for this specific flow. Never substitute the webhook server's browser details, assign the last visitor's click or relabel a web booking to pass validation. If evidence is missing, keep Meta sending off and show the reason. [Meta event requirements](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/)
- **Data use.** Require seller authorization, confirm permitted measurement uses under [Square's terms](https://squareup.com/us/en/legal/general/developers) and Meta's terms, check customer permissions and opt-outs, and pause any use that is unclear. Treat ad optimization as a separate use to verify. If permitted, minimize and [hash contact fields as Meta specifies](https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters/). Exclude notes, service descriptions, payment and card details. Never treat booking as marketing consent.

**Pass condition.** A verified test booking can be read and mapped to exactly one workspace. Live Meta delivery stays disabled until both the data-use and event-source checks pass. A successful API response alone cannot prove ad credit.

### 2. Automate the booking record

1. Verify Square's signature on the raw request. Resolve environment, merchant and location to the authorized organization and client. Quarantine unknown or ambiguous mappings. Persist a minimal receipt and a recoverable job in one transaction before replying. Duplicate receipts are safe to acknowledge. [Square delivery and retry behavior](https://developer.squareup.com/docs/webhooks/overview)
2. Read the current booking and compare its version to the stored version. Recheck the connection, selection and activation date. Ignore older deliveries. Keep one booking per client, provider account and external booking ID. Keep the provider event ID separate so a later update still applies.
3. On the first valid confirmation, link the Square customer ID to one client-scoped contact. Reuse an unambiguous existing contact, flag conflicting matches and retain the booking if contact data is unavailable. Add a booked CRM opportunity only where needed. A repeat appointment is another booking, not automatically a new customer. Keep the original acquisition source.
4. Save the appointment and any eligible outbound work together. A worker sends in the background and records a safe status. Re-check consent and the current booking before sending. Never push imported appointments back to Square, external calendars or unrelated CRM follow-ups by default.

| What Square reports | What the CRM shows | New Meta event |
| --- | --- | --- |
| Pending or declined | No confirmed appointment | None |
| First accepted online booking | One confirmation | One eligible `Schedule` at most |
| Repeated notification or reschedule with the same ID | Update that appointment | None |
| Cancelled or marked no-show | Keep history and update outcome | None. Suppress any pending send. An earlier event may remain in Meta. |
| A new booking from the same customer | Same contact, separate appointment | Apply the same eligibility rules |
| Staff-created or historical | Excluded from the pilot | None |

[Square status definitions](https://developer.squareup.com/reference/square/enums/BookingStatus) distinguish a confirmed reservation from attendance. Do not infer payment, a completed service or revenue from an accepted booking. Treat cancellation followed by a new ID as separate records unless the provider supplies a reliable replacement link.

### 3. Make failures recoverable

- Use the same opaque event ID and original event time for every retry of that confirmation. Enforce a unique delivery key per client, destination, provider booking and event type. Never send both Lead and Schedule for the same confirmation. Protect against a second integration reporting the same event.
- Use immediate background processing plus the existing 15-minute worker schedule to retry temporary failures, reclaim abandoned jobs and surface persistent errors. Apply backoff and expiry. Pause on revoked access, invalid permissions or unsupported payloads. Never change event time just to get a late event accepted.
- Each night, compare local records with [Square's paginated booking list](https://developer.squareup.com/reference/square/bookings-api/list-bookings) in bounded windows of appointment start times. Cover the configured advance-booking period and recent changes. Refresh unresolved IDs individually. Use the same update path for repairs. Keep older history and test imports out of live ad sends.
- Show **Last sync**, **Missing bookings**, **Meta paused** and a specific recovery action. Alert the agency only for actionable problems. Redact logs, restrict access by client and audit changes. On disconnect, stop reads and queued sends, remove credentials and follow the applicable provider deletion obligations. Test disconnects without altering unrelated billing permissions.

### 4. Report the three numbers separately

| Number | How to calculate it |
| --- | --- |
| Square confirmations | Distinct eligible booking IDs by first confirmation date. Show subsequent cancellations and no-shows alongside the original count. |
| Events Meta accepted | Distinct deliveries acknowledged by Meta. Break out skipped, failed, awaiting retry and test events. |
| Bookings Meta credited to ads | Read aggregated scheduling actions from Ads Insights for the selected account, date range and reporting setting. Prefer [seven-day click](https://developers.facebook.com/docs/marketing-api/reference/ads-action-stats/) where supported. Show the actual setting and refresh time. |

Extend the report to fetch booking actions explicitly. Validate the action type, reporting date, currency and time zone against Ads Manager. If another source also emits scheduling events, isolate the relevant conversions or label the figure account-wide. Divide corresponding spend by attributed bookings for cost per attributed booking. Show **Unavailable** for unsupported or missing data and a dash for division by zero. Never infer a customer's ad from a total or classify unmatched bookings as organic. A client first seen after activation may be a returning customer. Use **First seen** unless history proves otherwise.

## Where this fits in the current code

| Area | Reuse | Add |
| --- | --- | --- |
| Square | [OAuth and signature checks](../lib/square.ts), [event parser](../lib/square-core.ts), [webhook](../app/api/integrations/square/webhook/route.ts), [tenant routing](../db/supabase-square.ts) | Read-only booking mode, actual granted scopes, booking parser and selection rules. Preserve the existing invoice grant and merchant uniqueness. Do not request billing write access for tracking alone. |
| Supabase | [Existing tables](../supabase/migrations/20260717150000_brizbuilder_initial_schema.sql), [appointment constraints](../supabase/migrations/20260827010000_callrail_transcript_enrichment.sql), [event receipts](../supabase/migrations/20260724002447_stripe_embedded_security.sql) | Migrate the allowed appointment sources for imported bookings. Add scoped sync settings, external ID and version links, retry jobs and delivery history. Apply row-level security and tenant-safe foreign keys. Reclaim stuck receipts safely. |
| Meta | [Per-client credentials](../lib/meta-conversions-store.ts), [event sender](../lib/meta-conversions.ts), [eligibility](../lib/meta-eligibility.ts) | Keep the click-ID check on public website leads. Use a separately tested decision for authorized provider events. Record a reason when blocked. Never fabricate a click ID or grant permission to a public payload. |
| Operations | [Scheduled worker](../worker/index.ts), [Ads Insights](../lib/meta-ads.ts), [report](../lib/meta-ads-report.ts) | Independent retries, reconciliation, scheduling actions and a client health panel. Keep existing ad spend and lead calculations intact. |

## Repeat it for the next business

**Reuse the workflow.** Every booking provider implements the same operations — connect, discover locations, verify incoming updates, read current bookings, list changes, check access and disconnect. Map each provider to client, merchant, external booking ID, version, customer reference, origin, status, location, confirmation time and appointment time. Declare unsupported capabilities explicitly. If a provider has no notifications but supports listing, use scheduled reads.

**Copy only defaults.** The template carries filter rules, retry settings, report layout and the preferred reporting window. Each business supplies its own authorization, location selection, activation time, dataset, ad account and sharing decision. Never copy credentials, customers, consent or queued events. A second Square client should require configuration alone. A different scheduler requires its own connector and the same acceptance tests.

## Pilot and release checklist

- [ ] Run synthetic tests for invalid signatures, wrong merchant, duplicate confirmation, pending then accepted, out-of-order updates, rescheduling, cancellation, no-show, and the same customer booking again.
- [ ] Simulate lost notifications, provider outages, missing consent, expired access and a duplicate retry. Confirm recovery adds no duplicate bookings or conversions.
- [ ] Connect Val with authorization. Start in read-only preview. Reconcile a normal booking made through her existing flow and check a direct Square booking separately. No dummy customer, live charge or setting changes are required for the preview.
- [ ] Enable CRM sync for Val only. Confirm no duplicate notifications, invoices, calendar events or changes to Square. Run Meta tests separately and keep live reporting off if requirements are unresolved.
- [ ] Over a proposed 30-day pilot, reconcile all in-scope confirmations, resolve every discrepancy and compare the report with Ads Manager on the same basis. Track failures separately from unattributed bookings. Prove zero duplicate deliveries and zero cross-client records in the controlled tests.
- [ ] Set up a second isolated test business with the same template and no code edits. Verify that it cannot read Val's data, send to her dataset or reuse her credentials. Roll out by client only after the relevant checks pass.

**Rollback.** Pause Meta independently at any point. If the booking import is faulty, pause the client's import jobs and reconcile before resuming. Square remains in control of appointments, deposits and fees throughout.
