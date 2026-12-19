"use client";

import { visitTrackingSnippet } from "../../lib/website-events";

/** The app serves both the script and the endpoint, so the tag points at its own origin. */
function trackingBase() {
  return typeof window === "undefined" ? "" : window.location.origin;
}

/**
 * Install instructions for the BrizBuilder visit counter, which feeds Website
 * visitors and Booking attempts on the Ads tab.
 */
export function VisitCounterSetup({
  websiteId,
  hasDomain,
  copied,
  onCopy,
}: {
  websiteId: string;
  hasDomain: boolean;
  copied: string;
  onCopy: (text: string, label: string) => void;
}) {
  const snippet = visitTrackingSnippet(trackingBase(), websiteId);
  return (
    <div className="crm-owner-handoff">
      <div>
        <strong>Visit counter</strong>
        <p>
          Paste this tag into every page, just before <code>&lt;/head&gt;</code>. It counts visitors, which
          ad platform sent them, and clicks on booking links (Square, Calendly, Acuity, Vagaro and others)
          for the Ads tab. No cookies, names or contact details are collected.
          {hasDomain ? "" : " Add the website address in Settings first: visits are only accepted from that address."}
        </p>
        <pre>{snippet}</pre>
        <p>
          If a page opens the booking calendar from code instead of a link, call{" "}
          <code>window.bbBookingAttempt()</code> when it opens.
        </p>
        <p>
          Meta ads count as ad visits only when the ad&apos;s URL parameters include{" "}
          <code>utm_source=meta&amp;utm_medium=paid</code>.
        </p>
      </div>
      <button type="button" onClick={() => onCopy(snippet, "visits")}>
        {copied === "visits" ? "Tag copied!" : "Copy visit counter tag"}
      </button>
    </div>
  );
}
