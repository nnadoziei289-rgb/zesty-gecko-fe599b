(function(){
"use strict";
var CFG = window.KA_CONFIG || {}, SUN = CFG.sunday || {}, WK = CFG.weekday || {};
var H = 3600000, OFFSET = H; /* Lagos is UTC+1, no daylight saving */
var preview = !CFG.api || /^(file|about|blob|data):/.test(location.protocol);   /* opened from a file = preview */

function pad(n){ return n < 10 ? "0" + n : "" + n; }
function naira(n){ return "\u20A6" + Number(n).toLocaleString("en-NG"); }

/* ---------- fill config values into the page ---------- */
var fills = {
  name: CFG.name, faculty: CFG.faculty, weekdayPrice: naira(WK.price), sundayPrice: naira(SUN.price),
  weekdayTime: WK.time, sundayTime: SUN.time, cap: SUN.cap, holdMinutes: SUN.holdMinutes
};
Array.prototype.forEach.call(document.querySelectorAll("[data-fill]"), function(el){
  var v = fills[el.getAttribute("data-fill")];
  if(v != null) el.textContent = v;
});
if(CFG.contactEmail){
  Array.prototype.forEach.call(document.querySelectorAll("[data-contact]"), function(el){
    el.href = "mailto:" + CFG.contactEmail; el.textContent = CFG.contactEmail; el.hidden = false;
  });
}
if(CFG.whatsappGroup){
  Array.prototype.forEach.call(document.querySelectorAll("[data-wagroup]"), function(el){
    el.href = CFG.whatsappGroup; el.hidden = false;
  });
}
if(preview){
  var bar = document.createElement("div");
  bar.className = "preview-bar";
  bar.textContent = "Preview mode: bookings and payments are simulated. Deploy to Netlify and set it up (see SETUP.md) to take real bookings.";
  document.body.insertBefore(bar, document.body.firstChild);
}

/* ---------- Lagos time helpers ---------- */
function lagosNow(){ return new Date(Date.now() + OFFSET); }
function nextSunday(){
  var n = lagosNow(), d = n.getUTCDay(), add = d === 0 ? 7 : 7 - d;
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + add));
}
function sundayKey(){ return nextSunday().toISOString().slice(0,10); }
function monthKey(){ return lagosNow().toISOString().slice(0,7); }
function longDate(d){ return d.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}); }
function shortDate(d){ return d.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"}); }
function opensAt(sun){ return sun.getTime() - (24 - SUN.opensHour) * H - OFFSET; }
function closesAt(sun){ return sun.getTime() - OFFSET; }
function openLabel(){ var h = SUN.opensHour; return (h % 12 || 12) + ":00 " + (h < 12 ? "AM" : "PM"); }
function dur(ms){
  var t = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(t / 86400), h = Math.floor(t % 86400 / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  if(d) return d + "d " + h + "h " + m + "m";
  if(h) return h + "h " + pad(m) + "m";
  return pad(m) + ":" + pad(s);
}

/* ---------- backend calls (or preview simulation) ---------- */
var pv = { taken: (CFG.preview && CFG.preview.sundayTaken) || 0 };
function call(p){
  if(preview){
    return new Promise(function(res){
      setTimeout(function(){
        if(p.action === "status") res({ok:true, taken:pv.taken, held:0});
        else if(p.action === "hold") res({ok:true, secondsLeft:(SUN.holdMinutes || 10) * 60});
        else if(p.action === "claim"){
          var id = String(p.txn || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
          if(id.length < 6) res({ok:false, reason:"invalid"});
          else if(/^DUP/.test(id)) res({ok:false, reason:"duplicate"});
          else if(/^LOW/.test(id)) res({ok:false, reason:"underpaid", found:1000, price:(p.klass === "sunday" ? SUN.price : WK.price)});
          else if(/^(NF|NOTFOUND)/.test(id)) res({ok:false, reason:"not_found"});
          else {
            if(p.klass === "sunday") pv.taken++;
            res({ok:true, ref:"TRF-" + id, emailed:true, formUrl:CFG.formUrl || "#preview-form", whatsappUrl:"#preview-group", jitsiUrl:"#preview-class"});
          }
        } else res({ok:true});
      }, 350);
    });
  }
  return fetch(CFG.api + "?" + new URLSearchParams(p).toString(), {cache:"no-store"}).then(function(r){ return r.json(); });
}

/* ---------- one view (a page, or a section in the single-file build) ---------- */
function start(root, page){
var token = Math.random().toString(36).slice(2) + Date.now().toString(36);
function $(id){ return root.querySelector("#" + id); }

/* ---------- live status ---------- */
var S = {taken:0, held:0}, loaded = false, stage = "details";
function slotsLeft(){ return Math.max(0, SUN.cap - S.taken - S.held); }
function refreshStatus(){
  return call({action:"status", date:sundayKey()}).then(function(r){
    if(r && r.ok){ S = r; loaded = true; render(); }
  }).catch(function(){});
}

var seatNodes = [];
function buildSeats(){
  var box = $("seats"); if(!box) return;
  box.style.gridTemplateColumns = "repeat(" + Math.min(SUN.cap, 10) + ",1fr)";
  for(var i = 0; i < SUN.cap; i++){ var s = document.createElement("span"); s.className = "seat"; box.appendChild(s); seatNodes.push(s); }
}

function render(){
  var l = slotsLeft();
  if($("homeSlots")) $("homeSlots").textContent = loaded ? l + " of " + SUN.cap + " slots left" : "Checking slots";
  if($("featSlots")) $("featSlots").textContent = loaded ? l + (l === 1 ? " slot left" : " slots left") : "Limited slots";
  if($("slotNum")){
    $("slotNum").textContent = loaded ? l : "-";
    $("slotLabel").textContent = l === 1 ? "slot left" : "slots left";
    seatNodes.forEach(function(s, i){
      s.className = "seat" + (i < S.taken ? " paid" : (i < S.taken + S.held ? " held" : ""));
    });
    $("seatsLabel").textContent = S.taken + " paid, " + S.held + " being held";
  }
  tick();
}

/* ---------- Sunday booking window + hold timer ---------- */
var deadline = 0, holdTotal = 0, buyer = null;
function windowState(){
  var sun = nextSunday(), now = Date.now();
  if(S.taken >= SUN.cap) return "full";
  if(now < opensAt(sun)) return "soon";
  if(slotsLeft() < 1 && stage === "details") return "held";
  return "open";
}
function renderWindow(){
  if(!$("windowMsg")) return;
  var sun = nextSunday(), now = Date.now(), st = loaded ? windowState() : "soon", sat = new Date(sun.getTime() - 24 * H);
  $("classDate").textContent = longDate(sun);
  var msg = "";
  if(!loaded) msg = "Checking availability.";
  else if(st === "soon") msg = "Booking opens " + shortDate(sat) + " at " + openLabel() + ", in " + dur(opensAt(sun) - now) + ".";
  else if(st === "full") msg = "This class is full. Next booking opens " + shortDate(new Date(sat.getTime() + 7 * 24 * H)) + " at " + openLabel() + ".";
  else if(st === "held") msg = "Every open slot is being held by a student who is paying. Check back in a few minutes.";
  else msg = "Booking is open. It closes at midnight, in " + dur(closesAt(sun) - now) + ", or when the class is full.";
  $("windowMsg").textContent = msg;
  if(stage === "details"){
    var open = loaded && st === "open";
    $("stageDetails").hidden = !open;
    $("closedMsg").hidden = open;
    $("closedMsg").textContent = loaded ? "Booking is not open right now." : "Checking availability.";
  }
}
function renderHold(){
  var ms = deadline - Date.now();
  if(ms <= 0){ expire(); return; }
  $("clock").textContent = dur(ms);
  $("barFill").style.width = Math.max(0, ms / (holdTotal * 1000) * 100) + "%";
  $("holdBox").classList.toggle("urgent", ms < 60000);
}
function expire(){
  call({action:"release", token:token}).catch(function(){});
  stage = "expired"; showStage("stageExpired");
  refreshStatus();
}
function tick(){
  if(page === "sunday") renderWindow();
  if(page === "sunday" && stage === "pay" && deadline) renderHold();
}
setInterval(tick, 1000);

/* ---------- stages ---------- */
var stageIds = ["stageDetails","stagePay","stageDone","stageExpired"];
function showStage(id){
  stageIds.forEach(function(s){ var e = $(s); if(e) e.hidden = s !== id; });
  if($("closedMsg")) $("closedMsg").hidden = id !== "stageDetails";
}

/* ---------- buyer form ---------- */
function readBuyer(){
  var v = {name:$("fName").value.trim(), email:$("fEmail").value.trim(), phone:$("fPhone").value.trim()}, bad = null;
  function err(eid, fid, msg){
    $(eid).textContent = msg || "";
    if(msg){ $(fid).setAttribute("aria-invalid","true"); if(!bad) bad = fid; } else $(fid).removeAttribute("aria-invalid");
  }
  err("eName","fName", v.name.length < 3 ? "Enter your full name." : "");
  err("eEmail","fEmail", /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email) ? "" : "Enter a valid email. Your payment receipt is sent here.");
  err("ePhone","fPhone", v.phone.replace(/\D/g,"").length >= 10 ? "" : "Enter a phone number with at least 10 digits.");
  if(bad){ $(bad).focus(); return null; }
  return v;
}

function setLink(id, url){
  var e = $(id); if(!e) return;
  e.hidden = !url;
  if(url) e.href = url;
}
var redirectTimer = null;
function stopRedirect(){
  clearInterval(redirectTimer); redirectTimer = null;
  if($("redirectBox")) $("redirectBox").hidden = true;
}
function goWhatsApp(url){
  if(!/^https?:/.test(url)){
    toast("Preview only. On the live site the student is sent to your WhatsApp group right now.");
    return;
  }
  try { window.location.href = url; } catch(e) {}
}
function startRedirect(url){
  var box = $("redirectBox"); if(!box || !url) return;
  var left = CFG.redirectSeconds || 5;
  box.hidden = false; $("redirectSecs").textContent = left;
  clearInterval(redirectTimer);
  redirectTimer = setInterval(function(){
    left--; $("redirectSecs").textContent = Math.max(left, 0);
    if(left <= 0){ stopRedirect(); goWhatsApp(url); }
  }, 1000);
}

function showDone(ok, title, text, ref, links){
  links = links || {};
  stage = "done"; showStage("stageDone");
  $("doneTitle").textContent = title;
  $("doneText").textContent = text;
  $("refText").textContent = ref;
  $("doneOk").className = ok ? "okbox" : "note";
  var good = !!(ok && links.verified);          /* nothing is revealed until the server has verified the payment */
  var formUrl = links.formUrl || CFG.formUrl || "";
  var en = $("emailNote");
  if(en){
    en.textContent = good && buyer ? (links.emailed ? "We have emailed your receipt and class links to " + buyer.email + "." : (links.emailQueued ? "We are emailing your receipt and class links to " + buyer.email + "." : (preview ? "Preview: a confirmation email would be sent to " + buyer.email + "." : ""))) : "";
    en.hidden = !en.textContent;
  }
  $("doneLinks").hidden = !good;
  setLink("formLink", good ? formUrl : "");
  var emb = $("formEmbed"), frame = $("formFrame");
  if(emb && frame){
    if(good && /^https?:/.test(formUrl)){
      var src = formUrl.indexOf("embedded=true") > -1 ? formUrl : formUrl + (formUrl.indexOf("?") > -1 ? "&" : "?") + "embedded=true";
      if(frame.getAttribute("src") !== src) frame.setAttribute("src", src);
      emb.hidden = false;
    } else { emb.hidden = true; }
  }
  setLink("jitsiLink", good ? links.jitsiUrl : "");
  if($("jitsiNote")) $("jitsiNote").hidden = !(good && links.jitsiUrl);
  setLink("waLink", good ? links.whatsappUrl : "");
  stopRedirect();
  if(good && links.whatsappUrl) startRedirect(links.whatsappUrl);
}

function applyConfirmed(klass, ref, r){
  r.jitsiUrl = r.jitsiUrl || (CFG.jitsi || {})[klass] || "";
  r.verified = true;
  showDone(true, "Payment received", klass === "sunday"
    ? "Your Sunday slot is confirmed. Fill in the form now and include your questions."
    : "You are in. Fill in the form to finish enrolling.", ref, r);
}
function claimMessage(r){
  var why = r && r.reason;
  if(why === "not_found") return "We have not received this transfer yet. Bank alerts can take a few minutes. Check the ID, wait 2 minutes, then try again.";
  if(why === "underpaid") return "We found a transfer of " + naira(r.found) + " for this ID, but this class costs " + naira(r.price) + ".";
  if(why === "duplicate") return "This transaction ID has already been used. If it is your payment, please contact us.";
  if(why === "too_old") return "This transfer is too old to use for a booking. Please contact us.";
  if(why === "too_many") return "Too many attempts. Please wait an hour or contact us.";
  if(why === "invalid") return "Enter the full transaction ID from your receipt.";
  return "We could not check your transfer. Please try again or contact us.";
}

function fillSummary(klass){
  $("sumName").textContent = buyer.name;
  $("sumEmail").textContent = buyer.email;
  if(klass === "sunday") $("sumDate").textContent = longDate(nextSunday());
}

function initCheckout(klass){
  var price = klass === "sunday" ? SUN.price : WK.price;
  ["fName","fEmail","fPhone"].forEach(function(id){
    $(id).addEventListener("input", function(){
      $(id).removeAttribute("aria-invalid");
      $("e" + id.slice(1)).textContent = "";
    });
  });

  /* bank transfer is the one way to pay */
  var bank = CFG.bank || {};
  function openTransfer(){
    $("bankName").textContent = bank.name || "Kuda Bank";
    $("bankNumber").textContent = bank.number || "Add your account number in assets/config.js";
    $("bankNumber").className = bank.number ? "acct" : "";
    $("bankAcctName").textContent = bank.accountName || "Your account name";
    if($("previewHint")) $("previewHint").hidden = !preview;
  }
  function resetPay(){
    if($("holdBox")) $("holdBox").hidden = false;
    $("verifyMsg").textContent = ""; $("eTxn").textContent = ""; $("eSender").textContent = "";
    openTransfer();
  }
  $("copyAcct").addEventListener("click", function(){
    var m = $("copyMsg");
    function ok(){ m.textContent = "Copied"; setTimeout(function(){ m.textContent = ""; }, 2500); }
    function no(){ m.textContent = "Press and hold the number to copy it."; }
    if(bank.number && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(bank.number).then(ok, no); else no();
  });
  $("verifyBtn").addEventListener("click", function(){
    var txn = $("tTxn").value.trim(), sender = $("tSender").value.trim(), bad = false;
    $("eTxn").textContent = ""; $("eSender").textContent = "";
    if(txn.replace(/[^A-Za-z0-9]/g, "").length < 6){ $("eTxn").textContent = "Enter the full transaction ID from your receipt."; bad = true; }
    if(sender.length < 3){ $("eSender").textContent = "Enter the name on the transfer."; bad = true; }
    if(bad || !buyer) return;
    var btn = $("verifyBtn"); btn.disabled = true;
    $("verifyMsg").className = "msg"; $("verifyMsg").textContent = "Checking your transfer.";
    call({
      action:"claim", klass:klass, date: klass === "sunday" ? sundayKey() : monthKey(), token:token,
      txn:txn, sender:sender, name:buyer.name, email:buyer.email, phone:buyer.phone
    }).then(function(r){
      btn.disabled = false;
      if(r && r.ok && (r.formUrl || CFG.formUrl)){ $("verifyMsg").textContent = ""; applyConfirmed(klass, r.ref || txn, r); refreshStatus(); }
      else if(r && r.reason === "full"){ showDone(false, "The class filled before your payment cleared", "You will be refunded in full. Keep this reference.", r.ref || txn, null); refreshStatus(); }
      else { $("verifyMsg").className = "msg bad"; $("verifyMsg").textContent = claimMessage(r); }
    }).catch(function(){
      btn.disabled = false; $("verifyMsg").className = "msg bad";
      $("verifyMsg").textContent = "Could not reach the server. Check your connection and try again.";
    });
  });
  if($("lateVerifyBtn")) $("lateVerifyBtn").addEventListener("click", function(){
    deadline = 0; stage = "pay"; showStage("stagePay");
    $("holdBox").hidden = true;
    openTransfer();
  });
  resetPay();

  function onDetails(e){
    if(e) e.preventDefault();
    var v = readBuyer(); if(!v) return;
    var btn = $("detailsBtn"); btn.disabled = true; $("detailsMsg").textContent = "";
    if(klass === "weekday"){
      resetPay(); buyer = v; stage = "pay"; fillSummary(klass); showStage("stagePay"); btn.disabled = false; return;
    }
    $("detailsMsg").className = "msg"; $("detailsMsg").textContent = "Reserving your slot.";
    call({action:"hold", klass:"sunday", date:sundayKey(), token:token}).then(function(r){
      btn.disabled = false;
      if(r && r.ok){
        buyer = v; holdTotal = r.secondsLeft; deadline = Date.now() + r.secondsLeft * 1000;
        resetPay(); stage = "pay"; fillSummary(klass); showStage("stagePay"); $("detailsMsg").textContent = ""; renderHold();
      } else {
        $("detailsMsg").className = "msg bad";
        $("detailsMsg").textContent = r && r.reason === "busy" ? "Lots of people are booking at once. Please press Reserve again." : "No free slot right now. Check back in a few minutes.";
        refreshStatus();
      }
    }).catch(function(){
      btn.disabled = false; $("detailsMsg").className = "msg bad";
      $("detailsMsg").textContent = "Could not reach the server. Check your connection and try again.";
    });
  }
  /* Buttons are wired directly (not through form submit), so booking also works in
     sandboxed viewers that block form submission. Enter still works. */
  $("detailsBtn").addEventListener("click", onDetails);
  $("detailsForm").addEventListener("submit", function(e){ e.preventDefault(); });
  ["fName","fEmail","fPhone"].forEach(function(id){
    $(id).addEventListener("keydown", function(e){ if(e.key === "Enter"){ e.preventDefault(); onDetails(); } });
  });

  $("backBtn").addEventListener("click", function(){
    if(klass === "sunday") call({action:"release", token:token}).catch(function(){});
    deadline = 0; stage = "details"; showStage("stageDetails"); refreshStatus();
  });

  if($("cancelRedirect")) $("cancelRedirect").addEventListener("click", function(){
    stopRedirect();
    var emb = $("formEmbed"); if(emb && !emb.hidden && emb.scrollIntoView) emb.scrollIntoView({behavior:"smooth", block:"start"});
  });
  if($("againBtn")) $("againBtn").addEventListener("click", function(){
    deadline = 0; stage = "details"; showStage("stageDetails"); refreshStatus();
  });
}

/* ---------- summarized notes menu ---------- */
function initNotes(){
  var list = (CFG.notes || []).slice().sort(function(a, b){ return a.course.localeCompare(b.course, "en", {numeric:true}) || a.title.localeCompare(b.title); }), sel = $("courseSel"), out = $("notesList"), courses = [];
  list.forEach(function(n){ if(courses.indexOf(n.course) < 0) courses.push(n.course); });
  courses.forEach(function(c){
    var o = document.createElement("option"); o.value = c; o.textContent = c; sel.appendChild(o);
  });
  function draw(){
    out.textContent = "";
    var c = sel.value, items = list.filter(function(n){ return !c || n.course === c; });
    if(!items.length){
      var empty = document.createElement("li"); empty.className = "fine"; empty.textContent = "No notes here yet."; out.appendChild(empty); return;
    }
    items.forEach(function(n){
      var li = document.createElement("li"), left = document.createElement("div"), t = document.createElement("strong"), c2 = document.createElement("span");
      t.textContent = n.title; t.style.display = "block";
      c2.className = "fine"; c2.textContent = n.course;
      left.appendChild(t); left.appendChild(c2); li.appendChild(left);
      if(n.url){
        var a = document.createElement("a"); a.className = "btn small ghost"; a.href = n.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open";
        li.appendChild(a);
      } else {
        var s = document.createElement("span"); s.className = "fine"; s.textContent = "Coming soon"; li.appendChild(s);
      }
      out.appendChild(li);
    });
  }
  sel.addEventListener("change", draw);
  draw();
}

/* ---------- boot ---------- */
if(page === "sunday"){ buildSeats(); initCheckout("sunday"); }
if(page === "weekday"){ initCheckout("weekday"); }
if(page === "notes"){ initNotes(); }
if(page === "home" || page === "sunday"){
  refreshStatus();
  setInterval(refreshStatus, 15000);
  render();
}
}

/* ---------- start every view; route between them in the single-file build ---------- */
var toastTimer = null;
function toast(msg){
  var t = document.getElementById("toast");
  if(!t){ t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role","status"); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(function(){ t.hidden = true; }, 5000);
}
var views = document.querySelectorAll("[data-view]");
function go(name, push){
  if(!document.querySelector('[data-view="' + name + '"]')) name = "home";
  Array.prototype.forEach.call(views, function(v){ v.hidden = v.getAttribute("data-view") !== name; });
  document.body.setAttribute("data-page", name);
  if(push){ try { history.pushState(null, "", "#/" + name); } catch(e) {} }
  window.scrollTo(0, 0);
}
if(views.length){
  Array.prototype.forEach.call(views, function(v){ start(v, v.getAttribute("data-view")); });
  var fromHash = function(){ go((location.hash || "").replace(/^#\/?/, "") || "home", false); };
  window.addEventListener("hashchange", fromHash);
  window.addEventListener("popstate", fromHash);
  fromHash();
} else {
  start(document.body, document.body.getAttribute("data-page"));
}

/* Links: switch pages without navigating (works inside sandboxed viewers),
   and explain the preview-only links instead of leaving them dead. */
document.addEventListener("click", function(e){
  var a = e.target && e.target.closest ? e.target.closest("a") : null;
  if(!a) return;
  var h = a.getAttribute("href") || "";
  if(views.length && h.indexOf("#/") === 0){ e.preventDefault(); go(h.slice(2), true); return; }
  if(h.indexOf("#preview") === 0){
    e.preventDefault();
    toast("Preview only. On the live site this opens your real form, WhatsApp group or Jitsi Meet link. Add them in the backend (see SETUP.md).");
  }
});
})();
