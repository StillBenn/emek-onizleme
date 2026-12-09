/* ==========================================================================
   The appointment: department → doctor → day and time → you → the booking
   --------------------------------------------------------------------------
   LIVE (09.12.2026): where the hospital's appointment book (MedData) holds
   the doctor, step 3 is its real calendar — the days with free slots, then
   that day's hours, free and taken, refreshed every 30 seconds — and the
   last step books the slot itself (/api/randevu with the slot's number).
   Where MedData does not hold the doctor, or does not answer, it is the
   request below, unchanged: a day and a part of it, the call centre calls.
   One step on screen at a time; the stage glides to each step's height,
   forward slides in from the right, back from the left. The stepper and the
   ticket beside it ("Değiştir") jump to any step already reached. A
   department or a doctor page links here already chosen (?bolum=…,
   ?doktor=…); the choices (never the name or the phone) survive a reload in
   the tab. The first step understands complaints as well as department
   names ("diz ağrısı" → Ortopedi). On the hospital's own host the last
   step sends the request straight to the call centre's panel (/api/randevu)
   and thanks the patient, with the request's number. Only if the sending
   fails is the patient handed the other ways in (the call centre, an e-mail
   already written). The preview has no server: it shows the same thanks
   without sending anything. Nothing typed here leaves the page unless the
   patient sends it.
   ========================================================================== */
