/* ============================================================
   SIMTEC — live.js
   Keeps every open screen honest.

   A page that includes this file just declares what to do when something
   it cares about changes:

       window.SIMTEC_RELOAD = function(reason){ load(); };

   and this module calls it whenever:
     * Postgres tells us a relevant row changed (Supabase Realtime),
     * the tab regains focus (someone switched back from another screen),
     * or 60 seconds pass while the tab is visible (belt and braces —
       realtime can drop a connection without saying so).

   Why all three: relying on a person to press refresh is how a cancelled
   customer stays sitting in the arrears list, and how somebody chases a
   debt that no longer exists.
   ============================================================ */
(function () {
  "use strict";

  /* 15 Dec 2026 — CONFIRM-ONLY PAGES. [stated] Nigel, about Cherelee on the
     Australian pages: "when the banners appear, Cherelee cant see her screen
     fully" — "probably the only ones she needs to see are confirmation call
     needed". A page that loads this file with data-strips="confirm" shows ONLY
     the confirmation-call banners (green new order, teal paper order, blue
     waiting for a call), each squeezed to ONE line, and never the amber
     sales-in-progress or purple call-back strips. Every other page is
     unchanged. */
  var ME_TAG = document.currentScript;
  var CONFIRM_ONLY = !!(ME_TAG && ME_TAG.getAttribute("data-strips") === "confirm");
  /* ⚠ DO NOT REMOVE — 16 Dec 2026. A page shown INSIDE another page (the home
     screen embeds daily-import.html) must not draw banners or chime: the outer
     page already does, so the home screen showed every banner twice and would
     chime twice. Inside a frame this file only keeps the page's own data fresh. */
  var IN_FRAME = (function () { try { return window.self !== window.top; } catch (e) { return true; } })();
  function oneLine(rows, nameOf) {
    var names = rows.slice(0, 2).map(function (o) { return "<b>" + esc(nameOf(o)) + "</b>"; }).join(", ");
    return names + (rows.length > 2 ? " and " + (rows.length - 2) + " more" : "");
  }

  // The tables whose changes affect what any screen displays.
  var TABLES = [
    "sim_orders",       // cancel, reinstate, schedule, contract value, delivery
    "sim_order_items",  // amendments, per-item delivery and cancellation
    "sim_payments",     // the daily import
    "sim_dishonours"
  ];

  var POLL_MS   = 60000;   // visible-tab safety net
  var DEBOUNCE  = 1200;    // a burst of row changes should cause ONE reload

  var timer = null;
  var lastRun = 0;
  var started = false;

  // Tell the office (client-errors.js) when this can. Pages without the helper
  // behave exactly as before — the console is all they get.
  function report(attempting, err) {
    try { if (typeof window.reportClientError === "function") window.reportClientError(attempting, err); }
    catch (e) {}
  }

  function reload(reason) {
    if (typeof window.SIMTEC_RELOAD !== "function") return;
    var now = Date.now();
    if (now - lastRun < DEBOUNCE) {           // coalesce bursts
      clearTimeout(timer);
      timer = setTimeout(function () { reload(reason); }, DEBOUNCE);
      return;
    }
    lastRun = now;
    try { window.SIMTEC_RELOAD(reason); }
    catch (e) { console.error("SIMTEC live reload failed:", e); report("redraw the screen after a change (" + reason + ")", e); }
  }

  // A quiet note, bottom-right, so the person knows the screen moved under them.
  function toast(msg) {
    var el = document.getElementById("simtecLiveToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "simtecLiveToast";
      el.style.cssText =
        "position:fixed;right:16px;bottom:16px;z-index:9999;background:#122347;color:#fff;" +
        "border:1px solid #c6a15b;border-radius:9px;padding:9px 14px;font-size:13px;" +
        "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;" +
        "box-shadow:0 6px 20px rgba(0,0,0,.25);opacity:0;transition:opacity .25s";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.style.opacity = "1";
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.style.opacity = "0"; }, 2600);
  }
  window.SIMTEC_TOAST = toast;

  // 15 Dec: the strips and banners are for the screen, never for a printout
  // (live.js now loads on pages that print — demands, tribunal forms, ID cards).
  try {
    var ps = document.createElement("style");
    ps.textContent = "@media print{#simtecStrips,#simtecNewOrder,#simtecLiveToast{display:none!important}html{padding-top:0!important}}";
    (document.head || document.documentElement).appendChild(ps);
  } catch (e) {}


  /* ---------------------------------------------------------------
     A new order is the one event the whole office wants to know about,
     wherever they happen to be looking. It lived on two pages; it belongs
     here, so every screen that loads live.js announces it the same way.

     Sound needs a click first (browser rule), so the switch stays on the
     home page and the preference is shared through localStorage.
     --------------------------------------------------------------- */
  var AC = null;
  function soundOn() { try { return localStorage.getItem("simtec_order_sound") === "on"; } catch (e) { return false; } }
  function wakeAudio() {
    if (!soundOn()) return false;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === "suspended") AC.resume();
      return AC.state === "running";
    } catch (e) { return false; }
  }
  function chime() {
    if (!wakeAudio()) return;
    [[880, 0], [1174.7, 0.16], [1567.9, 0.32]].forEach(function (n) {
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = "sine"; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, AC.currentTime + n[1]);
      g.gain.exponentialRampToValueAtTime(0.25, AC.currentTime + n[1] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + n[1] + 0.42);
      o.connect(g); g.connect(AC.destination);
      o.start(AC.currentTime + n[1]); o.stop(AC.currentTime + n[1] + 0.45);
    });
  }
  document.addEventListener("click", function () { wakeAudio(); }, { once: true });

  var TITLE_TIMER = null;
  function flashTitle(name, label) {
    var original = document.title, on = true;
    clearTimeout(TITLE_TIMER);
    TITLE_TIMER = setInterval(function () {
      document.title = on ? (label || "\uD83D\uDD14 NEW ORDER") + " \u2014 " + name : original;
      on = !on;
    }, 900);
    var stop = function () {
      clearInterval(TITLE_TIMER); document.title = original;
      window.removeEventListener("focus", stop); document.removeEventListener("click", stop);
    };
    window.addEventListener("focus", stop); document.addEventListener("click", stop);
  }

  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"]/g, function (m) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m];
    });
  }

  function newOrderBanner(o) {
    var c = (o && o.sim_customers) || {};
    var name = [c.first_name, c.last_name].filter(Boolean).join(" ") || "New customer";
    var b = document.getElementById("simtecNewOrder");
    if (!b) {
      b = document.createElement("div");
      b.id = "simtecNewOrder";
      b.style.cssText =
        "position:fixed;top:0;left:0;right:0;z-index:10000;background:#1c6b34;color:#fff;" +
        "padding:14px 18px;display:flex;align-items:center;gap:14px;" +
        "box-shadow:0 3px 14px rgba(0,0,0,.3);" +
        "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
      document.body.appendChild(b);
    }
    var here = /confirmation\.html/i.test(location.pathname);
    // Dismiss sits on the far LEFT, on its own, so it cannot be hit by someone
    // reaching for "Open confirmation calls" on the right.
    // ⚠ Every property that decides size and position is set INLINE. This
    //   banner is injected into 18 different pages, five of which carry a
    //   global button{} rule; one page's stylesheet must not reshape it.
    var ctl = 'font-family:inherit;font-size:14px;font-weight:600;line-height:1.2;margin:0;width:auto;' +
              'display:inline-block;box-sizing:border-box;flex:0 0 auto;white-space:nowrap;';
    b.innerHTML =
      '<button onclick="this.parentNode.remove()" style="' + ctl + 'background:transparent;border:1px solid #fff;color:#fff;' +
      'border-radius:8px;padding:9px 14px;cursor:pointer">Dismiss</button>' +
      '<div style="font-size:24px">\uD83D\uDECF\uFE0F</div>' +
      '<div style="flex:1"><div style="font-weight:800;font-size:16px">New order \u2014 ' + esc(name) + "</div>" +
      '<div style="font-size:13px;opacity:.9">' + esc(c.suburb || "") +
        (o && o.consultant_name ? " \u00B7 " + esc(o.consultant_name) : "") +
        " \u00B7 needs a confirmation call</div></div>" +
      (here ? "" :
        '<a href="confirmation.html" style="' + ctl + 'background:#fff;color:#1c6b34;border-radius:8px;padding:9px 16px;' +
        'font-weight:700;text-decoration:none">Open confirmation calls</a>');
    chime();
    flashTitle(name);
  }

  /* ---------------------------------------------------------------
     SALES IN PROGRESS — 9 Oct 2026. [stated] Nigel: "can we have it trigger
     earlier with a message like 'Confirmation call needed soon, waiting on ED'
     and then another saying call now when the rest of the application is done".

     ⚠ WHY THIS IS AMBER, SILENT AND SAYS "DON'T CALL YET". The green banner used
       to fire on INSERT and the office rang customers while the consultant was
       still sitting with them. So this strip never chimes, and it says plainly
       not to call. The green banner + chime (below) still mean "call now".
     ⚠ BUILT FROM THE DATABASE, NOT FROM EVENTS. Every sale still at 'draft' is
       listed, so a screen opened or refreshed mid-sale still shows it, and it
       goes the moment the sale is finished (pending) or cancelled.
     ⚠ RED AT 30 MINUTES — the same moment stuck_orders_to_alert() texts the
       office. Measured: finished sales go from saved to Done in under 7 minutes.
       Kiri Manga (PJ, 9 Oct) stalled at Ezidebit and nobody knew; two August
       sales had sat at draft for six weeks.
     --------------------------------------------------------------- */
  var STUCK_MIN = 30;
  var IP = { rows: [], dismissedKey: null, client: null, failed: false };

  function ipName(o) {
    var c = (o && o.sim_customers) || {};
    return [c.first_name, c.last_name].filter(Boolean).join(" ") || "New customer";
  }
  function ipMinutes(o) { return Math.max(0, Math.floor((Date.now() - new Date(o.created_at).getTime()) / 60000)); }
  function ipAge(m) {
    if (m < 60) return m + " min";
    if (m < 2880) return Math.floor(m / 60) + " hr";
    return Math.floor(m / 1440) + " days";
  }

  /* The amber "in progress" strip and the blue "waiting for a call" strip can
     both be up at once. They live in ONE fixed container, stacked, so neither
     ever sits on top of the other and hides it. (The green new-order banner
     stays separate and above both: it is the moment, these are the state.) */
  function stripStack() {
    var s = document.getElementById("simtecStrips");
    if (!s) {
      s = document.createElement("div");
      s.id = "simtecStrips";
      s.style.cssText = "position:fixed;top:0;left:0;right:0;z-index:9999;display:flex;flex-direction:column;margin:0;padding:0;";
      document.body.appendChild(s);
      // The strips used to sit OVER the top of the page and hide whatever was
      // there — the customer search box, the page header (12 Nov). Now the page
      // is pushed down by exactly the strips' height, kept in step as they grow,
      // shrink or go away, so nothing underneath is ever covered.
      if (window.ResizeObserver) new ResizeObserver(function () { reserveSpace(); }).observe(s);
    }
    reserveSpace();
    return s;
  }
  function tidyStack() {
    var s = document.getElementById("simtecStrips");
    if (s && !s.children.length) s.remove();
    reserveSpace();
  }
  // ⚠ Do not remove: reserveSpace keeps the strips from covering the page.
  var STICKY = null;   // page headers that stick to the top: they move down below the strips
  function reserveSpace() {
    var s = document.getElementById("simtecStrips");
    var h = s ? Math.ceil(s.getBoundingClientRect().height) : 0;
    var root = document.documentElement;
    root.style.paddingTop = h ? h + "px" : "";
    root.style.scrollPaddingTop = h ? h + "px" : "";
    if (STICKY === null) {
      if (!h) return;
      STICKY = [];
      var all = document.body.getElementsByTagName("*");
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el === s || (s && s.contains(el))) continue;
        var cs = getComputedStyle(el);
        if (cs.position === "sticky" && cs.top === "0px") {
          STICKY.push({ el: el, tall: el.getBoundingClientRect().height >= window.innerHeight - 2,
                        top: el.style.top, maxH: el.style.maxHeight });
        }
      }
    }
    STICKY.forEach(function (k) {
      k.el.style.top = h ? h + "px" : k.top;
      if (k.tall) k.el.style.maxHeight = h ? "calc(100vh - " + h + "px)" : k.maxH;
    });
  }

  function renderInProgress() {
    var el = document.getElementById("simtecInProgress");
    var rows = IP.rows || [];
    if (!rows.length) { if (el) el.remove(); tidyStack(); return; }
    var stuck = rows.filter(function (o) { return ipMinutes(o) >= STUCK_MIN; });
    var key = rows.map(function (o) { return o.id; }).sort().join(",") + "|" + stuck.length;
    if (IP.dismissedKey === key) { if (el) el.remove(); tidyStack(); return; }
    if (!el) {
      el = document.createElement("div");
      el.id = "simtecInProgress";
      stripStack().insertBefore(el, stripStack().firstChild);   // amber always on top of the stack
    }
    var red = stuck.length > 0;
    // ⚠ Every property that decides size and position is set INLINE, for the same
    //   reason as the green banner: this lands on 18 pages with different CSS.
    el.style.cssText =
      "position:relative;margin:0;box-sizing:border-box;width:100%;color:#fff;padding:9px 18px;" +
      "display:flex;align-items:center;gap:14px;box-shadow:0 3px 12px rgba(0,0,0,.25);" +
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;" +
      "background:" + (red ? "#b4342e" : "#a86a12");
    var ctl = 'font-family:inherit;font-size:13px;font-weight:600;line-height:1.2;margin:0;width:auto;' +
              'display:inline-block;box-sizing:border-box;flex:0 0 auto;white-space:nowrap;';
    var lines = rows.slice(0, 4).map(function (o) {
      var m = ipMinutes(o), who = esc(ipName(o)) + " (" + esc(o.consultant_name || "no consultant") + ")";
      if (m >= STUCK_MIN) return "<b>" + who + "</b> not finished after " + ipAge(m) + " — ring the consultant";
      var stage = (o.ezidebit_payer_ref || o.ezidebit_customer_id) ? "finishing the application" : "waiting on Ezidebit";
      return "<b>" + who + "</b> · " + stage + " · " + ipAge(m);
    });
    if (rows.length > 4) lines.push("and " + (rows.length - 4) + " more");
    var head = red
      ? (stuck.length === 1 ? "Sale not finished" : stuck.length + " sales not finished")
      : (rows.length === 1 ? "Sale in progress — confirmation call needed soon. Don’t call yet."
                           : rows.length + " sales in progress — confirmation calls needed soon. Don’t call yet.");
    el.innerHTML =
      '<button type="button" id="simtecInProgressX" style="' + ctl + 'background:transparent;border:1px solid #fff;color:#fff;' +
      'border-radius:8px;padding:6px 12px;cursor:pointer">Dismiss</button>' +
      '<div style="margin:0;flex:1;font-size:13px;line-height:1.35"><div style="margin:0;font-weight:800;font-size:14px">' + head + "</div>" +
      lines.join("<br>") + "</div>";
    document.getElementById("simtecInProgressX").onclick = function () { IP.dismissedKey = key; el.remove(); tidyStack(); };
  }

  /* ---------------------------------------------------------------
     WAITING FOR A CONFIRMATION CALL — 12 Oct 2026. [stated] Nigel, after
     Jong-Pung Tonganibeia's Saturday sale went uncalled: an order finished
     when nobody was in the office got no reminder later. The green banner
     fires once, at the moment of the sale, on whatever screens were open —
     on a weekend, none.
     ⚠ BUILT FROM THE DATABASE, NOT FROM EVENTS: every finished app order still
       'pending' is listed on every screen until its call is recorded, however
       long ago it came in and whoever was or wasn't watching.
     ⚠ Dismiss hides it until the list changes or the page is reloaded — it
       cannot hide a sale permanently, because nothing but the call should.
     --------------------------------------------------------------- */
  var AW = { rows: [], dismissedKey: null, failed: false };
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function awSince(o) {
    var t = new Date(o.confirmation_pending_at || o.created_at);
    var mins = Math.max(0, Math.floor((Date.now() - t.getTime()) / 60000));
    var hh = t.getHours(), mm = String(t.getMinutes()).padStart(2, "0");
    var clock = (hh % 12 || 12) + ":" + mm + (hh < 12 ? "am" : "pm");
    var sameDay = new Date().toDateString() === t.toDateString();
    return { mins: mins, label: (sameDay ? "today " : DAYS[t.getDay()] + " ") + clock };
  }

  function renderAwaiting() {
    var el = document.getElementById("simtecAwaiting");
    var rows = AW.rows || [];
    var key = rows.map(function (o) { return o.id; }).sort().join(",");
    if (!rows.length || AW.dismissedKey === key) { if (el) el.remove(); tidyStack(); return; }
    if (!el) {
      el = document.createElement("div");
      el.id = "simtecAwaiting";
      stripStack().appendChild(el);
    }
    var here = /confirmation\.html/i.test(location.pathname);
    el.style.cssText =
      "position:relative;margin:0;box-sizing:border-box;width:100%;color:#fff;padding:9px 18px;background:#1d4f91;" +
      "display:flex;align-items:center;gap:14px;box-shadow:0 3px 12px rgba(0,0,0,.25);" +
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    var ctl = 'font-family:inherit;font-size:13px;font-weight:600;line-height:1.2;margin:0;width:auto;' +
              'display:inline-block;box-sizing:border-box;flex:0 0 auto;white-space:nowrap;';
    var lines = rows.slice(0, 4).map(function (o) {
      var s = awSince(o);
      return "<b>" + esc(ipName(o)) + "</b> (" + esc(o.consultant_name || "no consultant") + ") · waiting since " +
             s.label + " · " + ipAge(s.mins);
    });
    if (rows.length > 4) lines.push("and " + (rows.length - 4) + " more");
    if (CONFIRM_ONLY) lines = [oneLine(rows, ipName)];
    var head = rows.length === 1 ? "Confirmation call needed" : rows.length + " confirmation calls needed";
    el.innerHTML =
      '<button type="button" id="simtecAwaitingX" style="' + ctl + 'background:transparent;border:1px solid #fff;color:#fff;' +
      'border-radius:8px;padding:6px 12px;cursor:pointer">Dismiss</button>' +
      '<div style="margin:0;flex:1;font-size:13px;line-height:1.35"><div style="margin:0;font-weight:800;font-size:14px">' + head + "</div>" +
      lines.join("<br>") + "</div>" +
      (here ? "" :
        '<a href="confirmation.html" style="' + ctl + 'background:#fff;color:#1d4f91;border-radius:8px;padding:7px 14px;' +
        'font-weight:700;text-decoration:none">Open confirmation calls</a>');
    document.getElementById("simtecAwaitingX").onclick = function () { AW.dismissedKey = key; el.remove(); tidyStack(); };
  }

  function refreshAwaiting() {
    var sb = IP.client;
    if (!sb || AW.failed) return;
    sb.from("sim_orders")
      .select("id, created_at, confirmation_pending_at, consultant_name, sim_customers(first_name,last_name)")
      .eq("confirmation_status", "pending")
      .is("cancelled_at", null)
      .order("created_at", { ascending: true })
      .then(function (r) {
        if (r && r.error) {
          AW.failed = true;
          report("read the orders waiting for a confirmation call", r.error);
          return;
        }
        AW.rows = (r && r.data) || [];
        renderAwaiting();
      })
      .catch(function (e) { report("read the orders waiting for a confirmation call", e); });
  }
  /* ---------------------------------------------------------------
     PAPER ORDER IN — CONFIRMATION CALL NEEDED. 15 Dec 2026. [stated] Nigel:
     "when a paper order comes in, the banner needs to show across all screens.
     It needs to alert the ladies that a confirmation call is required."
     A paper upload is not an order yet, so the blue strip (pending orders)
     could not see it until someone had typed it in. This lists every upload
     still to be entered — the SAME list as the Confirmation page and Home
     (v_paper_orders_to_enter) — on every office screen, until it is entered,
     linked to the order already typed in, or dismissed on the Confirmation page.
     ⚠ BUILT FROM THE DATABASE, NOT FROM EVENTS, like the blue strip.
     ⚠ Chimes ONCE PER UPLOAD PER COMPUTER (remembered across pages), so moving
       between screens does not ring again. Checked on hidden tabs too.
     ⚠ Office only: the table's row security returns nothing to anyone else,
       so the strip simply never appears for them. DO NOT REMOVE.
     --------------------------------------------------------------- */
  var PP = { rows: [], dismissedKey: null, failed: false };
  var PP_KEY = "simtec_paper_chimed";
  function ppChimed() { try { return JSON.parse(localStorage.getItem(PP_KEY) || "{}") || {}; } catch (e) { return {}; } }
  function ppRemember(ids) {
    try {
      var m = ppChimed(), now = Date.now();
      ids.forEach(function (id) { m[id] = now; });
      Object.keys(m).forEach(function (k) { if (now - m[k] > 30 * 86400000) delete m[k]; });
      localStorage.setItem(PP_KEY, JSON.stringify(m));
    } catch (e) {}
  }
  function ppName(u) {
    return [u.first_name, u.last_name].filter(Boolean).join(" ") || u.name || "Name not read yet";
  }
  function renderPaper() {
    var el = document.getElementById("simtecPaper");
    var rows = PP.rows || [];
    var key = rows.map(function (u) { return u.submission_id; }).sort().join(",");
    if (!rows.length || PP.dismissedKey === key) { if (el) el.remove(); tidyStack(); return; }
    if (!el) { el = document.createElement("div"); el.id = "simtecPaper"; stripStack().insertBefore(el, stripStack().firstChild); }
    var here = /confirmation\.html/i.test(location.pathname);
    el.style.cssText =
      "position:relative;margin:0;box-sizing:border-box;width:100%;color:#fff;padding:9px 18px;background:#0f6b63;" +
      "display:flex;align-items:center;gap:14px;box-shadow:0 3px 12px rgba(0,0,0,.25);" +
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    var ctl = 'font-family:inherit;font-size:13px;font-weight:600;line-height:1.2;margin:0;width:auto;' +
              'display:inline-block;box-sizing:border-box;flex:0 0 auto;white-space:nowrap;';
    var lines = rows.slice(0, 4).map(function (u) {
      var s = awSince({ created_at: u.submitted_at });
      return "<b>" + esc(ppName(u)) + "</b> (" + esc(u.consultant_name || "no consultant") + ") · uploaded " +
             s.label + " · " + ipAge(s.mins) +
             (u.call_status === "accepted" ? " · <i>call done and accepted — enter the order</i>"
              : u.call_status === "review" ? " · <i>sent to management review</i>"
              : u.existing_order_id ? " · <i>looks already entered — link it on the Confirmation page</i>" : "");
    });
    if (rows.length > 4) lines.push("and " + (rows.length - 4) + " more");
    if (CONFIRM_ONLY) lines = [oneLine(rows, ppName)];
    /* 16 Dec: the call comes FIRST on a paper sale, then the order is entered — the banner says which
       step is next. Still to call → "confirmation call needed"; all called and accepted → "enter it". */
    var toCall = rows.filter(function (u) { return u.call_status !== "accepted"; }).length;
    var head = toCall
      ? (toCall === 1 ? "\uD83D\uDCC4 Paper order in — confirmation call needed"
                      : "\uD83D\uDCC4 " + toCall + " paper orders in — confirmation calls needed")
      : (rows.length === 1 ? "\uD83D\uDCC4 Paper order called and accepted — enter the order"
                           : "\uD83D\uDCC4 " + rows.length + " paper orders called and accepted — enter them");
    var onlyOne = (!toCall && rows.length === 1 && !rows[0].existing_order_id);
    el.innerHTML =
      '<button type="button" id="simtecPaperX" style="' + ctl + 'background:transparent;border:1px solid #fff;color:#fff;' +
      'border-radius:8px;padding:6px 12px;cursor:pointer">Dismiss</button>' +
      '<div style="margin:0;flex:1;font-size:13px;line-height:1.35"><div style="margin:0;font-weight:800;font-size:14px">' + head + "</div>" +
      lines.join("<br>") + "</div>" +
      (onlyOne
        ? '<a href="add-customer.html?paper=' + encodeURIComponent(rows[0].submission_id) + '" style="' + ctl + 'background:#fff;color:#0f6b63;border-radius:8px;padding:7px 14px;' +
          'font-weight:700;text-decoration:none">Enter the order \u2192</a>'
        : here ? "" :
        '<a href="confirmation.html" style="' + ctl + 'background:#fff;color:#0f6b63;border-radius:8px;padding:7px 14px;' +
        'font-weight:700;text-decoration:none">Open confirmation calls</a>');
    document.getElementById("simtecPaperX").onclick = function () { PP.dismissedKey = key; el.remove(); tidyStack(); };
  }
  function refreshPaper() {
    var sb = IP.client;
    if (!sb || PP.failed) return;
    sb.from("v_paper_orders_to_enter")
      .select("submission_id, submitted_at, consultant_name, first_name, last_name, name, existing_order_id, call_status")
      .order("submitted_at", { ascending: true }).limit(50)
      .then(function (r) {
        if (r && r.error) {
          // Pages used by people who are not office staff simply never show it.
          if (!/permission|does not exist|schema cache/i.test(r.error.message || "")) report("read the paper orders waiting for a call", r.error);
          PP.failed = true; return;
        }
        PP.rows = (r && r.data) || [];
        var done = ppChimed();
        var fresh = PP.rows.filter(function (u) { return !done[u.submission_id]; });
        renderPaper();
        if (fresh.length) {
          ppRemember(fresh.map(function (u) { return u.submission_id; }));
          chime(); flashTitle(ppName(fresh[0]), "\uD83D\uDCC4 PAPER ORDER — CALL NEEDED");
        }
      })
      .catch(function (e) { report("read the paper orders waiting for a call", e); });
  }

  function refreshStrips() { if (IN_FRAME) return; refreshInProgress(); refreshAwaiting(); refreshCallbacks(); refreshPaper(); }

  /* ---------------------------------------------------------------
     CALL-BACKS AT A SET TIME — 26 Oct 2026. [stated] Nigel: "we also
     occasionaly get requests to call customers at a specific time. We need a
     way to enter this in and then to remind the girls that a call is required
     at that time." A reminder with a time (added on the customer page or the
     confirmation card) pops up here, on every office screen, from 2 minutes
     before its time until someone ticks Done or moves it. Chimes once per
     call per screen; the strip itself stays until it is dealt with.
     --------------------------------------------------------------- */
  var CB = { rows: [], failed: false, chimed: {} };
  function cbTime(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || "")); if (!m) return "";
    var h = +m[1], ap = h >= 12 ? "pm" : "am"; h = h % 12 || 12;
    return h + ":" + m[2] + ap;
  }
  function renderCallbacks() {
    var el = document.getElementById("simtecCallbacks");
    var rows = CB.rows || [];
    if (!rows.length) { if (el) el.remove(); tidyStack(); return; }
    if (!el) { el = document.createElement("div"); el.id = "simtecCallbacks"; stripStack().insertBefore(el, stripStack().firstChild); }
    el.style.cssText =
      "position:relative;margin:0;box-sizing:border-box;width:100%;color:#fff;padding:9px 18px;background:#5b2a86;" +
      "display:flex;flex-direction:column;gap:6px;box-shadow:0 3px 12px rgba(0,0,0,.25);" +
      "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.35";
    var btn = "font-family:inherit;font-size:12.5px;font-weight:700;line-height:1.2;margin:0 0 0 6px;width:auto;display:inline-block;" +
              "box-sizing:border-box;white-space:nowrap;border-radius:7px;padding:5px 11px;cursor:pointer;text-decoration:none;";
    el.innerHTML = '<div style="margin:0;font-weight:800;font-size:14px">\uD83D\uDCDE ' +
      (rows.length === 1 ? "Call-back due now" : rows.length + " call-backs due now") + "</div>" +
      rows.slice(0, 5).map(function (r) {
        return '<div style="margin:0;display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
          "<span style=\"flex:1;min-width:220px\"><b>" + esc(cbTime(r.due_time)) + (r.status === "overdue" ? " (" + esc(r.due_date) + ")" : "") +
          " — " + esc(r.customer_name) + "</b>" + (r.mobile ? " · " + esc(r.mobile) : "") + " · " + esc(r.title) +
          (r.detail ? ' <span style="opacity:.85">— ' + esc(r.detail) + "</span>" : "") + "</span>" +
          '<a href="customer-detail.html?cust=' + encodeURIComponent(r.customer_id) + '" style="' + btn + 'background:#fff;color:#5b2a86;border:0">Open</a>' +
          '<button type="button" data-cb-done="' + esc(r.id) + '" style="' + btn + 'background:#1c6b34;color:#fff;border:0">Done</button>' +
          '<button type="button" data-cb-later="' + esc(r.id) + '" style="' + btn + 'background:transparent;color:#fff;border:1px solid #fff">In 15 min</button></div>';
      }).join("") + (rows.length > 5 ? '<div style="margin:0">and ' + (rows.length - 5) + " more</div>" : "");
    el.querySelectorAll("[data-cb-done]").forEach(function (b) { b.onclick = function () { cbDone(b.getAttribute("data-cb-done")); }; });
    el.querySelectorAll("[data-cb-later]").forEach(function (b) { b.onclick = function () { cbLater(b.getAttribute("data-cb-later")); }; });
  }
  function cbDone(id) {
    var sb = IP.client; if (!sb) return;
    var note = prompt("Mark this call-back done.\n\nAnything to note? (optional)");
    if (note === null) return;
    sb.rpc("complete_reminder", { p_id: id, p_note: note.trim() || null }).then(function (r) {
      if (r && r.error) { report("mark a call-back done", r.error); alert("Couldn't save: " + (r.error.message || r.error)); return; }
      refreshCallbacks(); reload("callback done");
    });
  }
  function cbLater(id) {
    var sb = IP.client; if (!sb) return;
    // 15 minutes from NOW, in New Zealand time — never the browser's own zone
    var t = new Date(Date.now() + 15 * 60000);
    var day = t.toLocaleDateString("en-CA", { timeZone: "Pacific/Auckland" });
    var hm = t.toLocaleTimeString("en-GB", { timeZone: "Pacific/Auckland", hour: "2-digit", minute: "2-digit", hour12: false });
    sb.rpc("snooze_reminder_at", { p_id: id, p_due: day, p_time: hm }).then(function (r) {
      if (r && r.error) { report("move a call-back 15 minutes", r.error); alert("Couldn't save: " + (r.error.message || r.error)); return; }
      delete CB.chimed[id]; refreshCallbacks();
    });
  }
  function refreshCallbacks() {
    if (CONFIRM_ONLY) return;   // 15 Dec: not on confirm-only pages
    var sb = IP.client;
    if (!sb || CB.failed) return;
    sb.from("v_reminders_due").select("id, customer_id, customer_name, mobile, title, detail, due_date, due_time, status")
      .eq("call_due", true).order("due_date").order("due_time")
      .then(function (r) {
        if (r && r.error) {
          // Pages used by people who are not office staff simply never show it.
          if (!/permission|does not exist|schema cache|call_due/i.test(r.error.message || "")) report("read the call-backs due", r.error);
          CB.failed = true; return;
        }
        CB.rows = (r && r.data) || [];
        var fresh = CB.rows.filter(function (x) { return !CB.chimed[x.id]; });
        fresh.forEach(function (x) { CB.chimed[x.id] = true; });
        renderCallbacks();
        if (fresh.length) { chime(); flashTitle(fresh[0].customer_name || "", "\uD83D\uDCDE CALL-BACK DUE"); }
      })
      .catch(function (e) { report("read the call-backs due", e); });
  }

  function refreshInProgress() {
    if (CONFIRM_ONLY) return;   // 15 Dec: not on confirm-only pages
    var sb = IP.client;
    if (!sb || IP.failed) return;
    sb.from("sim_orders")
      .select("id, created_at, consultant_name, ezidebit_payer_ref, ezidebit_customer_id, sim_customers(first_name,last_name)")
      .eq("confirmation_status", "draft")
      .is("cancelled_at", null)
      .order("created_at", { ascending: true })
      .then(function (r) {
        if (r && r.error) {
          // A page whose user cannot read orders simply shows nothing — report once.
          IP.failed = true;
          report("read the sales in progress for the amber banner", r.error);
          return;
        }
        IP.rows = (r && r.data) || [];
        renderInProgress();
      })
      .catch(function (e) { report("read the sales in progress for the amber banner", e); });
  }

  function subscribe(sb) {
    if (started) return;
    started = true;
    IP.client = sb;
    refreshStrips();
    setInterval(function () { if (!document.hidden) { refreshStrips(); pollAnnounce(); } }, 30000);   // minutes tick, and the poll safety net
    setInterval(function () { if (document.hidden && !IN_FRAME) { refreshCallbacks(); refreshPaper(); } }, 30000);   // 26 Oct: a call-back is due even on a hidden tab; 15 Dec: so is a paper order

    /* 15 Oct: THE CHIME MUST NOT DEPEND ON THE LIVE CONNECTION.
       The office screen's live link dropped ~15 times on 15 Oct. The list still
       caught up via the 60-second poll, but the new-order banner and chime only
       ever came from the live link, so a sale finishing during a drop arrived
       silently. This asks every 30 seconds for orders that have just become
       'pending' and hands them to the SAME maybeAnnounce() the live link uses,
       so an order is still announced exactly once per screen (announced{}).
       Only orders that went pending after this page opened, and within the last
       15 minutes, so opening the page or returning to a hidden tab never
       replays old sales. */
    var annSince = Date.now();
    function pollAnnounce() {
      var since = new Date(Math.max(annSince, Date.now() - 15 * 60000)).toISOString();
      sb.from("sim_orders").select("id, confirmation_status")
        .eq("confirmation_status", "pending")
        .or("confirmation_pending_at.gt." + since + ",and(confirmation_pending_at.is.null,created_at.gt." + since + ")")
        .limit(10)
        .then(function (r) {
          if (r && r.error) { report("check for newly finished orders (banner may not appear)", r.error); return; }
          ((r && r.data) || []).forEach(maybeAnnounce);
        })
        .catch(function (e) { report("check for newly finished orders (banner may not appear)", e); });
    }

    var ch = sb.channel("simtec-live-" + Math.random().toString(36).slice(2, 8));

    /* A FINISHED order: announce it, don't just quietly refresh.
       This used to fire on INSERT — but the Sales App has to save the order
       row before the Ezidebit step, so the office was being told about a sale
       the consultant was still in the middle of, and the confirmation call was
       going out while they were sitting with the customer. The Sales App now
       saves as 'draft' and promotes to 'pending' at the Done step, so THAT is
       what we listen for. Office-keyed orders carry no confirmation status and
       are deliberately not announced, exactly as before. */
    var announced = {};
    function maybeAnnounce(row) {
      if (!row || !row.id || IN_FRAME) return;
      if (row.confirmation_status !== "pending") return;
      if (announced[row.id]) return;          // one announcement per order, per screen
      announced[row.id] = true;
      sb.from("sim_orders").select("*, sim_customers(*)").eq("id", row.id).maybeSingle()
        .then(function (r) {
          if (r && r.error) report("read the new order for the banner (shown without a name)", r.error);
          newOrderBanner((r && r.data) || { sim_customers: {} });
        })
        .catch(function (e) { report("read the new order for the banner (shown without a name)", e); newOrderBanner({ sim_customers: {} }); });
    }
    /* ⚠ Do not remove — 16 Nov 2026. Every changed order used to re-read all
       three strips straight away, on every open screen. The 9am Ezidebit
       reconcile updates hundreds of orders at once, so each screen fired three
       queries per order: 683 a minute at 9:00 on 16 Nov, and the whole system
       slowed for everyone. Now a burst of changes causes at most one re-read
       every 2 seconds per screen. The new-order banner is NOT delayed:
       maybeAnnounce still runs on every event. */
    var stripsDue = false, stripsLast = 0;
    function refreshStripsSoon() {
      if (stripsDue) return;
      stripsDue = true;
      setTimeout(function () {
        stripsDue = false; stripsLast = Date.now(); refreshStrips();
      }, Math.max(0, 2000 - (Date.now() - stripsLast)));
    }
    ch.on("postgres_changes", { event: "INSERT", schema: "public", table: "sim_orders" }, function (p) {
      maybeAnnounce(p && p.new);
      refreshStripsSoon();
    });
    ch.on("postgres_changes", { event: "UPDATE", schema: "public", table: "sim_orders" }, function (p) {
      maybeAnnounce(p && p.new);
      refreshStripsSoon();
    });

    TABLES.forEach(function (t) {
      ch.on("postgres_changes", { event: "*", schema: "public", table: t }, function () {
        reload("realtime:" + t);
        // 15 Dec: only say "updated" on a page that actually redraws itself
        if (typeof window.SIMTEC_RELOAD === "function") toast("Updated — data changed elsewhere");
      });
    });
    ch.subscribe(function (status, err) {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        // Don't pretend it's fine. The poll below still covers us — but the
        // new-order banner does NOT come from the poll, so the office must
        // hear that it is not going to appear.
        console.warn("SIMTEC live: realtime unavailable (" + status + "). Falling back to polling.");
        report("keep the live connection open (new-order banner will not appear): " + status, err || status);
      }
    });
  }

  // auth.js sets window.SIMTEC_SB asynchronously; wait for it rather than racing.
  function waitForClient(tries) {
    if (window.SIMTEC_SB) { subscribe(window.SIMTEC_SB); return; }
    if (typeof sb !== "undefined" && sb && sb.channel) { subscribe(sb); return; }
    if (tries <= 0) {
      console.warn("SIMTEC live: no Supabase client found. Focus and poll refresh still active.");
      report("find a Supabase client for live updates (no realtime, no new-order banner)",
             "neither SIMTEC_SB nor sb existed after 9 seconds");
      return;
    }
    setTimeout(function () { waitForClient(tries - 1); }, 150);
  }

  // Someone cancelled a customer in another tab, then switched back to this one.
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { reload("visible"); refreshStrips(); }
  });
  window.addEventListener("focus", function () { reload("focus"); });

  // Safety net: a dropped websocket must not leave a screen frozen and wrong.
  setInterval(function () {
    if (!document.hidden) reload("poll");
  }, POLL_MS);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { waitForClient(60); });
  } else {
    waitForClient(60);
  }
})();
