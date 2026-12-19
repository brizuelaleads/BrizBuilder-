// Copyable first-party integration. Install on landing pages only after consent.
// This is separate from the anonymous page counter and the Meta event pipeline.
export function bookingTracker(site: string) {
  return `(function () {
  const key = "bb-booking:" + ${JSON.stringify(site)};
  const now = Date.now();
  const params = new URLSearchParams(location.search);
  const source = (params.get("utm_source") || "").toLowerCase();
  const medium = (params.get("utm_medium") || "").toLowerCase();
  const id = params.get("fbclid");
  const campaign = params.get("utm_campaign");
  const ad = params.get("utm_content");
  let history = {};
  try { history = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch {}
  function prune() {
    for (const field of ["click", "google"]) {
      const age = Date.now() - history[field]?.at;
      if (!(age >= 0 && age <= 30 * 86400000)) delete history[field];
    }
    try {
      if (history.click || history.google) localStorage.setItem(key, JSON.stringify(history));
      else localStorage.removeItem(key);
    } catch {}
  }
  prune();
  if (/^(meta|facebook|instagram|fb|ig)$/.test(source) &&
      /^(paid|cpc|ppc|paid_social|paidsocial|ads?|display|cpm)$/.test(medium) &&
      /^[A-Za-z0-9_-]{16,512}$/.test(id || "") && /^[0-9]{5,32}$/.test(campaign || "") &&
      /^[0-9]{5,32}$/.test(ad || "") && history.click?.fbclid !== id) {
    history.click = { at: now, campaign, ad, fbclid: id };
  }
  let google = false;
  try { google = /^(www[.])?google[.](com|[a-z]{2}|co[.][a-z]{2}|com[.][a-z]{2})$/.test(new URL(document.referrer).hostname); } catch {}
  const paidGoogle = ["gclid", "gbraid", "wbraid"].some(name => params.has(name));
  if (source === "google" || paidGoogle || (!source && google && !id)) {
    history.google = { at: now, organic: source === "google" && medium === "organic" && !paidGoogle && !id };
  }
  prune();
  window.bbBookingTouch = () => { prune(); return history; };
  window.bbClearBookingTouch = () => { history = {}; prune(); };
})();`;
}