(function () {
  "use strict";
  var D = window.EMEK || {}, S = D.site || {};
  var root = document.querySelector("[data-appt]");
  if (!root) return;
  var html = document.documentElement;
  var $ = function (s, r) { return (r || root).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || root).querySelectorAll(s)); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var BASE = html.getAttribute("data-base") || "/";
  /* the words this script says, in the page's language (js/data.<lang>.js; the Turkish is the key) */
  var I18N = (window.EMEK && window.EMEK.i18n) || {};
  var T = function (s, v) { var t = I18N[s] || s; if (v) Object.keys(v).forEach(function (k) { t = t.split("{" + k + "}").join(v[k]); }); return t; };
  var icon = function (id, cls) { return '<svg class="icon ' + (cls || "") + '" aria-hidden="true"><use href="' + BASE + 'img/icons.svg#' + id + '"/></svg>'; };
  var fold = function (s) {
    return String(s || "").replace(/İ/g, "i").replace(/I/g, "ı").toLocaleLowerCase("tr")
      .replace(/ı/g, "i").replace(/ş/g, "s").replace(/ğ/g, "g").replace(/ç/g, "c").replace(/ö/g, "o").replace(/ü/g, "u")
      .replace(/[\u064B-\u0652\u0670\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
      .replace(/(^|\s)ال(?=[\u0621-\u064A]{3})/g, "$1");   /* the article ال: "الركبة" finds "ركبة" */
  };
  var reduced = function () { return html.getAttribute("data-motion") === "reduced" || matchMedia("(prefers-reduced-motion: reduce)").matches; };
  var toast = function (m, i) { if (window.EMEKtoast) window.EMEKtoast(m, i); };
  var EASE = "cubic-bezier(.22,1,.36,1)";
  /* dates in the page's own language, from the browser (Arabic with the digits on the phone's keypad) */
  var LOC = { en: "en-GB", de: "de-DE", ar: "ar-u-nu-latn" }[html.lang] || "tr-TR";
  var fmt = function (o) { try { return new Intl.DateTimeFormat(LOC, o); } catch (e) { return new Intl.DateTimeFormat("tr-TR", o); } };
  var fLong = fmt({ weekday: "long", day: "numeric", month: "long" }), fMonth = fmt({ month: "long" }), fMon = fmt({ month: "short" }), fWeek = fmt({ weekday: "short" });
  var monthName = function (d) { return fMonth.format(d); }, monShort = function (d) { return fMon.format(d).replace(".", ""); };
  var WEEK = [0, 1, 2, 3, 4, 5, 6].map(function (i) { return fWeek.format(new Date(2024, 0, 1 + i)).replace(".", ""); });   /* 1 Jan 2024 was a Monday */

  /* the departments one books (the emergency needs no appointment; a unit with no doctor listed cannot be chosen) */
  var depts = (D.depts || []).filter(function (d) { return d.count > 0 && d.slug !== "acil-tip"; });
  var bySlug = function (list, slug) { return list.filter(function (x) { return x.slug === slug; })[0] || null; };

  /* ---- days: keyed as the wall calendar has them (toISOString would give yesterday east of Greenwich) ---- */
  var today = new Date(); today.setHours(0, 0, 0, 0);
  var addDays = function (d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; };
  var keyOf = function (d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };
  var fromKey = function (k) { var p = k.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); };
  var FIRST = addDays(today, 1), LAST = addDays(today, 21);
  var dayName = function (d) { return fLong.format(d); };

  /* ---- the state ---- */
  var st = { dept: null, doc: null, any: false, day: null, slot: null, time: null };
  var KEY = "emek-appt";
  /* sending: the hospital's API (absent on the preview), a key that makes a double tap one request */
  var API = S.api ? BASE + S.api : null, T0 = Date.now(), sent = false, sending = false;
  var newKey = function () { var a = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(a); return [].map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); };
  var idem = newKey();
  /* the live calendar: read from the hospital's host (the preview reads it from there too, but never books) */
  var AV = API || S.liveApi || null, LDAYS = 21;
  var live = { on: null, key: "", days: {}, docs: {}, slots: null, at: "", load: 0, sl: 0, err: false };
  var getJSON = function (u) { return fetch(u, { headers: { Accept: "application/json" } }).then(function (r) { return r.json(); }).catch(function () { return null; }); };
  var LAST_L = addDays(today, LDAYS - 1);
  function save() {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ dept: st.dept && st.dept.slug, doc: st.doc && st.doc.slug, any: st.any,
        day: st.day === "earliest" ? "earliest" : st.day ? keyOf(st.day) : null, slot: st.slot }));
    } catch (e) { /* private window */ }
  }
  var q = new URLSearchParams(location.search), restored = false;
  /* who can be chosen: the chief physician takes no appointments (no card, no ?doktor= link) */
  var bookable = (D.docs || []).filter(function (d) { return d.appt !== false; });
  if (q.get("bolum") || q.get("doktor")) {
    st.doc = bySlug(bookable, q.get("doktor"));
    st.dept = bySlug(depts, q.get("bolum")) || (st.doc && bySlug(depts, st.doc.deptSlug));
    if (st.doc && (!st.dept || st.doc.deptSlug !== st.dept.slug)) st.doc = null;
  } else {
    try {
      var s = JSON.parse(sessionStorage.getItem(KEY) || "null");
      if (s && s.dept) {
        st.dept = bySlug(depts, s.dept); st.doc = st.dept ? bySlug(bookable, s.doc) : null; st.any = !!s.any && !st.doc;
        if (s.day === "earliest") st.day = "earliest";
        else if (s.day) { var d = fromKey(s.day); if (d >= FIRST && d <= LAST) st.day = d; }
        st.slot = s.slot || null; restored = !!st.dept;
      }
    } catch (e) { /* nothing kept */ }
  }

  var steps = $$(".step"), view = $(".steps-view"), bar = $("[data-bar]");
  var next = $("[data-next]", bar), back = $("[data-back]", bar), mini = $("[data-mini]", bar);
  var form = $("[data-who]");
  var at = 0, reach = 0;

  /* ---- the form: rules, the phone written as it is read, the insurer checked ---- */
  /* the Turkish ID number's own check digits (MedData refuses a wrong one) */
  var tcOk = function (v) {
    if (!/^[1-9]\d{10}$/.test(v)) return false;
    var d = v.split("").map(Number), odd = d[0] + d[2] + d[4] + d[6] + d[8], even = d[1] + d[3] + d[5] + d[7];
    return ((odd * 7 - even) % 10 + 10) % 10 === d[9] && d.slice(0, 10).reduce(function (a, b) { return a + b; }, 0) % 10 === d[10];
  };
  var RULES = {
    name: function (v) { return v.trim().length >= 3 || T("Lütfen adınızı ve soyadınızı yazın"); },
    fname: function (v) { return v.trim().length >= 2 || T("Lütfen adınızı yazın"); },
    lname: function (v) { return v.trim().length >= 2 || T("Lütfen soyadınızı yazın"); },
    tc: function (v) { return form.elements.foreign.checked || tcOk(v.replace(/\D/g, "")) || T("T.C. kimlik numarası geçersiz; lütfen kontrol edin"); },
    birth: function (v) { return !!v || T("Lütfen doğum yılınızı seçin"); },
    phone: function (v) { var n = v.replace(/\D/g, ""); return (n.length >= 10 && n.length <= 12) || T("Lütfen size ulaşabileceğimiz bir telefon numarası yazın"); },
    email: function (v) { return !v.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) || T("E-posta adresi geçersiz"); },
    consent: function (v, el) { return el.checked || T("Devam etmek için aydınlatma metnini onaylayın"); }
  };
  var fieldsNow = function () { return live.on ? ["fname", "lname", "tc", "birth", "phone", "email", "consent"] : ["name", "phone", "consent"]; };
  function check(n, quiet) {
    var el = form.elements[n], r = RULES[n](el.value, el), f = el.closest(".field, .check");
    if (!quiet && f) {
      f.classList.toggle("is-bad", r !== true);
      f.classList.toggle("is-ok", r === true && n !== "consent");
      var em = f.querySelector("em"); if (em) em.textContent = r === true ? "" : r;
    }
    return r === true;
  }
  var formOk = function (quiet) { return fieldsNow().map(function (n) { return check(n, quiet); }).every(Boolean); };
  var phoneFmt = function (v) {
    var d = v.replace(/\D/g, "");
    if (d.indexOf("90") === 0 && d.length > 10) d = d.slice(2);
    if (d && d[0] !== "0") d = "0" + d;
    d = d.slice(0, 11);
    return [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9, 11)].filter(Boolean).join(" ");
  };
  form.elements.phone.addEventListener("input", function () {
    var el = form.elements.phone;
    if (el.selectionStart === el.value.length) el.value = phoneFmt(el.value);
  });
  form.elements.phone.addEventListener("blur", function () { var el = form.elements.phone; if (el.value) el.value = phoneFmt(el.value); });
  Object.keys(RULES).forEach(function (n) {
    var el = form.elements[n];
    el.addEventListener(n === "consent" || n === "birth" ? "change" : "input", function () { var f = el.closest(".field, .check"); if (f && (f.classList.contains("is-bad") || f.classList.contains("is-ok") || n === "birth")) check(n); render(); });
    if (n !== "consent") el.addEventListener("blur", function () { if (el.value.trim()) check(n); });
  });
  form.elements.tc.addEventListener("input", function () { var el = form.elements.tc, v = el.value.replace(/\D/g, "").slice(0, 11); if (v !== el.value) el.value = v; if (v.length === 11) check("tc"); });
  form.elements.foreign.addEventListener("change", function () {
    var off = form.elements.foreign.checked, f = $("[data-tcfield]");
    form.elements.tc.disabled = off; f.classList.toggle("is-off", off);
    if (off) { f.classList.remove("is-bad"); var em = f.querySelector("em"); if (em) em.textContent = ""; } else if (form.elements.tc.value) check("tc");
    render();
  });
  var PRIVATE = T("Özel sağlık sigortası");
  var insField = $("[data-insfield]"), insState = $("[data-insstate]"), insurers = D.insurers || [], insHit = null;
  function insCheck() {
    var v = fold(form.elements.insurer.value).trim();
    insHit = null;
    if (!v) { insState.textContent = ""; insState.className = "ins-state"; return; }
    var hit = insurers.filter(function (n) { return fold(n).indexOf(v) >= 0 || v.indexOf(fold(n)) >= 0; })[0];
    insHit = hit || null;
    insState.className = "ins-state " + (hit ? "is-yes" : "is-no");
    insState.textContent = hit ? "✓ " + T("{x} anlaşmalı kurumlarımız arasında", { x: hit }) : T("Listemizde görünmüyor — kapsam için çağrı merkezimize danışın");
  }
  form.elements.insurer.addEventListener("input", function () { insCheck(); render(); });
  form.elements.insurer.addEventListener("blur", function () { if (insHit) { form.elements.insurer.value = insHit; render(); } });
  $$('input[name="pay"]', form).forEach(function (r) {
    r.addEventListener("change", function () {
      var on = form.elements.pay.value === PRIVATE;
      if (on && insField.hidden) { insField.hidden = false; if (!reduced() && insField.animate) insField.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: EASE }); }
      if (!on) insField.hidden = true;
      render();
    });
  });
  var note = form.elements.note, counter = $("[data-counter]");
  note.addEventListener("input", function () { counter.textContent = note.value.length + " / 300"; render(); });
  form.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.tagName === "INPUT" && e.target.type !== "checkbox" && e.target.type !== "radio") { e.preventDefault(); next.click(); } });
  form.addEventListener("submit", function (e) { e.preventDefault(); });

  /* ---- 1 · the department (by its name, or by a complaint) ---- */
  var find = $("[data-deptfind]"), deptBox = $("[data-depts]");
  function deptMatches() {
    var v = fold(find.value).trim();
    if (!v) return depts.map(function (d) { return { d: d }; });
    var out = [], has = function (d) { return out.some(function (o) { return o.d === d; }); };
    depts.forEach(function (d) { var t = " " + fold(d.name + " " + (d.alias || "")); if (t.indexOf(" " + v) >= 0 || t.indexOf(v) >= 0) out.push({ d: d }); });
    (D.signs || []).forEach(function (s) {
      s.words.forEach(function (w) {
        var fw = fold(w);
        if (fw.indexOf(v) === 0 || (v.length > 2 && fw.indexOf(v) >= 0) || (fw.length > 3 && v.indexOf(fw) >= 0)) {
          var d = bySlug(depts, s.slug);
          if (d && !has(d)) out.push({ d: d, why: w });
        }
      });
    });
    return out;
  }
  function drawDepts() {
    var list = deptMatches();
    deptBox.innerHTML = list.map(function (o) {
      var d = o.d, faces = (d.faces || []).slice(0, 3).map(function (f) { return '<img src="' + esc(BASE + f) + '" alt="" width="240" height="276">'; }).join("");
      return '<button class="opt opt--dept" type="button" data-dept="' + d.slug + '" aria-pressed="' + (st.dept === d) + '"><span class="di">' + icon(d.icon) + '</span><span class="opt__t"><b>' + esc(d.name) +
        '</b><small><span class="opt__faces">' + faces + "</span>" + (o.why ? T("“{w}” için önerilen", { w: esc(o.why) }) : T("{n} hekim", { n: d.count })) + "</small></span></button>";
    }).join("") || '<p class="pick__empty">' + T("“{q}” ile eşleşen bir bölüm bulamadık. Başka bir kelime deneyin ya da <a href=\"tel:+903423200202\">çağrı merkezimizi arayın</a>.", { q: esc(find.value) }) + "</p>";
  }
  find.addEventListener("input", drawDepts);
  find.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); var b = $("[data-dept]", deptBox); if (b) b.click(); } });
  deptBox.addEventListener("click", function (e) {
    var b = e.target.closest("[data-dept]"); if (!b) return;
    var d = bySlug(depts, b.dataset.dept);
    if (st.dept !== d) { st.doc = null; st.any = false; st.time = null; live.key = ""; }
    st.dept = d; drawDepts(); drawDocs(); picked($('[data-dept="' + d.slug + '"]', deptBox));
    render(); save();
    setTimeout(function () { go(1); }, reduced() ? 0 : 320);
  });

  /* ---- 2 · the doctor (or whoever is free first) ---- */
  var docBox = $("[data-docs]");
  function drawDocs() {
    var list = st.dept ? bookable.filter(function (d) { return d.deptSlug === st.dept.slug; }) : [];
    docBox.innerHTML = list.map(function (d) {
      return '<button class="pcard" type="button" data-doc="' + d.slug + '" aria-pressed="' + (st.doc === d) + '"><span class="pcard__pic">' +
        (d.pic ? '<img src="' + esc(BASE + d.pic) + '" alt="" width="800" height="920" loading="lazy">' : icon("i-doctor")) +
        '</span><span class="pcard__t"><small>' + esc(d.title) + "</small><b>" + esc(d.name) + "</b></span></button>";
    }).join("") + '<button class="pcard pcard--any" type="button" data-doc="" aria-pressed="' + (!!st.any) + '"><span class="pcard__pic">' + icon("i-users") +
      '</span><span class="pcard__t"><small>' + T("İlk uygun hekim") + "</small><b>" + T("Fark etmez") + "</b></span></button>";
    $("[data-docnote]").hidden = list.length > 0;
  }
  docBox.addEventListener("click", function (e) {
    var b = e.target.closest("[data-doc]"); if (!b) return;
    var nd = bySlug(bookable, b.dataset.doc);
    if (nd !== st.doc || st.any !== !nd) { st.time = null; live.key = ""; }
    st.doc = nd; st.any = !st.doc;
    drawDocs(); picked($('[data-doc="' + b.dataset.doc + '"]', docBox));
    render(); save();
    setTimeout(function () { go(2); }, reduced() ? 0 : 320);
  });

  /* ---- 3 · a day in the next three weeks, and a part of it ---- */
  var cal = $("[data-cal]"), soon = $("[data-earliest]");
  function drawCal() {
    if (live.on !== false && st.dept && (st.doc || st.any) && AV) return drawLiveCal();
    var start = addDays(today, -((today.getDay() + 6) % 7)), end = addDays(LAST, (7 - LAST.getDay()) % 7);
    var m1 = monthName(FIRST), m2 = monthName(LAST);
    var title = (m1 === m2 ? m1 : m1 + " – " + m2) + " " + LAST.getFullYear();
    var cells = "";
    for (var d = new Date(start); d <= end; d = addDays(d, 1)) {
      var off = d < FIRST || d > LAST, sel = st.day instanceof Date && keyOf(st.day) === keyOf(d), isToday = keyOf(d) === keyOf(today);
      var cls = "cal__d" + (off ? " is-off" : "") + (isToday ? " is-today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " is-we" : "");
      cells += '<button class="' + cls + '" type="button" data-day="' + keyOf(d) + '"' + (off ? " disabled" : "") + ' aria-pressed="' + sel + '" aria-label="' + dayName(d) + (isToday ? " (" + T("bugün") + ")" : "") + '">' +
        (d.getDate() === 1 ? '<small class="cal__m">' + monShort(d) + "</small>" : "") + "<b>" + d.getDate() + "</b>" + (isToday ? "<small>" + T("Bugün") + "</small>" : "") + "</button>";
    }
    cal.innerHTML = '<div class="cal__head"><b>' + title + '</b><span>' + T("Yarından itibaren üç hafta") + '</span></div><div class="cal__week" aria-hidden="true">' +
      WEEK.map(function (w) { return "<span>" + w + "</span>"; }).join("") + '</div><div class="cal__grid" role="group" aria-label="Gün">' + cells + "</div>";
    soon.setAttribute("aria-pressed", String(st.day === "earliest"));
  }
  cal.addEventListener("click", function (e) {
    var b = e.target.closest("[data-day]"); if (!b || b.disabled) return;
    st.day = fromKey(b.dataset.day);
    if (live.on) { st.time = null; live.slots = null; loadSlots(); }
    drawCal(); picked($('[data-day="' + b.dataset.day + '"]', cal)); render(); save();
  });

  /* ---- 3, live · MedData's own calendar: which days have free slots, then the hours of the day ---- */
  var times = $("[data-times]");
  var availKey = function () { return st.dept ? st.dept.slug + "|" + (st.doc ? st.doc.slug : "") : ""; };
  var q2 = function () { return "dept=" + encodeURIComponent(st.dept.slug) + "&doc=" + encodeURIComponent(st.doc ? st.doc.slug : ""); };
  function mode() {
    var on = live.on !== false;   /* while it loads the live calendar's frame shows */
    $$("[data-mode]").forEach(function (el) { el.hidden = (el.getAttribute("data-mode") === "live") !== on; });
  }
  function loadDays() {
    var k = availKey();
    if (!k || !(st.doc || st.any)) return;
    if (!AV) { live.on = false; live.key = k; mode(); drawCal(); return; }
    if (live.key === k) return;
    live.key = k; live.on = null; live.days = {}; live.docs = {}; live.slots = null; live.err = false; st.time = null;
    var my = ++live.load;
    mode(); drawCal(); drawTimes(); render();
    [0, 7, 14].forEach(function (off) {
      getJSON(AV + "musaitlik?" + q2() + "&from=" + keyOf(addDays(today, off)) + "&n=" + Math.min(7, LDAYS - off)).then(function (j) {
        if (my !== live.load) return;
        var ok = j && j.ok && j.live;
        if (off === 0) {
          if (!ok) { live.on = false; if (!(st.day instanceof Date) || st.day < FIRST) st.day = st.day === "earliest" ? "earliest" : null; mode(); drawCal(); drawTimes(); render(); return; }
          live.on = true; mode();
        }
        if (ok) { Object.keys(j.days).forEach(function (d) { live.days[d] = j.days[d]; }); Object.keys(j.doctors || {}).forEach(function (d) { live.docs[d] = j.doctors[d]; }); }
        else for (var i = 0; i < 7; i++) { var dk = keyOf(addDays(today, off + i)); if (!(dk in live.days)) live.days[dk] = null; }
        if (live.on) autoDay();
        drawCal(); render();
      });
    });
  }
  /* the first day with a free slot, chosen for the patient (theirs stays if it still has one) */
  function autoDay() {
    if (st.day instanceof Date && st.day >= today && live.days[keyOf(st.day)] > 0) { if (live.slots === null && !live.sl) loadSlots(); return; }
    for (var i = 0; i < LDAYS; i++) {
      var k = keyOf(addDays(today, i));
      if (!(k in live.days)) return;          /* an earlier week has not answered yet */
      if (live.days[k] > 0) { st.day = fromKey(k); st.time = null; loadSlots(); return; }
    }
  }
  function drawLiveCal() {
    var start = addDays(today, -((today.getDay() + 6) % 7)), end = addDays(LAST_L, (7 - LAST_L.getDay()) % 7);
    var m1 = monthName(today), m2 = monthName(LAST_L), cells = "";
    for (var d = new Date(start); d <= end; d = addDays(d, 1)) {
      var k = keyOf(d), n = live.days[k], out = d < today || d > LAST_L, wait = !out && (live.on === null || n === undefined);
      var sel = st.day instanceof Date && keyOf(st.day) === k, isToday = k === keyOf(today), free = n > 0 || n === null;
      var off = out || wait || !free;
      var cls = "cal__d" + (out ? " is-off" : "") + (wait ? " is-load" : "") + (!out && !wait && !free ? " is-full" : "") + (n > 0 ? " is-free" : "") + (isToday ? " is-today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " is-we" : "");
      var label = dayName(d) + (isToday ? " (" + T("bugün") + ")" : "") + (n > 0 ? ", " + T("{n} boş saat", { n: n }) : !out && !wait && !free ? ", " + T("boş saat yok") : "");
      cells += '<button class="' + cls + '" type="button" data-day="' + k + '"' + (off ? " disabled" : "") + ' aria-pressed="' + sel + '" aria-label="' + esc(label) + '">' +
        (d.getDate() === 1 ? '<small class="cal__m">' + monShort(d) + "</small>" : "") + "<b>" + d.getDate() + "</b>" +
        (n > 0 ? '<small class="cal__n"><i></i>' + n + "</small>" : isToday ? "<small>" + T("Bugün") + "</small>" : "") + "</button>";
    }
    cal.innerHTML = '<div class="cal__head"><b>' + (m1 === m2 ? m1 : m1 + " – " + m2) + " " + LAST_L.getFullYear() + '</b><span class="cal__live">' +
      (live.on === null ? '<i class="spin"></i>' + T("Boş saatler yükleniyor…") : "<i></i>" + T("Hastane randevu sisteminden anlık")) + '</span></div><div class="cal__week" aria-hidden="true">' +
      WEEK.map(function (w) { return "<span>" + w + "</span>"; }).join("") + '</div><div class="cal__grid" role="group" aria-label="' + T("Gün") + '">' + cells + "</div>" +
      '<p class="cal__key" aria-hidden="true"><span class="k-free">' + T("Boş saat var") + '</span><span class="k-full">' + T("Dolu ya da kapalı") + "</span></p>";
  }
  function loadSlots(quiet) {
    if (!live.on || !(st.day instanceof Date)) return;
    var my = ++live.sl, day = keyOf(st.day);
    if (!quiet) { live.slots = null; live.err = false; drawTimes(); }
    getJSON(AV + "musaitlik/gun?" + q2() + "&day=" + day).then(function (j) {
      if (my !== live.sl || !(st.day instanceof Date) || keyOf(st.day) !== day) return;
      if (!j || !j.ok || !j.live) { if (!quiet) { live.slots = []; live.err = true; drawTimes(); } return; }
      live.slots = j.slots; live.at = j.at || ""; live.err = false;
      var free = j.slots.filter(function (x) { return x.free; });
      live.days[day] = free.length;
      if (st.time) {
        var still = free.filter(function (x) { return x.t === st.time.t; })[0];
        if (!still) { st.time = null; toast(T("Seçtiğiniz saat az önce doldu; lütfen başka bir saat seçin."), "i-clock"); }
        else st.time = still;
      }
      drawCal(); drawTimes(); render();
    });
  }
  function drawTimes() {
    if (!live.on || !(st.day instanceof Date)) { times.hidden = true; return; }
    times.hidden = false;
    var head = '<div class="times__head"><b>' + esc(dayName(st.day)) + "</b>";
    if (live.slots === null) { times.innerHTML = head + '</div><div class="times__grid">' + new Array(12).join('<span class="tslot is-ghost"></span>') + "</div>"; return; }
    if (live.err) { times.innerHTML = head + '</div><p class="times__none">' + T("Saatler şu anda alınamadı.") + ' <button type="button" class="link" data-retry>' + T("Yeniden dene") + "</button></p>"; return; }
    var free = live.slots.filter(function (x) { return x.free; });
    head += '<span class="times__live"><i></i>' + T("Canlı") + (live.at ? " · " + live.at.slice(0, 5) : "") + "</span></div>";
    if (!free.length) { times.innerHTML = head + '<p class="times__none">' + T("Bu gün için boş saat kalmadı. Lütfen takvimden başka bir gün seçin.") + "</p>"; return; }
    var groups = [[T("Sabah"), function (t) { return t < "12:00"; }], [T("Öğleden sonra"), function (t) { return t >= "12:00"; }]];
    times.innerHTML = head + groups.map(function (g) {
      var list = live.slots.filter(function (x) { return g[1](x.t); });
      if (!list.length) return "";
      var nFree = list.filter(function (x) { return x.free; }).length;
      return '<p class="times__g">' + g[0] + "<small>" + T("{n} boş", { n: nFree }) + '</small></p><div class="times__grid" role="group" aria-label="' + esc(g[0]) + '">' +
        list.map(function (x) {
          return x.free ? '<button class="tslot" type="button" data-t="' + x.t + '" aria-pressed="' + (!!st.time && st.time.t === x.t) + '">' + x.t + "</button>"
            : '<span class="tslot is-taken" role="img" aria-label="' + x.t + " " + T("dolu") + '"><s>' + x.t + "</s></span>";
        }).join("") + "</div>";
    }).join("") + '<p class="cal__key" aria-hidden="true"><span class="k-free">' + T("Boş") + '</span><span class="k-taken">' + T("Dolu") + "</span></p>" +
      (st.time && st.any && live.docs[st.time.doc] ? '<p class="times__who">' + icon("i-doctor") + "<span>" + T("Bu saatte sizi {d} bekliyor", { d: "<b>" + esc(live.docs[st.time.doc]) + "</b>" }) + "</span></p>" : "");
  }
  times.addEventListener("click", function (e) {
    if (e.target.closest("[data-retry]")) { loadSlots(); return; }
    var b = e.target.closest("[data-t]"); if (!b) return;
    st.time = (live.slots || []).filter(function (x) { return x.free && x.t === b.dataset.t; })[0] || null;
    drawTimes(); picked($('[data-t="' + b.dataset.t + '"]', times)); render();
  });
  /* "live": the day's hours are asked again every 30 seconds while they are on screen, and when the tab comes back */
  setInterval(function () { if (at === 2 && live.on && st.day instanceof Date && !document.hidden && !sending) loadSlots(true); }, 30000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && at === 2 && live.on && st.day instanceof Date) loadSlots(true); });
  soon.addEventListener("click", function () { st.day = st.day === "earliest" ? null : "earliest"; drawCal(); if (st.day) picked(soon); render(); save(); });
  $$("[data-slot]").forEach(function (b) {
    b.addEventListener("click", function () {
      st.slot = b.dataset.slot;
      $$("[data-slot]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      picked(b); render(); save();
    });
  });

  /* a choice answers: a ring that opens out of what was picked */
  function picked(el) {
    if (!el || reduced()) return;
    el.classList.remove("is-picked"); void el.offsetWidth; el.classList.add("is-picked");
  }

  /* ---- moving between steps ---- */
  function can(n) {
    if (sent && n < 4) return false;
    if (n >= 1 && !st.dept) return false;
    if (n >= 2 && !st.doc && !st.any) return false;
    if (n >= 3 && (live.on ? !st.time : live.on === null || !st.day || !st.slot)) return false;
    if (n >= 4 && !formOk(true)) return false;
    return true;
  }
  function go(n, opts) {
    opts = opts || {};
    n = Math.max(0, Math.min(steps.length - 1, n));
    if (!can(n)) return;
    if (n === at && !opts.force) return;
    var dir = (n >= at ? 1 : -1) * (html.dir === "rtl" ? -1 : 1), to = steps[n], h0 = view.offsetHeight;
    steps.forEach(function (s, i) { s.hidden = i !== n; });
    at = n; reach = Math.max(reach, n);
    if (n === 4) finish();
    if (n === 2) loadDays();
    render(); save();
    if (!opts.instant && !reduced() && view.animate) {
      var h1 = view.offsetHeight;
      view.style.overflow = "hidden";
      view.animate([{ height: h0 + "px" }, { height: h1 + "px" }], { duration: 520, easing: EASE });
      to.animate([{ opacity: 0, transform: "translateX(" + 34 * dir + "px)" }, { opacity: 1, transform: "none" }], { duration: 600, easing: EASE });
      setTimeout(function () { view.style.overflow = ""; }, 560);
    }
    if (opts.instant) return;
    var h = to.querySelector("h2");
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
    var hdr = document.querySelector(".hdr"), top = root.getBoundingClientRect().top - (hdr ? hdr.offsetHeight : 80) - 16;
    if (top < 0) scrollBy({ top: top, behavior: reduced() ? "auto" : "smooth" });
  }
  next.addEventListener("click", function () {
    if (at === 3 && !formOk(false)) { var bad = $(".is-bad input", form); if (bad) bad.focus(); return; }
    if (at === 3) { submit(); return; }
    go(at + 1);
  });

  /* ---- sending the request to the call centre ---- */
  var SLOTS_TR = ["Sabah", "Öğleden sonra", "Fark etmez"];
  var PAYS_TR = ["Özel sağlık sigortası", "Kurum anlaşması", "Ücretli muayene", "Bilmiyorum"], VISITS_TR = ["İlk kez geleceğim", "Daha önce geldim"];
  var choiceKey = function (name, list) {   /* the radio's place in its group, the Turkish value for that place */
    var all = $$('input[name="' + name + '"]', form), i = all.map(function (r) { return r.checked; }).indexOf(true);
    return i >= 0 ? list[i] || "" : "";
  };
  /* what the server may refuse, said in the page's language */
  var FIELD_ERR = {
    name: T("Lütfen adınızı ve soyadınızı yazın"), phone: T("Lütfen size ulaşabileceğimiz bir telefon numarası yazın"),
    consent: T("Devam etmek için aydınlatma metnini onaylayın"), dept: T("Lütfen bir bölüm seçin"),
    doc: T("Seçtiğiniz hekim için çevrimiçi talep alınamıyor; “Fark etmez” ile devam edebilirsiniz."),
    day: T("Lütfen önümüzdeki üç hafta içinden bir gün seçin"), slot: T("Lütfen gün içinde size uygun zamanı seçin"),
    fname: T("Lütfen adınızı yazın"), lname: T("Lütfen soyadınızı yazın"), tc: T("T.C. kimlik numarası geçersiz; lütfen kontrol edin"),
    birth: T("Lütfen doğum yılınızı seçin"), email: T("E-posta adresi geçersiz")
  };
  function slotKey() {
    var i = $$("[data-slot]").map(function (b) { return b.dataset.slot; }).indexOf(st.slot);
    return SLOTS_TR[i] || st.slot;
  }
  function outcome(ok, ref, why) {
    var sentBox = $("[data-sent]"), hand = $("[data-handover]"), er = $("[data-senderr]"), bk = $("[data-booked]");
    if (bk) bk.hidden = true;
    booked = null;
    if (sentBox) sentBox.hidden = !ok;
    if (hand) hand.hidden = ok;
    if (er) { er.hidden = ok || !why; if (why) er.querySelector("span").textContent = why; }
    var r = $("[data-ref]"); if (r) r.textContent = ref || "";
    var rc = $("[data-refcard]"); if (rc) rc.hidden = !ref;
    steps[4].setAttribute("aria-labelledby", ok ? "st5s" : "st5");
  }
  /* ---- the live booking: the slot goes straight into MedData ---- */
  var booked = null;
  var docSlug = function () { return st.time && st.time.doc ? st.time.doc : st.doc ? st.doc.slug : ""; };
  var docName = function () { var k = docSlug(); return live.docs[k] || (st.doc ? st.doc.title + " " + st.doc.name : ""); };
  function showBooked(j, preview) {
    booked = { takip: j.takip || "", day: new Date(st.day), time: st.time.t, doc: docName(), dept: st.dept.name };
    $("[data-sent]").hidden = true; $("[data-handover]").hidden = true; $("[data-booked]").hidden = false;
    $("[data-bnum]").innerHTML = "<b>" + st.day.getDate() + "</b><small>" + monShort(st.day) + "</small>";
    $("[data-bday]").textContent = dayName(st.day) + " · " + st.time.t;
    $("[data-bdoc]").textContent = booked.doc + " · " + booked.dept;
    $("[data-btakip]").textContent = booked.takip || "—";
    $("[data-bpreview]").hidden = !preview;
    steps[4].setAttribute("aria-labelledby", "st5b");
  }
  function book() {
    if (sending) return;
    sending = true;
    next.classList.add("is-busy"); next.disabled = true;
    next.querySelector("span").textContent = T("Randevunuz kaydediliyor…");
    var el = form.elements, foreign = el.foreign.checked;
    var body = { dept: st.dept.slug, doc: docSlug(), day: keyOf(st.day), time: st.time.t, sira: st.time.id,
      fname: "", first: el.fname.value.trim(), last: el.lname.value.trim(), tc: foreign ? "" : el.tc.value.replace(/\D/g, ""), foreign: foreign, birth: el.birth.value,
      phone: el.phone.value.trim(), email: el.email.value.trim(), pay: choiceKey("pay", PAYS_TR), insurer: insHit || el.insurer.value.trim(), visit: choiceKey("first", VISITS_TR),
      note: el.note.value.trim(), consent: true, lang: html.lang || "tr", idem: idem, t: Date.now() - T0, website: el.website ? el.website.value : "" };
    delete body.fname;
    var done = function () { sending = false; next.classList.remove("is-busy"); next.disabled = false; render(); };
    if (!API) { setTimeout(function () { done(); sent = true; showBooked({}, true); go(4); }, 700); return; }   /* the preview: it reads, it never books */
    fetch(API + "randevu", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) })
      .then(function (res) { return res.json().catch(function () { return { ok: false }; }).then(function (j) { j.status = res.status; return j; }); })
      .then(function (j) {
        done();
        if (j.ok && j.booked) { sent = true; if (j.takip) st.time.id = j.takip; showBooked(j, false); go(4); return; }
        if (j.ok) { sent = true; outcome(true, j.ref); go(4); return; }
        if (j.status === 422 && j.field && form.elements[j.field === "first" ? "fname" : j.field === "last" ? "lname" : j.field]) {
          var name = j.field === "first" ? "fname" : j.field === "last" ? "lname" : j.field, f = form.elements[name].closest(".field, .check");
          if (f) { f.classList.add("is-bad"); var em = f.querySelector("em"); if (em) em.textContent = FIELD_ERR[name] || j.error || ""; }
          form.elements[name].focus();
          return;
        }
        if (j.status === 422) {   /* the slot went in the meantime, or the day, or the doctor */
          toast(html.lang === "tr" && j.error ? j.error : FIELD_ERR[j.field] || T("Seçtiğiniz saat az önce doldu; lütfen başka bir saat seçin."), "i-clock");
          st.time = null; go(2, { force: true }); loadSlots(); return;
        }
        if (j.status === 503 || j.down) { fallback(); return; }
        outcome(false, "", j.status === 429 ? T("Kısa sürede çok sayıda gönderim yapıldı. Talebinizi aşağıdaki yollardan biriyle bize ulaştırın; bilgileriniz hazır.")
          : T("Randevunuz şu anda kaydedilemedi. Aşağıdaki yollardan biriyle bize ulaştırın; bilgileriniz hazır."));
        go(4);
      })
      .catch(function () { done(); fallback(); });
  }
  /* MedData did not answer: the same choice goes to the call centre as a request, nothing is lost */
  function fallback() {
    var el = form.elements;
    el.name.value = (el.fname.value.trim() + " " + el.lname.value.trim()).trim();
    var t = st.time ? st.time.t : "";
    st.slot = t && t < "12:00" ? "Sabah" : "Öğleden sonra";
    if (t && el.note.value.indexOf(t) < 0) el.note.value = (T("Seçtiğim saat: {t}", { t: t }) + (el.note.value ? " · " + el.note.value : "")).slice(0, 300);
    toast(T("Randevu sistemine şu anda ulaşılamadı; talebiniz çağrı merkezimize iletiliyor."), "i-phone");
    submit(true);
  }
  function submit(asRequest) {
    if (live.on && !asRequest) { book(); return; }
    if (sending) return;
    sending = true;
    next.classList.add("is-busy"); next.disabled = true;
    next.querySelector("span").textContent = T("Gönderiliyor…");
    var w = who();
    var body = { dept: st.dept.slug, doc: docSlug(), day: st.day === "earliest" ? "earliest" : keyOf(st.day), slot: asRequest ? st.slot : slotKey(),
      name: w.name, phone: w.phone, pay: choiceKey("pay", PAYS_TR), insurer: insHit || w.insurer, first: choiceKey("first", VISITS_TR), note: w.note, consent: true,
      lang: html.lang || "tr", idem: idem, t: Date.now() - T0, website: form.elements.website ? form.elements.website.value : "" };
    var done = function () { sending = false; next.classList.remove("is-busy"); next.disabled = false; render(); };
    if (!API) { setTimeout(function () { done(); sent = true; outcome(true, ""); go(4); }, 650); return; }   /* the preview */
    fetch(API + "randevu", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) })
      .then(function (res) { return res.json().catch(function () { return { ok: false }; }).then(function (j) { j.status = res.status; return j; }); })
      .then(function (j) {
        done();
        if (j.ok) { sent = true; outcome(true, j.ref); go(4); return; }
        var why = FIELD_ERR[j.field];
        if (j.status === 422 && why && form.elements[j.field]) {
          var f = form.elements[j.field].closest(".field, .check");
          if (f) { f.classList.add("is-bad"); var em = f.querySelector("em"); if (em) em.textContent = why; }
          form.elements[j.field].focus();
          return;
        }
        if (j.status === 422 && why) {
          if (j.field === "doc") { st.doc = null; st.any = true; drawDocs(); }
          toast(why, "i-calendar"); go({ dept: 0, doc: 1, day: 2, slot: 2 }[j.field] || 0, { force: true }); return;
        }
        outcome(false, "", j.status === 429 ? T("Kısa sürede çok sayıda gönderim yapıldı. Talebinizi aşağıdaki yollardan biriyle bize ulaştırın; bilgileriniz hazır.")
          : T("Talebiniz şu anda internet üzerinden iletilemedi. Aşağıdaki yollardan biriyle bize ulaştırın; bilgileriniz hazır."));
        go(4);
      })
      .catch(function () {
        done();
        outcome(false, "", T("Bağlantı kurulamadı; talebiniz iletilemedi. Aşağıdaki yollardan biriyle bize ulaştırın; bilgileriniz hazır."));
        go(4);
      });
  }
  back.addEventListener("click", function () { go(at - 1); });
  $$("[data-go]", document).forEach(function (b) { b.addEventListener("click", function () { go(+b.dataset.go); }); });

  /* ---- the request, as the call centre will read it ---- */
  function who() {
    var full = (form.elements.fname.value.trim() + " " + form.elements.lname.value.trim()).trim();
    return { name: live.on ? full : form.elements.name.value.trim(), phone: form.elements.phone.value.trim(), pay: form.elements.pay.value,
      insurer: form.elements.insurer.value.trim(), first: form.elements.first.value, note: form.elements.note.value.trim() };
  }
  var docText = function () {
    if (st.any && live.on && st.time && live.docs[st.time.doc]) return live.docs[st.time.doc];
    return st.doc ? st.doc.title + " " + st.doc.name : st.any ? T("Fark etmez (ilk uygun hekim)") : "";
  };
  var slotText = function () { return live.on ? (st.time ? st.time.t : "") : st.slot; };
  var dayText = function () { return st.day === "earliest" ? T("En erken uygun gün") : st.day ? dayName(st.day) : ""; };
  function text() {
    var w = who();
    return [T("Randevu talebi") + " — " + (S.name || "Emek Hastanesi"), "",
      T("Bölüm") + ": " + (st.dept ? st.dept.name : "—"),
      T("Doktor") + ": " + (docText() || "—"),
      T("Tercih edilen gün") + ": " + (dayText() || "—"),
      T("Zaman") + ": " + (slotText() || "—"), "",
      T("Ad soyad") + ": " + w.name,
      T("Telefon") + ": " + w.phone,
      w.pay ? T("Ödeme") + ": " + w.pay + (w.pay === PRIVATE && w.insurer ? " (" + (insHit || w.insurer) + ")" : "") : "",
      w.first ? T("Hastaneye gelme") + ": " + w.first : "",
      w.note ? T("Not") + ": " + w.note : ""].filter(function (x, i) { return x !== "" || i === 1 || i === 6; }).join("\n");
  }
  function finish() {
    var t = document.querySelector("[data-state]"); if (t) t.textContent = booked ? T("Randevu alındı") : sent ? T("Gönderildi") : T("Hazır");
    root.classList.add("is-done");
    if (sent) try { sessionStorage.removeItem(KEY); } catch (e) { /* fine */ }
  }

  /* ---- everything on screen follows the state ---- */
  var set = function (k, v, empty) { $$('[data-sum="' + k + '"]').forEach(function (el) { el.textContent = v || empty || "—"; el.classList.toggle("is-empty", !v); }); };
  function render() {
    var w = who();
    set("dept", st.dept && st.dept.name, T("Bölüm seçilmedi")); set("dept2", st.dept && st.dept.name);
    mode();
    set("doc", docText(), T("Doktor seçilmedi")); set("doc2", st.any && !(live.on && st.time) ? T("Fark etmez") : docText());
    set("day", dayText(), T("Gün seçilmedi")); set("day2", dayText() + (dayText() && slotText() ? " · " + slotText() : ""));
    set("slot", slotText(), live.on ? T("Saat seçilmedi") : T("Zaman seçilmedi")); set("name", w.name);
    var pic = $("[data-sumpic]");
    if (pic) {
      var pd = st.doc || (st.any && live.on && st.time ? bySlug(bookable, st.time.doc) : null);
      var want = pd && pd.pic ? "doc:" + pd.slug : st.dept ? "dept:" + st.dept.slug : "none";
      if (pic.getAttribute("data-v") !== want) {
        pic.setAttribute("data-v", want);
        pic.innerHTML = pd && pd.pic ? '<img src="' + esc(BASE + (pd.thumb || pd.pic)) + '" alt="">' : icon(st.dept ? st.dept.icon : "i-calendar");
        pic.classList.toggle("has-img", !!(pd && pd.pic));
        if (!reduced() && pic.animate) pic.animate([{ transform: "scale(.7)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 460, easing: EASE });
      }
    }
    var num = $("[data-sumnum]");
    if (num) num.innerHTML = st.day instanceof Date ? "<b>" + st.day.getDate() + "</b><small>" + monShort(st.day) + "</small>" : st.day === "earliest" ? icon("i-bolt") : "—";
    var done = [!!st.dept, !!(st.doc || st.any), live.on ? !!st.time : !!(st.day && st.slot), formOk(true)], n = done.filter(Boolean).length;
    var prog = $("[data-prog]"); if (prog) prog.style.transform = "scaleX(" + (n / 4) + ")";
    var progt = $("[data-progt]"); if (progt) progt.textContent = T("{n} / 4 adım", { n: n });
    $$(".stepper li").forEach(function (li, i) {
      li.classList.toggle("is-now", i === at);
      li.classList.toggle("is-done", i < 4 ? done[i] && i !== at : at === 4);
      var b = li.querySelector("button"); b.disabled = !(i <= reach && can(i)) && i !== at;
      if (i === at) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
    $$(".ticket__rows button").forEach(function (b) { b.hidden = sent || +b.dataset.go > reach || +b.dataset.go === at; });
    /* the bar under the step */
    bar.hidden = at === 4;
    back.style.visibility = at === 0 ? "hidden" : "";
    if (!sending) next.querySelector("span").textContent = at === 3 ? (live.on ? T("Randevumu al") : T("Talebimi gönder")) : T("Devam");
    next.disabled = at < 3 ? !can(at + 1) : false;
    next.classList.toggle("is-ready", at < 3 && can(at + 1));
    mini.textContent = [st.dept && st.dept.name, st.doc ? st.doc.name : st.any ? T("Fark etmez") : "", st.day instanceof Date ? st.day.getDate() + " " + monShort(st.day) : st.day ? T("En erken") : "", slotText()]
      .filter(Boolean).join(" · ") || T("Bir bölüm seçin");
    var out = $("[data-request]"); if (out) out.textContent = text();
    var mail = $("[data-mail]"); if (mail) mail.href = "mailto:" + (S.email || "") + "?subject=" + encodeURIComponent(T("Randevu talebi") + " — " + (st.dept ? st.dept.name : "")) + "&body=" + encodeURIComponent(text());
  }

  /* ---- the last step's tools ---- */
  var copy = $("[data-copyreq]");
  if (copy) copy.addEventListener("click", function () { if (navigator.clipboard) navigator.clipboard.writeText(text()).then(function () { toast(T("Randevu özeti kopyalandı")); }); });
  var again = $("[data-restart]");
  if (again) again.addEventListener("click", function () {
    st = { dept: null, doc: null, any: false, day: null, slot: null, time: null };
    live.key = ""; live.on = null; live.slots = null; live.days = {}; ++live.load; ++live.sl;
    sent = false; idem = newKey(); T0 = Date.now(); outcome(true, "", "");
    try { sessionStorage.removeItem(KEY); } catch (e) { /* fine */ }
    form.reset(); form.elements.tc.disabled = false; $("[data-tcfield]").classList.remove("is-off"); insField.hidden = true; insCheck(); counter.textContent = "0 / 300"; find.value = "";
    $$(".field, .check", form).forEach(function (f) { f.classList.remove("is-bad", "is-ok"); var em = f.querySelector("em"); if (em) em.textContent = ""; });
    $$("[data-slot]").forEach(function (x) { x.setAttribute("aria-pressed", "false"); });
    root.classList.remove("is-done"); var t = document.querySelector("[data-state]"); if (t) t.textContent = T("Hazırlanıyor");
    reach = 0; drawDepts(); drawDocs(); drawCal();
    go(0, { force: true });
  });

  /* ---- "add to my calendar": an .ics file, read by every phone and mail app ---- */
  var ics = $("[data-ics]");
  if (ics) ics.addEventListener("click", function () {
    if (!booked) return;
    var d = booked.day, hm = booked.time.split(":"), p2 = function (n) { return ("0" + n).slice(-2); };
    var start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +hm[0], +hm[1]), end = new Date(start.getTime() + 15 * 60000);
    var stamp = function (x) { return x.getFullYear() + p2(x.getMonth() + 1) + p2(x.getDate()) + "T" + p2(x.getHours()) + p2(x.getMinutes()) + "00"; };
    var clean = function (x) { return String(x).replace(/[\\;,]/g, function (c) { return "\\" + c; }); };
    var body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Emek Hastanesi//Randevu//TR", "BEGIN:VEVENT",
      "UID:" + (booked.takip || Date.now()) + "@emekhastanesi.com", "DTSTAMP:" + stamp(new Date()), "DTSTART;TZID=Europe/Istanbul:" + stamp(start), "DTEND;TZID=Europe/Istanbul:" + stamp(end),
      "SUMMARY:" + clean(T("Randevu") + " · " + booked.doc), "LOCATION:" + clean(S.name || "Emek Hastanesi"),
      "DESCRIPTION:" + clean(booked.dept + (booked.takip ? " · " + T("Takip no") + " " + booked.takip : "") + " · " + (S.phone || "")),
      "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:" + clean(T("Randevu")), "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/calendar;charset=utf-8" }));
    a.download = "emek-randevu.ics"; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  });

  /* ---- a doctor the hospital has just taken off the site (js/live.js) ---- */
  document.addEventListener("emek:live", function (e) {
    var gone = (e.detail && e.detail.hidden) || [];
    if (!gone.length) return;
    if (st.doc && gone.indexOf(st.doc.slug) >= 0) { st.doc = null; st.any = false; if (at > 1 && !sent) go(1, { force: true }); }
    drawDocs(); render();
  });

  /* ---- start where the choice ends ---- */
  drawDepts(); drawDocs(); drawCal();
  if (st.slot) $$("[data-slot]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.dataset.slot === st.slot)); });
  /* a page coming back opens at the calendar at the latest: the hours there are live, a kept one may be gone */
  var start = !st.dept ? 0 : !(st.doc || st.any) ? 1 : 2;
  reach = start;
  steps.forEach(function (s, i) { s.hidden = i !== start; }); at = start;
  if (start === 2) loadDays();
  render();
  if (restored) setTimeout(function () { toast(T("Kaldığınız yerden devam ediyorsunuz"), "i-restart"); }, 500);
})();
