/* حقّ ابني — التطبيق. كله على الجهاز: IndexedDB للتخزين، مفيش أي طلب شبكة. */
(function () {
  "use strict";

  /* ------------------------------------------------------------------ */
  /* التخزين                                                            */
  /* ------------------------------------------------------------------ */
  const DB_NAME = "haqq-ebni";
  const DB_VER = 1;
  let db = null;

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("kv")) d.createObjectStore("kv");
        if (!d.objectStoreNames.contains("docs")) d.createObjectStore("docs", { keyPath: "id" });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function tx(store, mode) {
    return db.transaction(store, mode).objectStore(store);
  }
  function kvGet(key) {
    return new Promise((res) => {
      const r = tx("kv", "readonly").get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(undefined);
    });
  }
  function kvSet(key, val) {
    return new Promise((res) => {
      const r = tx("kv", "readwrite").put(val, key);
      r.onsuccess = () => res(true);
      r.onerror = () => res(false);
    });
  }
  function kvClear() {
    return new Promise((res) => {
      const r = tx("kv", "readwrite").clear();
      r.onsuccess = () => res(true);
    });
  }
  function docsAll() {
    return new Promise((res) => {
      const out = [];
      const r = tx("docs", "readonly").openCursor();
      r.onsuccess = () => {
        const cur = r.result;
        if (cur) {
          out.push(cur.value);
          cur.continue();
        } else res(out);
      };
      r.onerror = () => res([]);
    });
  }
  function docPut(doc) {
    return new Promise((res) => {
      const r = tx("docs", "readwrite").put(doc);
      r.onsuccess = () => res(true);
      r.onerror = () => res(false);
    });
  }
  function docDel(id) {
    return new Promise((res) => {
      const r = tx("docs", "readwrite").delete(id);
      r.onsuccess = () => res(true);
    });
  }
  function docsClear() {
    return new Promise((res) => {
      const r = tx("docs", "readwrite").clear();
      r.onsuccess = () => res(true);
    });
  }

  /* ------------------------------------------------------------------ */
  /* الحالة                                                              */
  /* ------------------------------------------------------------------ */
  const state = {
    child: { name: "", dob: "", stage: "", school: "", admin: "" },
    rights: {},
    support: [],
    complaint: {},
    demo: false,
  };
  let docs = [];
  let pendingFile = null;
  let editingId = null;
  const thumbs = new Map();

  /* ------------------------------------------------------------------ */
  /* أدوات صغيرة                                                         */
  /* ------------------------------------------------------------------ */
  const $ = (s) => document.querySelector(s);
  const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function arDate(iso) {
    if (!iso) return "";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return iso;
    return Number(m[3]) + " " + MONTHS[Number(m[2]) - 1] + " " + m[1];
  }
  function todayIso() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  function ageParts(dob) {
    if (!dob) return null;
    const b = new Date(dob + "T00:00:00");
    if (isNaN(b.getTime())) return null;
    const now = new Date();
    let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
    if (now.getDate() < b.getDate()) months -= 1;
    if (months < 0) return null;
    return { years: Math.floor(months / 12), months: months % 12 };
  }
  function yearsWord(n) {
    if (n === 1) return "سنة";
    if (n === 2) return "سنتين";
    if (n >= 3 && n <= 10) return "سنين";
    return "سنة";
  }
  function monthsWord(n) {
    if (n === 1) return "شهر";
    if (n === 2) return "شهرين";
    if (n >= 3 && n <= 10) return "شهور";
    return "شهر";
  }
  function ageText(dob) {
    const a = ageParts(dob);
    if (!a) return "";
    const y = a.years ? a.years + " " + yearsWord(a.years) : "";
    const m = a.months ? a.months + " " + monthsWord(a.months) : "";
    if (y && m) return y + " و" + m;
    return y || m;
  }
  function docType(id) {
    return DOC_TYPES.find((t) => t.id === id) || DOC_TYPES[DOC_TYPES.length - 1];
  }
  function isImage(doc) {
    if (doc.kind) return doc.kind === "image";
    return /^image\//.test(doc.mime || "");
  }
  function fileSize(n) {
    if (!n) return "";
    if (n >= 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + " ميجا";
    return Math.max(1, Math.round(n / 1024)) + " كيلوبايت";
  }
  function toast(msg, ms) {
    const t = $("#toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.hidden = true), ms || 2400);
  }
  function save() {
    clearTimeout(save._t);
    save._t = setTimeout(() => kvSet("state", state), 120);
  }
  function thumbFor(doc) {
    if (thumbs.has(doc.id)) return thumbs.get(doc.id);
    if (!doc.blob) return "";
    const url = URL.createObjectURL(doc.blob);
    thumbs.set(doc.id, url);
    return url;
  }

  /* ------------------------------------------------------------------ */
  /* تصغير صور الأوراق                                                   */
  /* ------------------------------------------------------------------ */
  // أطول ضلع في الصورة المحفوظة. 2000 بكسل معناها إن ورقة A4 المطبوعة
  // بتطلع حوالي 240 نقطة/بوصة، فالنص في تقرير مصوّر يفضل مقروء.
  const MAX_SIDE = 2000;
  const JPEG_Q = 0.82;

  async function decodeImage(file) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (e) {
      /* نجرب من غير الخيارات */
    }
    try {
      return await createImageBitmap(file);
    } catch (e) {
      /* نجرب عن طريق عنصر صورة */
    }
    return await new Promise((res, rej) => {
      const u = URL.createObjectURL(file);
      const i = new Image();
      i.onload = () => {
        URL.revokeObjectURL(u);
        res(i);
      };
      i.onerror = () => {
        URL.revokeObjectURL(u);
        rej(new Error("decode failed"));
      };
      i.src = u;
    });
  }

  // بيرجع {blob, w, h, shrunk} — ولو الصورة صغيرة أصلًا بيسيبها زي ما هي
  async function compressImage(file) {
    let src = null;
    try {
      src = await decodeImage(file);
    } catch (e) {
      return null;
    }
    const w0 = src.width || src.naturalWidth || 0;
    const h0 = src.height || src.naturalHeight || 0;
    if (!w0 || !h0) return null;
    const r = Math.min(1, MAX_SIDE / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * r));
    const h = Math.max(1, Math.round(h0 * r));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, w, h);
    if (src.close) src.close();
    const blob = await new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", JPEG_Q));
    if (!blob) return null;
    if (r === 1 && blob.size >= file.size) return { blob: file, w: w0, h: h0, shrunk: false };
    return { blob: blob, w: w, h: h, shrunk: true };
  }

  /* ------------------------------------------------------------------ */
  /* الرسم                                                               */
  /* ------------------------------------------------------------------ */
  const TABS = ["child", "summary", "rights", "complaint"];
  function currentTab() {
    const h = (location.hash || "").replace("#", "");
    return TABS.includes(h) ? h : "child";
  }
  function go(tab) {
    location.hash = tab;
  }
  function render() {
    const tab = currentTab();
    document.querySelectorAll(".tab").forEach((b) => {
      if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
    renderBanner();
    const view = $("#view");
    if (tab === "child") view.innerHTML = viewChild();
    else if (tab === "summary") view.innerHTML = viewSummary();
    else if (tab === "rights") view.innerHTML = viewRights();
    else view.innerHTML = viewComplaint();
    window.scrollTo(0, 0);
  }
  function renderBanner() {
    const b = $("#banner");
    if (!state.demo) {
      b.hidden = true;
      return;
    }
    b.hidden = false;
    b.innerHTML =
      '<div class="bannerbody">ده ملف تجريبي لطفل وهمي، عشان تشوف التطبيق شغال. امسحه قبل ما تحط بيانات حقيقية.</div>' +
      '<button type="button" data-action="clear-demo">امسحه</button>';
  }

  /* ---------------- ملف الطفل ---------------- */
  function viewChild() {
    const c = state.child;
    const age = ageText(c.dob);
    const stageOpts = ['<option value="">اختار المرحلة</option>']
      .concat(STAGES.map((s) => `<option value="${esc(s)}"${c.stage === s ? " selected" : ""}>${esc(s)}</option>`))
      .join("");

    const list = docs.length
      ? docs.map((d, i) => docCard(d, i)).join("")
      : '<div class="empty">لسه مفيش أوراق. ابدأ بصورة شهادة الميلاد أو التقرير الطبي.</div>';

    const imgCount = docs.filter(isImage).length;
    const pdfCount = docs.length - imgCount;

    return `
<section class="card">
  <div class="card-note" role="note"><strong>قبل ما تضيف أوراق حقيقية:</strong> لو الجهاز مشترك أو الموبايل بيستخدمه غيرك، خلي بالك إنهم يقدروا يفتحوا الملف. ملف PDF اللي بتنزّله نسخة بتفضل عند أي حد تبعتهاله. مسح الملف من التطبيق مش بيمسح ملفات PDF اللي اتصدّرت أو اتشاركت.</div>
  <h2>بيانات الطفل</h2>
  <label class="field"><span>اسم الطفل</span>
    <input type="text" data-field="child.name" value="${esc(c.name)}" placeholder="اكتب اسم الطفل زي ما هو في شهادة الميلاد">
  </label>
  <div class="fieldrow">
    <label class="field"><span>تاريخ الميلاد</span>
      <input type="date" data-field="child.dob" value="${esc(c.dob)}">
    </label>
    <label class="field"><span>المرحلة الدراسية</span>
      <select data-field="child.stage">${stageOpts}</select>
    </label>
  </div>
  <div class="fieldrow">
    <label class="field"><span>المدرسة (اختياري)</span>
      <input type="text" data-field="child.school" value="${esc(c.school)}">
    </label>
    <label class="field"><span>الإدارة التعليمية (اختياري)</span>
      <input type="text" data-field="child.admin" value="${esc(c.admin)}">
    </label>
  </div>
  ${age ? `<p class="hint">السن دلوقتي: <b>${esc(age)}</b></p>` : ""}
</section>

<section class="card">
  <h2>أوراق الطفل <span class="count">${docs.length ? docs.length + " ورقات" : "فاضي"}</span></h2>
  <p class="hint">صوّر كل ورقة عندك. وكل ورقة اكتب فيها سطر: الورقة دي بتقول إيه؟ السطر ده هو اللي هيدخل في الملخص.</p>
  <div class="btnrow">
    <button class="btn primary" type="button" data-action="add-camera">صوّر ورقة</button>
    <button class="btn" type="button" data-action="add-file">اختار صورة</button>
  </div>
  <ul class="doclist">${list}</ul>
  ${
    docs.length
      ? `<div class="btnrow">
          <button class="btn small" type="button" data-action="auto-order">رتّب الأوراق أوتوماتيك</button>
        </div>`
      : ""
  }
</section>

<section class="card">
  <h2>ملف PDF واحد</h2>
  <p class="hint">بنجمع أوراق الطفل كلها في ملف واحد بالترتيب: الملخص في الأول، وبعده غلاف بمحتويات الملف، وصفحة فاصلة قبل كل ورقة، وبعدها الورقة نفسها. الصور والورق اللي جاي PDF الاتنين بيدخلوا في نفس الملف.</p>
  <button class="btn primary wide" type="button" data-action="build-pdf" ${docs.length ? "" : "disabled"}>
    نزّل ملف PDF واحد${docs.length ? " (" + docs.length + " ورقات)" : ""}
  </button>
  ${
    pdfCount
      ? `<div class="card-note">${pdfCount} ورقة جاية PDF: بتتدمج في الملف زي ما هي، من غير ما تتحول لصورة، فالنص بتاعها بيفضل قابل للبحث والنسخ. لو ورقة مقفولة بكلمة سر، التطبيق هيقولك إنها ما دخلتش الملف.</div>`
      : ""
  }
  <p class="hint small">الملف بيتعمل على جهازك، والبيانات بتتخزن في بروفايل المتصفح ده بس ومش بتترفع لأي سيرفر.</p>
</section>

<section class="card">
  <h2>عايز تجرب؟</h2>
  <p class="hint">نقدر نحمّل ملف تجريبي لطفل وهمي عشان تشوف شكل الملف والملخص.</p>
  <div class="btnrow">
    <button class="btn small" type="button" data-action="load-demo">حمّل ملف تجريبي</button>
    <button class="btn small danger" type="button" data-action="wipe">امسح كل حاجة من الجهاز</button>
  </div>
</section>`;
  }

  function docCard(d, i) {
    const t = docType(d.type);
    const url = thumbFor(d);
    const thumb = isImage(d)
      ? `<img class="thumb" src="${url}" alt="">`
      : '<div class="thumb pdf">PDF</div>';
    const meta = [d.source, arDate(d.date), fileSize(d.bytes)].filter(Boolean).join(" · ");
    return `<li class="doc">
  ${thumb}
  <div class="docbody">
    <div class="doctype">${esc(t.label)}${isImage(d) ? "" : '<span class="badge">PDF</span>'}</div>
    <div class="docmeta">${esc(meta) || "من غير جهة أو تاريخ"}</div>
    ${d.note ? `<p class="docnote">${esc(d.note)}</p>` : '<p class="docnote" style="color:#a32218">مفيش سطر بيقول الورقة بتقول إيه — دوس تعديل.</p>'}
  </div>
  <div class="docops">
    <button type="button" class="order" data-action="doc-up" data-id="${d.id}" ${i === 0 ? "disabled" : ""}>▲ فوق</button>
    <button type="button" class="order" data-action="doc-down" data-id="${d.id}" ${i === docs.length - 1 ? "disabled" : ""}>▼ تحت</button>
    <button type="button" data-action="doc-edit" data-id="${d.id}">تعديل</button>
    ${isImage(d) ? "" : `<a class="btn small ghost" style="min-height:34px;padding:6px 9px" href="${url}" download="${esc(d.name || "ورقة")}">تنزيل</a>`}
    <button type="button" data-action="doc-del" data-id="${d.id}">مسح</button>
  </div>
</li>`;
  }

  /* ---------------- الملخص ---------------- */
  function summaryParts() {
    const c = state.child;
    const withNotes = docs.filter((d) => (d.note || "").trim());
    const support = LEGAL.support.filter((s) => state.support.includes(s.id));
    return { c, withNotes, support };
  }

  function summaryHtml() {
    const { c, withNotes, support } = summaryParts();
    const rows = [
      ["الاسم", c.name || "—"],
      ["تاريخ الميلاد", arDate(c.dob) || "—"],
      ["السن", ageText(c.dob) || "—"],
      ["المرحلة الدراسية", c.stage || "—"],
      ["المدرسة", c.school || "—"],
      ["الإدارة التعليمية", c.admin || "—"],
    ];
    const notes = withNotes.length
      ? `<ul>${withNotes
          .map(
            (d) =>
              `<li><b>بحسب ما ورد في «${esc(docType(d.type).label)}»${
                d.source ? " — " + esc(d.source) : ""
              }${d.date ? " — " + esc(arDate(d.date)) : ""}:</b> ${esc(d.note)}</li>`
          )
          .join("")}</ul>`
      : `<p>لسه مفيش ورق مكتوب فيه إيه اللي بيقوله. ارجع لملف الطفل واكتب سطر لكل ورقة.</p>`;
    const rest = docs.length - withNotes.length;
    const sup = support.length
      ? `<ul>${support.map((s) => `<li>${esc(s.label)} <span class="note-small">(${esc(s.ref)})</span></li>`).join("")}</ul>`
      : `<p>لسه مختارتش الدعم المطلوب. اختاره من تحت.</p>`;

    return `
<h3>ملخص عن الطفل ${esc(c.name || "—")}</h3>
<p class="pmeta">اتجهّز بتاريخ ${arDate(todayIso())} — للعرض على المدرسة أو الجهة التعليمية</p>
<h4>بيانات الطفل</h4>
<table>${rows.map((r) => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join("")}</table>
<h4>اللي في الأوراق (بكلام الأسرة، ومنسوب لكل ورقة)</h4>
${notes}
${rest > 0 ? `<p class="note-small">وفيه ${rest} ورق تانية مرفقة في ملف الأوراق.</p>` : ""}
<h4>الدعم المطلوب</h4>
${sup}
<h4>ملاحظة</h4>
<p class="note-small">الملخص ده بيعيد صياغة اللي في أوراق الأسرة بالكلام السهل. مش تشخيص ولا تقييم طبي، ومش بيحدد نوع الإعاقة ولا درجتها، ومش بديل عن التقرير الأصلي. الأوراق الأصلية صورها مرفقة في ملف الـ PDF.</p>
<p class="foot">اتعمل بتطبيق «حقّ ابني» على جهاز الأسرة. البيانات مش مرفوعة على أي سيرفر.</p>`;
  }

  function summaryText() {
    const { c, withNotes, support } = summaryParts();
    const L = [];
    L.push("ملخص عن الطفل " + (c.name || "—"));
    L.push("اتجهّز بتاريخ " + arDate(todayIso()));
    L.push("");
    L.push("بيانات الطفل:");
    L.push("الاسم: " + (c.name || "—"));
    L.push("تاريخ الميلاد: " + (arDate(c.dob) || "—"));
    L.push("السن: " + (ageText(c.dob) || "—"));
    L.push("المرحلة الدراسية: " + (c.stage || "—"));
    if (c.school) L.push("المدرسة: " + c.school);
    if (c.admin) L.push("الإدارة التعليمية: " + c.admin);
    L.push("");
    L.push("اللي في الأوراق:");
    if (withNotes.length) {
      withNotes.forEach((d) => {
        L.push(
          "- بحسب ما ورد في «" +
            docType(d.type).label +
            "»" +
            (d.source ? " — " + d.source : "") +
            (d.date ? " — " + arDate(d.date) : "") +
            ": " +
            d.note
        );
      });
    } else L.push("- لسه مفيش ورق مكتوب فيه ملخص.");
    L.push("");
    L.push("الدعم المطلوب:");
    if (support.length) support.forEach((s) => L.push("- " + s.label + " (" + s.ref + ")"));
    else L.push("- لسه مختارش.");
    L.push("");
    L.push("ملاحظة: الملخص ده بيعيد صياغة اللي في أوراق الأسرة. مش تشخيص ولا تقييم طبي.");
    return L.join("\n");
  }

  function viewSummary() {
    const { c, withNotes, support } = summaryParts();
    const missing = [];
    if (!c.name) missing.push("اسم الطفل");
    if (!c.dob) missing.push("تاريخ الميلاد");
    if (!c.stage) missing.push("المرحلة الدراسية");
    if (!withNotes.length) missing.push("سطر لكل ورقة بيقول بتقول إيه");

    const chips = LEGAL.support
      .map(
        (s) =>
          `<button class="chipbtn" type="button" data-action="toggle-support" data-id="${s.id}" aria-pressed="${
            state.support.includes(s.id) ? "true" : "false"
          }">${esc(s.label)}</button>`
      )
      .join("");

    return `
<section class="card">
  <h2>ملخص في صفحة واحدة</h2>
  <p class="hint">الصفحة دي بتتلخص من بيانات الطفل ومن السطور اللي كتبتها عن كل ورقة. بتعرضها على المدرسة، وبتوضح إنت عايز إيه.</p>
  ${
    missing.length
      ? `<div class="card-note">ناقص: ${esc(missing.join("، "))}. تقدر تعمل الملخص دلوقتي، بس هيطلع فيه فراغات.</div>`
      : ""
  }
</section>

<section class="card">
  <h2>الدعم اللي بتطلبه <span class="count">${support.length} مختار</span></h2>
  <p class="hint">اختار اللي محتاجه فعلًا. كل بند مكتوب جنبه رقم المادة اللي بتدعمه.</p>
  <div class="chips">${chips}</div>
</section>

<section class="card">
  <h2>شكل الملخص</h2>
  <div class="paperwrap"><div class="paper">${summaryHtml()}</div></div>
  <div class="btnrow">
    <button class="btn primary" type="button" data-action="print-summary">طباعة أو حفظ PDF</button>
    <button class="btn" type="button" data-action="copy-summary">نسخ النص</button>
  </div>
  <p class="hint small">«طباعة أو حفظ PDF» بتفتح شاشة الطباعة، وتختار منها «حفظ كـ PDF». والملخص ده موجود كمان في أول ملف الـ PDF الواحد اللي بتعمله من «ملف الطفل».</p>
</section>`;
  }

  /* ---------------- الحقوق ---------------- */
  function viewRights() {
    const done = LEGAL.rights.filter((r) => state.rights[r.id]).length;
    const items = LEGAL.rights
      .map(
        (r, i) => `<details class="card right" data-done="${state.rights[r.id] ? "true" : "false"}">
  <summary data-action="toggle-right" data-id="${r.id}">
    <span class="rnum">${i + 1}</span>
    <span class="rtitle">${esc(r.title)}</span>
    <span class="rflag">✓</span>
  </summary>
  <div class="rbody">
    <p>${esc(r.plain)}</p>
    <div><span class="ref">${esc(r.ref)}</span></div>
    <div class="when"><b>امتى تطالب بيه:</b> ${esc(r.when)}</div>
  </div>
</details>`
      )
      .join("");

    return `
<section class="card">
  <h2>حقوق طفلك في المدرسة <span class="count">${done} من ${LEGAL.rights.length}</span></h2>
  <p class="hint">${esc(LEGAL.intro)}</p>
  <p class="hint small">دوس على أي حق عشان تقرا التفاصيل. وعلّم عليه لما تكون طلبت/عملت اللي فيه.</p>
</section>
${items}
<section class="card">
  <h2>المصادر</h2>
  <p class="hint small">آخر مراجعة للنصوص: ${esc(LEGAL.reviewed)}.</p>
  <ul class="srclist">
    ${LEGAL.sources
      .map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`)
      .join("")}
  </ul>
  <div class="card-note">${esc(LEGAL.decreeNote)}</div>
  <div class="card-note">${esc(LEGAL.disclaimer)}</div>
</section>`;
  }

  /* ---------------- الشكوى ---------------- */
  function complaintData() {
    const c = state.complaint || {};
    return {
      school: c.school || state.child.school || "",
      admin: c.admin || state.child.admin || "",
      directorate: c.directorate || "",
      date: c.date || "",
      what: c.what || "",
      want: c.want || "",
      guardian: c.guardian || "",
      phone: c.phone || "",
      address: c.address || "",
    };
  }

  function letterHtml() {
    const d = complaintData();
    const c = state.child;
    const support = LEGAL.support.filter((s) => state.support.includes(s.id));
    const atts = docs.map(
      (x) =>
        docType(x.type).label + (x.source ? " من " + x.source : "") + (x.date ? " بتاريخ " + arDate(x.date) : "")
    );

    return `<div class="ltr">
<p><b>إلى:</b> السيد الأستاذ/ مدير الإدارة التعليمية${d.admin ? " بـ" + esc(d.admin) : ""}</p>
<p><b>نسخة إلى:</b> السيد/ مدير المديرية التعليمية${d.directorate ? " بـ" + esc(d.directorate) : ""} — الإدارة المركزية لشئون التربية الخاصة بوزارة التربية والتعليم — المجلس القومي للأشخاص ذوي الإعاقة.</p>
<p><b>الموضوع:</b> طلب قبول الطفل/ـة ${esc(c.name || "………")} بمدرسة ${esc(d.school || "………")} وإلحاقه بنظام الدمج التعليمي</p>
<p>تحية طيبة وبعد،</p>
<p>أنا ${esc(d.guardian || "………")}، ولي أمر الطفل/ـة ${esc(c.name || "………")}${
      c.dob ? " المولود/ة في " + esc(arDate(c.dob)) : ""
    }، ${c.stage ? "المقيد/ة حاليًا في " + esc(c.stage) : ""}. أتقدم لسيادتكم بطلب قبول الطفل/ـة بمدرسة ${esc(
      d.school || "………"
    )}${d.date ? "، بعد رفض/تعطيل قبوله بتاريخ " + esc(arDate(d.date)) : ""}، وذلك استنادًا إلى:</p>
<ol>
  <li>المادة (10) من قانون حقوق الأشخاص ذوي الإعاقة رقم 10 لسنة 2018، التي تُلزم الجهات المعنية باتخاذ التدابير اللازمة لحصول الأشخاص ذوي الإعاقة على تعليم دامج في المدارس والفصول القريبة من محل إقامتهم.</li>
  <li>المادة (11) من القانون نفسه، التي تحظر حرمان أي شخص ذي إعاقة من التعليم أو رفض قبوله بالمؤسسات التعليمية بسبب الإعاقة، وتوجب إنذار المؤسسة بإزالة أسباب المخالفة خلال خمسة عشر يومًا، ثم إيقاف الترخيص لمدة لا تجاوز ستة أشهر، ثم إلغاء الترخيص في حالة استمرار المخالفة.</li>
  <li>المادة (12) من القانون، التي تنص على ألا تقل نسبة قبول ذوي الإعاقة عن 5% من المقبولين.</li>
  <li>المادة (1) من القرار الوزاري رقم 252 لسنة 2017، التي تقرر تطبيق نظام الدمج في مدارس التعليم العام الحكومية والخاصة ومدارس الفرصة الثانية والمدارس الرسمية للغات، وأن من حق الطالب أن يُدمج بأقرب مدرسة لمحل إقامته، وأن الإلحاق بمدارس التربية الخاصة أو مدارس الدمج يتم وفقًا لاختيار ولي الأمر.</li>
  <li>المادة (8) من القرار الوزاري رقم 252 لسنة 2017، بشأن مواعيد التقديم لنظام الدمج التعليمي.</li>
</ol>
${
  d.what
    ? `<p><b>بيان الواقعة:</b> ${esc(d.what)}</p>`
    : ""
}
${
  support.length
    ? `<p><b>الدعم المطلوب للطفل/ـة:</b> ${support.map((s) => esc(s.label)).join(" — ")}.</p>`
    : ""
}
${
  d.want
    ? `<p><b>الطلب:</b> ${esc(d.want)}</p>`
    : `<p><b>الطلب:</b> قبول ملف الطفل/ـة واتخاذ إجراءات إلحاقه/ا بنظام الدمج التعليمي بالمدرسة.</p>`
}
<p>لذلك أرجو من سيادتكم:</p>
<ol>
  <li>قبول ملف الطفل/ـة واتخاذ إجراءات إلحاقه/ا بنظام الدمج التعليمي.</li>
  <li>إفادتي كتابةً بالنتيجة، وبسبب أي رفض إن وُجد، خلال خمسة عشر يومًا من تاريخ هذا الطلب.</li>
  <li>وفي حالة عدم الاستجابة، إعمال أحكام المادة (11) من القانون رقم 10 لسنة 2018.</li>
</ol>
<p><b>المرفقات:</b> ${atts.length ? esc(atts.join(" — ")) : "صور الأوراق الرسمية للطفل/ـة"}.</p>
<p>وتفضلوا بقبول فائق الاحترام.</p>
<p class="sig">الاسم: ${esc(d.guardian || "………")}<br>
رقم الموبايل: ${esc(d.phone || "………")}<br>
العنوان: ${esc(d.address || "………")}<br>
التوقيع: ……………………<br>
التاريخ: ${arDate(todayIso())}</p>
</div>`;
  }

  function letterText() {
    const tmp = document.createElement("div");
    tmp.innerHTML = letterHtml();
    return tmp.textContent.replace(/\n{3,}/g, "\n\n").trim();
  }

  function viewComplaint() {
    const d = complaintData();
    return `
<section class="card">
  <h2>خطاب شكوى جاهز</h2>
  <p class="hint">املا البيانات، والخطاب بيتكتب لوحده بالصيغة الرسمية وبالمواد القانونية. تطبعه وتقدمه بالإدارة التعليمية، وتاخد نسخة برقم وارد.</p>
</section>

<section class="card">
  <h2>بيانات الخطاب</h2>
  <label class="field"><span>المدرسة اللي رفضت أو قصّرت</span>
    <input type="text" data-field="complaint.school" value="${esc(d.school)}">
  </label>
  <div class="fieldrow">
    <label class="field"><span>الإدارة التعليمية</span>
      <input type="text" data-field="complaint.admin" value="${esc(d.admin)}">
    </label>
    <label class="field"><span>المديرية التعليمية</span>
      <input type="text" data-field="complaint.directorate" value="${esc(d.directorate)}" placeholder="مثال: مديرية التربية والتعليم بالبحيرة">
    </label>
  </div>
  <label class="field"><span>تاريخ الواقعة</span>
    <input type="date" data-field="complaint.date" value="${esc(d.date)}">
  </label>
  <label class="field"><span>اللي حصل بالظبط</span>
    <textarea data-field="complaint.what" placeholder="مثال: رحت أسجل الطفل في الصف التالت الابتدائي يوم ٢٠ سبتمبر، وقالوا مفيش أماكن دمج، وطلبوا إعادة كشف طبي في مركز خاص على حسابنا.">${esc(d.what)}</textarea>
  </label>
  <label class="field"><span>إنت عايز إيه</span>
    <textarea data-field="complaint.want" placeholder="مثال: قبول الملف وتسجيل الطفل في نفس المدرسة، وإحالته لغرفة المصادر، وتوفير مرافق تربوي حسب التقرير الطبي.">${esc(d.want)}</textarea>
  </label>
  <label class="field"><span>اسم ولي الأمر</span>
    <input type="text" data-field="complaint.guardian" value="${esc(d.guardian)}">
  </label>
  <div class="fieldrow">
    <label class="field"><span>رقم الموبايل</span>
      <input type="tel" data-field="complaint.phone" value="${esc(d.phone)}">
    </label>
    <label class="field"><span>العنوان</span>
      <input type="text" data-field="complaint.address" value="${esc(d.address)}">
    </label>
  </div>
</section>

<section class="card">
  <h2>الخطاب</h2>
  <div class="paperwrap"><div class="paper">${letterHtml()}</div></div>
  <div class="btnrow">
    <button class="btn primary" type="button" data-action="print-letter">طباعة أو حفظ PDF</button>
    <button class="btn" type="button" data-action="copy-letter">نسخ النص</button>
  </div>
</section>

<section class="card">
  <h2>بعد ما تبعت الخطاب</h2>
  <ol class="hint" style="padding-inline-start:18px">
    <li>قدّمه بالإدارة التعليمية بقلم الوارد، وخد صورة مختومة برقم الوارد.</li>
    <li>ابعته كمان نسخة على المديرية التعليمية بالإيميل أو بالفاكس إن كان متاح.</li>
    <li>لو مردوش في 15 يوم، اتصل بالمجلس القومي للأشخاص ذوي الإعاقة على <b>16736</b> أو قدّم شكوى من بوابة الشكاوى على موقعه.</li>
    <li>احتفظ بنسخة من كل حاجة: الخطاب، رقم الوارد، الرد، والتقارير.</li>
  </ol>
  <div class="card-note">الخطاب ده مسودة مبنية على نصوص القانون. لو الموضوع كبير أو فيه ضرر على الطفل، راجعه مع محامي قبل ما تبعته.</div>
</section>`;
  }

  /* ------------------------------------------------------------------ */
  /* المودالات                                                            */
  /* ------------------------------------------------------------------ */
  function openModal(title, body, foot) {
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = body;
    $("#modalFoot").innerHTML = foot || "";
    $("#modal").hidden = false;
  }
  function closeModal() {
    $("#modal").hidden = true;
    $("#modalBody").innerHTML = "";
    $("#modalFoot").innerHTML = "";
    pendingFile = null;
    editingId = null;
  }

  function aboutModal() {
    openModal(
      "بيانات طفلك على جهازك بس",
      `<p>التطبيق بيخزّن البيانات في IndexedDB جوه بروفايل المتصفح ده بس، ومش بيرفعها لأي سيرفر. مفيش قفل أو تشفير جوه التطبيق.</p>
       <p style="margin-top:10px">خلي بالك:</p>
       <ul style="margin:6px 0 0;padding-inline-start:18px">
         <li>أي حد عنده وصول للجهاز أو لبروفايل المتصفح، أو تبعتله ملف PDF، يقدر يشوف البيانات.</li>
         <li>لو مسحت بيانات المتصفح أو غيّرت الموبايل، البيانات اللي في التطبيق تروح. ملفات PDF اللي اتصدّرت أو اتشاركت مش بتتمسح مع ملف التطبيق.</li>
         <li>التطبيق مش بيسأل عن نوع الإعاقة ولا درجتها، ومش بيعمل تشخيص.</li>
       </ul>`,
      '<button class="btn primary" type="button" data-action="close-modal">تمام</button>'
    );
  }

  function docModal() {
    const isEdit = !!editingId;
    const doc = isEdit ? docs.find((d) => d.id === editingId) : null;
    const type = doc ? doc.type : "medical";
    const opts = DOC_TYPES.map(
      (t) => `<option value="${t.id}"${t.id === type ? " selected" : ""}>${esc(t.label)}</option>`
    ).join("");
    const preview = doc && isImage(doc) ? `<img src="${thumbFor(doc)}" alt="" style="width:100%;border-radius:12px;border:1px solid #dde5e0">` : "";
    const pdfWarn =
      doc && !isImage(doc)
        ? `<div class="card-note">الورقة دي PDF. هتتحفظ زي ما هي، وهتتدمج في ملف الـ PDF الواحد كصفحاتها الأصلية.</div>`
        : "";

    openModal(
      isEdit ? "تعديل الورقة" : "ورقة جديدة",
      `${preview}${pdfWarn}
      <label class="field" style="margin-top:12px"><span>نوع الورقة</span>
        <select id="dType">${opts}</select>
      </label>
      <label class="field"><span>الجهة اللي طلّعتها</span>
        <input type="text" id="dSource" value="${esc(doc ? doc.source : "")}" placeholder="مثال: مستشفى دمنهور العام">
      </label>
      <label class="field"><span>تاريخ الورقة</span>
        <input type="date" id="dDate" value="${esc(doc ? doc.date : "")}">
      </label>
      <label class="field"><span>الورقة بتقول إيه؟ (بكلامك إنت)</span>
        <textarea id="dNote" placeholder="مثال: التقرير بيوصي بغرفة مصادر ومرافق تربوي، وبيطلب تكييف ورقة الامتحان.">${esc(doc ? doc.note : "")}</textarea>
      </label>
      <p class="hint small">اكتب اللي الورقة بتقوله بالكلام السهل. متكتبش تشخيص من عندك — انقل اللي مكتوب فيها.</p>`,
      `<button class="btn" type="button" data-action="close-modal">إلغاء</button>
       <button class="btn primary" type="button" data-action="save-doc">${isEdit ? "احفظ التعديل" : "احفظ الورقة"}</button>`
    );
  }

  /* ------------------------------------------------------------------ */
  /* عمليات الأوراق                                                       */
  /* ------------------------------------------------------------------ */
  function pickFile(camera) {
    const input = camera ? $("#fileCamera") : $("#filePick");
    input.value = "";
    input.click();
  }

  async function onFileChosen(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
    const isImg = /^image\//.test(file.type);
    if (!isPdf && !isImg) {
      toast("الملف لازم يكون صورة أو PDF");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      toast("الملف كبير أوي (أكبر من 25 ميجا)");
      return;
    }
    let blob = file;
    let mime = file.type || (isPdf ? "application/pdf" : "image/jpeg");
    let w = 0;
    let h = 0;
    if (isImg) {
      toast("بنجهّز الصورة…", 1400);
      const small = await compressImage(file);
      if (small) {
        blob = small.blob;
        w = small.w;
        h = small.h;
      }
      mime = "image/jpeg";
      if (small && small.shrunk) {
        toast("الصورة اتصغّرت من " + fileSize(file.size) + " لـ " + fileSize(blob.size), 3200);
      }
    }
    const doc = {
      id: "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      order: docs.length ? Math.max.apply(null, docs.map((d) => d.order)) + 1 : 1,
      type: "medical",
      source: "",
      date: todayIso(),
      note: "",
      name: file.name,
      mime: mime,
      kind: isPdf ? "pdf" : "image",
      w: w,
      h: h,
      bytes: blob.size,
      blob: blob,
    };
    pendingFile = doc;
    editingId = null;
    docModalFor(doc);
  }

  function docModalFor(doc) {
    // نفس مودال التعديل بس على ورق جديد لسه مش متحفظ
    const opts = DOC_TYPES.map(
      (t) => `<option value="${t.id}"${t.id === doc.type ? " selected" : ""}>${esc(t.label)}</option>`
    ).join("");
    const preview = isImage(doc)
      ? `<img src="${URL.createObjectURL(doc.blob)}" alt="" style="width:100%;border-radius:12px;border:1px solid #dde5e0">`
      : `<div class="card-note">الورقة دي PDF. هتتحفظ زي ما هي، وهتتدمج في ملف الـ PDF الواحد كصفحاتها الأصلية.</div>`;
    openModal(
      "ورقة جديدة",
      `${preview}
      <label class="field" style="margin-top:12px"><span>نوع الورقة</span>
        <select id="dType">${opts}</select>
      </label>
      <label class="field"><span>الجهة اللي طلّعتها</span>
        <input type="text" id="dSource" placeholder="مثال: مستشفى دمنهور العام">
      </label>
      <label class="field"><span>تاريخ الورقة</span>
        <input type="date" id="dDate" value="${esc(doc.date)}">
      </label>
      <label class="field"><span>الورقة بتقول إيه؟ (بكلامك إنت)</span>
        <textarea id="dNote" placeholder="مثال: التقرير بيوصي بغرفة مصادر ومرافق تربوي، وبيطلب تكييف ورقة الامتحان."></textarea>
      </label>
      <p class="hint small">اكتب اللي الورقة بتقوله بالكلام السهل. متكتبش تشخيص من عندك — انقل اللي مكتوب فيها.</p>`,
      `<button class="btn" type="button" data-action="close-modal">إلغاء</button>
       <button class="btn primary" type="button" data-action="save-doc">احفظ الورقة</button>`
    );
  }

  async function saveDoc() {
    const type = $("#dType").value;
    const source = $("#dSource").value.trim();
    const date = $("#dDate").value;
    const note = $("#dNote").value.trim();

    if (editingId) {
      const doc = docs.find((d) => d.id === editingId);
      doc.type = type;
      doc.source = source;
      doc.date = date;
      doc.note = note;
      await docPut(doc);
    } else if (pendingFile) {
      const doc = pendingFile;
      doc.type = type;
      doc.source = source;
      doc.date = date;
      doc.note = note;
      await docPut(doc);
      docs.push(doc);
    }
    closeModal();
    await reloadDocs();
    render();
    toast("تم الحفظ");
  }

  async function reloadDocs() {
    docs = (await docsAll()).sort((a, b) => a.order - b.order);
  }

  async function autoOrder() {
    docs.sort((a, b) => {
      const ta = docType(a.type).order;
      const tb = docType(b.type).order;
      if (ta !== tb) return ta - tb;
      return String(a.date || "").localeCompare(String(b.date || ""));
    });
    for (let i = 0; i < docs.length; i++) {
      docs[i].order = i + 1;
      await docPut(docs[i]);
    }
    await reloadDocs();
    render();
    toast("الأوراق اترتبت");
  }

  async function moveDoc(id, dir) {
    const i = docs.findIndex((d) => d.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= docs.length) return;
    const a = docs[i];
    const b = docs[j];
    const t = a.order;
    a.order = b.order;
    b.order = t;
    await docPut(a);
    await docPut(b);
    await reloadDocs();
    render();
  }

  async function deleteDoc(id) {
    if (!confirm("تمسح الورقة دي من التطبيق؟")) return;
    await docDel(id);
    if (thumbs.has(id)) {
      URL.revokeObjectURL(thumbs.get(id));
      thumbs.delete(id);
    }
    await reloadDocs();
    render();
    toast("اتمسحت");
  }

  /* ------------------------------------------------------------------ */
  /* ملف PDF                                                             */
  /* ------------------------------------------------------------------ */
  function unmergedModal(list) {
    const lines = list
      .map(
        (u) =>
          `<li><b>${esc(u.label)}</b> — ${
            u.reason === "encrypted"
              ? "الملف مقفول بكلمة سر، فمقدرناش ندمجه"
              : "الملف مش مقروء عندنا، فمقدرناش ندمجه"
          }</li>`
      )
      .join("");
    openModal(
      "أوراق ما دخلتش الملف",
      `<p>الأوراق دي محفوظة في التطبيق، لكن ما قدرناش ندمجها في ملف الـ PDF الواحد:</p>
       <ul style="margin:10px 0 0;padding-inline-start:18px">${lines}</ul>
       <p style="margin-top:12px">تقدر تنزّل كل واحدة لوحدها من الكارت بتاعها وتحتفظ بيها مع الملف المطبوع. ولو الملف مقفول بكلمة سر، افتحه على الكمبيوتر واطبعه PDF من غير حماية، وبعدين ارفعه تاني.</p>`,
      '<button class="btn primary" type="button" data-action="close-modal">تمام</button>'
    );
  }

  async function buildPdf() {
    if (!state.child.name) {
      toast("اكتب اسم الطفل الأول");
      go("child");
      return;
    }
    if (!docs.length) {
      toast("محتاج ورقة واحدة على الأقل");
      return;
    }
    const btn = document.querySelector('[data-action="build-pdf"]');
    const label = "نزّل ملف PDF واحد (" + docs.length + " ورقات)";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "بنجهّز الملف…";
    }
    try {
      const c = state.child;
      const childRows = [
        ["تاريخ الميلاد", arDate(c.dob) || "—"],
        ["السن", ageText(c.dob) || "—"],
        ["المرحلة الدراسية", c.stage || "—"],
        ["المدرسة", c.school || "—"],
        ["الإدارة التعليمية", c.admin || "—"],
      ];
      const withNotes = docs.filter((d) => (d.note || "").trim());
      const support = LEGAL.support.filter((s) => state.support.includes(s.id));
      const data = {
        childName: c.name,
        rows: childRows.concat([
          ["تاريخ تجهيز الملف", arDate(todayIso())],
          ["عدد الأوراق", String(docs.length)],
        ]),
        summary: {
          childName: c.name,
          preparedOn: arDate(todayIso()),
          rows: childRows,
          notes: withNotes.map((d) => ({
            label: docType(d.type).label,
            source: d.source,
            date: arDate(d.date),
            note: d.note,
          })),
          support: support.map((s) => ({ label: s.label, ref: s.ref })),
        },
      };
      const payload = docs.map((d) => ({
        kind: isImage(d) ? "image" : "pdf",
        typeLabel: docType(d.type).label,
        source: d.source,
        dateText: arDate(d.date),
        note: d.note,
        blob: d.blob,
      }));
      const out = await PB.buildBundle(data, payload, (i, n) => {
        if (btn) btn.textContent = "بنجهّز الورقة " + (i + 1) + " من " + n + "…";
      });
      const name = "ملف-" + (c.name || "الطفل").replace(/\s+/g, "-") + "-" + todayIso() + ".pdf";
      const url = URL.createObjectURL(out.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 20000);
      toast(
        "الملف نزل (" +
          out.pages +
          " صفحة" +
          (out.mergedPdf ? " — فيه " + out.mergedPdf + " ورقة PDF مدمجة زي ما هي" : "") +
          ")",
        4200
      );
      if (out.unmerged && out.unmerged.length) unmergedModal(out.unmerged);
    } catch (e) {
      console.error(e);
      toast("حصلت مشكلة في تجهيز الملف. جرّب تاني.");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = label;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /* الطباعة والنسخ                                                      */
  /* ------------------------------------------------------------------ */
  function printSheet(html) {
    $("#printArea").innerHTML = '<div class="sheet">' + html + "</div>";
    setTimeout(() => window.print(), 60);
  }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast("اتنسخ");
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("اتنسخ");
    }
  }

  /* ------------------------------------------------------------------ */
  /* الملف التجريبي                                                       */
  /* ------------------------------------------------------------------ */
  function demoPage(title, lines) {
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = 1240;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = "#c9d3ce";
    ctx.lineWidth = 4;
    ctx.strokeRect(30, 30, c.width - 60, c.height - 60);
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.fillStyle = "#14231c";
    ctx.font = '700 34px "Noto Sans Arabic",Tahoma,sans-serif';
    ctx.fillText(title, c.width - 70, 120);
    ctx.font = '400 24px "Noto Sans Arabic",Tahoma,sans-serif';
    let y = 190;
    lines.forEach((l) => {
      ctx.fillText(l, c.width - 70, y);
      y += 46;
    });
    ctx.save();
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(-Math.PI / 8);
    ctx.fillStyle = "rgba(163,34,24,.16)";
    ctx.font = '700 90px "Noto Sans Arabic",Tahoma,sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("بيانات وهمية", 0, 0);
    ctx.restore();
    return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", 0.9));
  }

  // ورقة تجريبية بتيجي PDF (زي ما بتوصل من المستشفى أو المركز) عشان التدميج يتجرب
  async function demoPdfBlob(pages) {
    const canvases = [];
    for (const pg of pages) {
      const jpg = await demoPage(pg[0], pg[1]);
      const img = await PB.loadImage(jpg);
      const p = PB.newPage();
      p.imageContain(img, 40, 40, PB.A4W - 80, PB.A4H - 80);
      canvases.push(p.canvas);
    }
    return PB.toPdfBlob(canvases, 0.9);
  }

  async function loadDemo() {
    state.child = {
      name: "طفل تجريبي (بيانات وهمية)",
      dob: "2017-09-05",
      stage: "الصف التالت الابتدائي",
      school: "مدرسة تجريبية — بيانات وهمية",
      admin: "إدارة تجريبية",
    };
    state.support = ["resource", "aide", "exam-adapt"];
    state.rights = { card: true, inclusive: true };
    state.complaint = {
      school: "مدرسة تجريبية — بيانات وهمية",
      admin: "إدارة تجريبية",
      directorate: "مديرية تجريبية",
      date: "2026-09-20",
      what: "رحت أسجل الطفل في الصف التالت الابتدائي، وقالوا مفيش أماكن دمج، وطلبوا إعادة كشف طبي في مركز خاص على حسابنا.",
      want: "قبول الملف وتسجيل الطفل في نفس المدرسة، وإحالته لغرفة المصادر، وتوفير مرافق تربوي حسب التقرير الطبي.",
      guardian: "ولي أمر تجريبي",
      phone: "01000000000",
      address: "عنوان تجريبي — بيانات وهمية",
    };
    state.demo = true;
    await kvSet("state", state);

    await docsClear();
    docs = [];
    const demoDocs = [
      {
        type: "birth",
        source: "مصلحة الأحوال المدنية (تجريبي)",
        date: "2017-09-10",
        note: "شهادة ميلاد الطفل، مكتوب فيها تاريخ الميلاد ومحل الإقامة.",
        page: ["شهادة ميلاد", ["الاسم: طفل تجريبي", "تاريخ الميلاد: 5 سبتمبر 2017", "محل الإقامة: دمنهور"]],
      },
      {
        type: "card",
        source: "مديرية التضامن الاجتماعي (تجريبي)",
        date: "2023-02-14",
        note: "بطاقة الخدمات المتكاملة، سارية، ومكتوب فيها نوع الإعاقة ودرجتها.",
        page: ["بطاقة الخدمات المتكاملة", ["الاسم: طفل تجريبي", "رقم البطاقة: 0000 0000", "سارية حتى: 2030"]],
      },
      {
        type: "medical",
        source: "مستشفى حكومي (تجريبي)",
        date: "2025-03-12",
        note: "التقرير بيوصي بغرفة مصادر ومرافق تربوي، وبيطلب تكييف ورقة الامتحان بأسئلة موضوعية.",
        page: ["تقرير طبي", ["التوصيات: غرفة مصادر", "مرافق تربوي أثناء الدراسة", "تكييف ورقة الامتحان"]],
      },
      {
        type: "school",
        source: "المدرسة (تجريبي)",
        date: "2026-09-20",
        note: "المدرسة طلبت إعادة الكشف الطبي قبل القبول، ورفضت التسجيل في نفس اليوم.",
        page: ["خطاب من المدرسة", ["الموضوع: طلب استكمال أوراق", "مطلوب إعادة كشف طبي", "لا توجد أماكن دمج متاحة"]],
      },
      {
        type: "psych",
        source: "مركز تقييم (تجريبي)",
        date: "2025-04-02",
        note: "تقرير من صفحتين، وفيه توصيات بدعم إضافي في القراءة والكتابة ومتابعة مع المدرسة.",
        pdf: [
          ["تقرير نفسي (تجريبي) — صفحة 1", ["الاسم: طفل تجريبي", "التوصيات: دعم إضافي في القراءة والكتابة", "متابعة مع المدرسة"]],
          ["تقرير نفسي (تجريبي) — صفحة 2", ["إعادة تقييم قبل المرحلة الإعدادية", "ده نموذج تجريبي — بيانات وهمية"]],
        ],
      },
    ];
    let order = 1;
    for (const dd of demoDocs) {
      const isPdf = !!dd.pdf;
      const blob = isPdf ? await demoPdfBlob(dd.pdf) : await demoPage(dd.page[0], dd.page[1]);
      const doc = {
        id: "demo" + order,
        order: order++,
        type: dd.type,
        source: dd.source,
        date: dd.date,
        note: dd.note,
        name: isPdf ? dd.pdf[0][0] + ".pdf" : dd.page[0] + ".jpg",
        mime: isPdf ? "application/pdf" : "image/jpeg",
        kind: isPdf ? "pdf" : "image",
        bytes: blob.size,
        blob: blob,
      };
      await docPut(doc);
    }
    await reloadDocs();
    render();
    toast("الملف التجريبي اتحمّل");
  }

  async function wipe() {
    if (!confirm("هتمسح كل بيانات الطفل والأوراق من الجهاز. متأكد؟")) return;
    await docsClear();
    await kvClear();
    thumbs.forEach((u) => URL.revokeObjectURL(u));
    thumbs.clear();
    docs = [];
    state.child = { name: "", dob: "", stage: "", school: "", admin: "" };
    state.rights = {};
    state.support = [];
    state.complaint = {};
    state.demo = false;
    await kvSet("state", state);
    render();
    toast("اتمسح كله");
  }

  /* ------------------------------------------------------------------ */
  /* الأحداث                                                             */
  /* ------------------------------------------------------------------ */
  document.addEventListener("click", async (ev) => {
    const tabBtn = ev.target.closest("[data-tab]");
    if (tabBtn) {
      go(tabBtn.dataset.tab);
      return;
    }
    const el = ev.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    switch (action) {
      case "about":
        aboutModal();
        break;
      case "close-modal":
        closeModal();
        break;
      case "add-camera":
        pickFile(true);
        break;
      case "add-file":
        pickFile(false);
        break;
      case "save-doc":
        await saveDoc();
        break;
      case "doc-edit":
        editingId = el.dataset.id;
        pendingFile = null;
        docModal();
        break;
      case "doc-del":
        await deleteDoc(el.dataset.id);
        break;
      case "doc-up":
        await moveDoc(el.dataset.id, -1);
        break;
      case "doc-down":
        await moveDoc(el.dataset.id, 1);
        break;
      case "auto-order":
        await autoOrder();
        break;
      case "build-pdf":
        await buildPdf();
        break;
      case "load-demo":
        await loadDemo();
        break;
      case "clear-demo":
        await wipe();
        break;
      case "wipe":
        await wipe();
        break;
      case "toggle-support": {
        const id = el.dataset.id;
        const i = state.support.indexOf(id);
        if (i >= 0) state.support.splice(i, 1);
        else state.support.push(id);
        save();
        render();
        break;
      }
      case "toggle-right": {
        ev.preventDefault();
        const id = el.dataset.id;
        state.rights[id] = !state.rights[id];
        save();
        render();
        break;
      }
      case "print-summary":
        printSheet(summaryHtml());
        break;
      case "copy-summary":
        await copyText(summaryText());
        break;
      case "print-letter":
        printSheet(letterHtml());
        break;
      case "copy-letter":
        await copyText(letterText());
        break;
      default:
        break;
    }
  });

  document.addEventListener("input", (ev) => {
    const f = ev.target.closest("[data-field]");
    if (!f) return;
    const path = f.dataset.field.split(".");
    if (path[0] === "child") {
      state.child[path[1]] = f.value;
      if (path[1] === "dob") {
        const line = f.closest(".card").querySelector(".hint");
        if (line && ageText(f.value)) line.innerHTML = "السن دلوقتي: <b>" + esc(ageText(f.value)) + "</b>";
      }
    } else if (path[0] === "complaint") {
      state.complaint[path[1]] = f.value;
    }
    save();
  });

  document.addEventListener("change", async (ev) => {
    if (ev.target.id === "fileCamera" || ev.target.id === "filePick") {
      await onFileChosen(ev);
      return;
    }
    const f = ev.target.closest("[data-field]");
    if (!f) return;
    const path = f.dataset.field.split(".");
    if (path[0] === "child") state.child[path[1]] = f.value;
    if (path[0] === "complaint") state.complaint[path[1]] = f.value;
    save();
    if (path[1] === "stage" || path[1] === "dob") render();
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !$("#modal").hidden) closeModal();
  });

  window.addEventListener("hashchange", render);

  /* ------------------------------------------------------------------ */
  /* البداية                                                             */
  /* ------------------------------------------------------------------ */
  async function init() {
    db = await openDb();
    const saved = await kvGet("state");
    if (saved) {
      state.child = Object.assign(state.child, saved.child || {});
      state.rights = saved.rights || {};
      state.support = saved.support || [];
      state.complaint = saved.complaint || {};
      state.demo = !!saved.demo;
    }
    await reloadDocs();
    render();
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  init();
})();
