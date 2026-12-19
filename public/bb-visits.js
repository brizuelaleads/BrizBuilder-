/*
 * BrizBuilder visit counter.
 *
 * Counts one visit per page load and one booking attempt per click on a
 * booking link (Square, Calendly, Acuity, Vagaro, GlossGenius, Booksy, Fresha,
 * Setmore, or anything marked data-bb-booking). Sends a random visitor id and,
 * for 30 days after an ad click, which ad platform the visitor came from.
 * No cookies, names, emails, page content or IP addresses are collected.
 */
(function () {
  "use strict";
  var script = document.currentScript;
  var endpoint = script && script.getAttribute("data-endpoint");
  if (!endpoint || !window.JSON) return;

  var KEY = "bb_vid";
  var AD_KEY = "bb_ad";
  var DAY = 86400000;

  function store() {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    var hex = Array.prototype.map.call(bytes, function (b) {
      return (b + 256).toString(16).slice(1);
    }).join("");
    return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
  }

  var storage = store();
  var visitor = storage && storage.getItem(KEY);
  if (!visitor || !/^[0-9a-f-]{36}$/i.test(visitor)) {
    visitor = uuid();
    if (storage) storage.setItem(KEY, visitor);
  }

  // Which paid platform sent this visit. Google, TikTok and Microsoft add
  // their click ids to ads only. Facebook and Instagram add fbclid to every
  // link, posts and bios included, so it is not proof of an ad: a Meta ad is
  // recognised by the paid utm_medium in its URL parameters.
  function platformFromUrl() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("gclid") || params.get("gbraid") || params.get("wbraid")) return "google";
    if (params.get("ttclid")) return "tiktok";
    if (params.get("msclkid")) return "microsoft";
    var medium = (params.get("utm_medium") || "").toLowerCase();
    if (!/^(paid|cpc|ppc|paid_social|paidsocial|ads?|display|cpm)$/.test(medium)) return null;
    var source = (params.get("utm_source") || "").toLowerCase();
    if (/^(meta|facebook|fb|instagram|ig)$/.test(source)) return "meta";
    if (/^(google|adwords|youtube)$/.test(source)) return "google";
    if (/^tiktok$/.test(source)) return "tiktok";
    if (/^(bing|microsoft)$/.test(source)) return "microsoft";
    return "other";
  }

  var platform = platformFromUrl();
  if (platform && storage) {
    storage.setItem(AD_KEY, JSON.stringify({ p: platform, at: Date.now() }));
  } else if (storage) {
    try {
      var saved = JSON.parse(storage.getItem(AD_KEY) || "null");
      if (saved && saved.p && Date.now() - saved.at < 30 * DAY) platform = saved.p;
      else storage.removeItem(AD_KEY);
    } catch {
      storage.removeItem(AD_KEY);
    }
  }

  function send(type) {
    var body = JSON.stringify({ t: type, v: visitor, p: platform || null });
    if (navigator.sendBeacon && navigator.sendBeacon(endpoint, body)) return;
    try {
      fetch(endpoint, { method: "POST", body: body, keepalive: true, mode: "cors", credentials: "omit" });
    } catch {
      /* Counting is never allowed to break the page. */
    }
  }

  var BOOKING = /(squareup\.com\/appointments|square\.site\/book|calendly\.com|acuityscheduling\.com|as\.me\/|vagaro\.com|glossgenius\.com|booksy\.com|fresha\.com|setmore\.com|schedulicity\.com|mindbodyonline\.com)/i;
  var lastClick = 0;

  document.addEventListener("click", function (event) {
    var node = event.target;
    while (node && node !== document) {
      if (node.nodeType === 1) {
        var marked = node.hasAttribute && node.hasAttribute("data-bb-booking");
        var href = node.tagName === "A" ? node.getAttribute("href") || "" : "";
        if (marked || BOOKING.test(href)) {
          // A double click is one attempt.
          if (Date.now() - lastClick > 2000) send("booking_click");
          lastClick = Date.now();
          return;
        }
      }
      node = node.parentNode;
    }
  }, true);

  // Pages that open a booking calendar from code can report the attempt too.
  window.bbBookingAttempt = function () {
    if (Date.now() - lastClick > 2000) send("booking_click");
    lastClick = Date.now();
  };

  send("page_view");
})();
