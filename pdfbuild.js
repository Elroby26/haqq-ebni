/* حقّ ابني — بناء ملف PDF.
   صفحات التطبيق (الغلاف، الملخص، الصفحات الفاصلة) بتترسم على canvas عشان العربي يطلع صح.
   أوراق الأسرة اللي بتيجي PDF بتتدمج كصفحات حقيقية زي ما هي (مش صور) باستخدام pdf-lib،
   ولو ورقة PDF مقفولة بكلمة سر أو تالفة، بنقولها للأسرة بصراحة وبنحتفظ بيها لوحدها. */

const PB = (function () {
  const A4W = 595.28;
  const A4H = 841.89;
  const S = 2.5; // بكسل لكل نقطة (حوالي 180 dpi)
  const FONT = '"Noto Sans Arabic","Segoe UI",Tahoma,Arial,sans-serif';
  const BRAND = "#0f6b4f";
  const BRAND_DARK = "#0a4f3a";
  const INK = "#14231c";
  const SOFT = "#5c6f65";
  const LINE = "#cfd8d3";

  function newPage() {
    const c = document.createElement("canvas");
    c.width = Math.round(A4W * S);
    c.height = Math.round(A4H * S);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    const p = {
      canvas: c,
      ctx: ctx,
      W: A4W,
      H: A4H,
      setFont(size, weight) {
        ctx.font = (weight || 400) + " " + size * S + "px " + FONT;
      },
      measure(str, size, weight) {
        p.setFont(size, weight);
        return ctx.measureText(str).width / S;
      },
      wrap(str, maxW, size, weight) {
        p.setFont(size, weight);
        const words = String(str || "").split(/\s+/).filter(Boolean);
        const lines = [];
        let line = "";
        for (const w of words) {
          const test = line ? line + " " + w : w;
          if (ctx.measureText(test).width / S > maxW && line) {
            lines.push(line);
            line = w;
          } else {
            line = test;
          }
        }
        if (line) lines.push(line);
        return lines;
      },
      // نص في سطر واحد. x = الحرف اللي بيبدأ منه السطر (يمين للـ rtl)
      text(str, x, y, opt) {
        opt = opt || {};
        const size = opt.size || 11;
        const weight = opt.weight || 400;
        p.setFont(size, weight);
        ctx.fillStyle = opt.color || INK;
        ctx.textAlign = opt.align === "center" ? "center" : opt.align === "left" ? "left" : "right";
        ctx.fillText(String(str), x * S, y * S);
        ctx.textAlign = "right";
        return y + size * 1.5;
      },
      // فقرة بتتلف على كذا سطر. بيرجع الـ y اللي بعدها
      para(str, x, y, maxW, opt) {
        opt = opt || {};
        const size = opt.size || 11;
        const lh = opt.lineHeight || size * 1.75;
        const lines = p.wrap(str, maxW, size, opt.weight);
        const maxLines = opt.maxLines || 0;
        let drawn = lines;
        if (maxLines && lines.length > maxLines) {
          drawn = lines.slice(0, maxLines);
          drawn[maxLines - 1] = drawn[maxLines - 1] + " …";
        }
        for (const ln of drawn) {
          p.text(ln, x, y, { size: size, weight: opt.weight, color: opt.color });
          y += lh;
        }
        return y;
      },
      rule(x1, y1, x2, y2, color, width) {
        ctx.strokeStyle = color || LINE;
        ctx.lineWidth = (width || 0.6) * S;
        ctx.beginPath();
        ctx.moveTo(x1 * S, y1 * S);
        ctx.lineTo(x2 * S, y2 * S);
        ctx.stroke();
      },
      rect(x, y, w, h, fill, stroke) {
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fillRect(x * S, y * S, w * S, h * S);
        }
        if (stroke) {
          ctx.strokeStyle = stroke;
          ctx.lineWidth = 0.6 * S;
          ctx.strokeRect(x * S, y * S, w * S, h * S);
        }
      },
      imageContain(img, x, y, w, h) {
        const r = Math.min(w / img.width, h / img.height);
        const iw = img.width * r;
        const ih = img.height * r;
        const ix = x + (w - iw) / 2;
        const iy = y + (h - ih) / 2;
        ctx.drawImage(img, ix * S, iy * S, iw * S, ih * S);
        return { x: ix, y: iy, w: iw, h: ih };
      },
    };
    return p;
  }

  function jpegBytes(canvas, quality) {
    const url = canvas.toDataURL("image/jpeg", quality || 0.86);
    const b64 = url.split(",")[1];
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function toPdfBlob(canvases, quality) {
    const enc = new TextEncoder();
    const parts = [];
    let pos = 0;
    const offsets = [];
    const put = (d) => {
      const b = typeof d === "string" ? enc.encode(d) : d;
      parts.push(b);
      pos += b.length;
    };

    const n = canvases.length;
    const size = 3 + n * 3; // رقم آخر أوبجكت + 1

    put("%PDF-1.4\n");
    offsets[1] = pos;
    put("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    const kids = [];
    for (let i = 0; i < n; i++) kids.push(3 + i * 3 + " 0 R");
    offsets[2] = pos;
    put("2 0 obj\n<< /Type /Pages /Count " + n + " /Kids [ " + kids.join(" ") + " ] >>\nendobj\n");

    for (let i = 0; i < n; i++) {
      const c = canvases[i];
      const img = jpegBytes(c, quality);
      const pageNum = 3 + i * 3;
      const contNum = pageNum + 1;
      const imgNum = pageNum + 2;

      offsets[pageNum] = pos;
      put(
        pageNum +
          " 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " +
          A4W.toFixed(2) +
          " " +
          A4H.toFixed(2) +
          "] /Resources << /XObject << /Im0 " +
          imgNum +
          " 0 R >> >> /Contents " +
          contNum +
          " 0 R >>\nendobj\n"
      );

      const content = "q\n" + A4W.toFixed(2) + " 0 0 " + A4H.toFixed(2) + " 0 0 cm\n/Im0 Do\nQ\n";
      offsets[contNum] = pos;
      put(contNum + " 0 obj\n<< /Length " + content.length + " >>\nstream\n" + content + "endstream\nendobj\n");

      offsets[imgNum] = pos;
      put(
        imgNum +
          " 0 obj\n<< /Type /XObject /Subtype /Image /Width " +
          c.width +
          " /Height " +
          c.height +
          " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " +
          img.length +
          " >>\nstream\n"
      );
      put(img);
      put("\nendstream\nendobj\n");
    }

    const xrefPos = pos;
    put("xref\n0 " + size + "\n0000000000 65535 f \n");
    for (let i = 1; i < size; i++) {
      put(String(offsets[i] || 0).padStart(10, "0") + " 00000 n \n");
    }
    put("trailer\n<< /Size " + size + " /Root 1 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF\n");

    return new Blob(parts, { type: "application/pdf" });
  }

  function footer(p, pageNo, total, right) {
    p.rule(48, A4H - 58, A4W - 48, A4H - 58, LINE, 0.5);
    p.text(right || "حقّ ابني", A4W - 48, A4H - 46, { size: 8.5, color: SOFT });
    p.text("صفحة " + pageNo + " من " + total, 48, A4H - 46, { size: 8.5, color: SOFT, align: "left" });
  }

  /* ---------------------- الغلاف ---------------------- */
  function coverHeadBottom(rows) {
    // نفس مسار drawCoverHead، بيرجع الـ y اللي بعده صفوف بيانات الطفل
    let y = 168;
    y += 26; // اسم الطفل
    y += 26;
    y += 10; // خط
    y += 8;
    y += rows.length * 22;
    return y;
  }

  function drawCoverHead(p, data) {
    const M = 48;
    p.rect(0, 0, A4W, 118, BRAND);
    p.text("حقّ ابني", A4W - M, 54, { size: 24, weight: 700, color: "#ffffff" });
    p.text("ملف الطفل — أوراق مرتبة للتقديم على المدرسة", A4W - M, 84, { size: 11.5, color: "#d9ece4" });

    let y = 168;
    p.text("ملف الطفل", A4W - M, y, { size: 15, color: SOFT });
    y += 26;
    p.text(data.childName || "بدون اسم", A4W - M, y, { size: 27, weight: 700, color: BRAND_DARK });
    y += 26;

    const rows = data.rows;
    y += 10;
    p.rule(M, y, A4W - M, y, LINE, 0.8);
    y += 8;
    for (const r of rows) {
      p.text(r[0], A4W - M, y + 11, { size: 10, color: SOFT });
      p.text(r[1], A4W - M - 150, y + 11, { size: 10.5, weight: 600 });
      y += 22;
      p.rule(M, y, A4W - M, y, "#e9eeeb", 0.5);
    }
    return y;
  }

  function entryHeight(e) {
    return e.sub ? 29 : 19;
  }

  // بيقسّم المحتويات على أكتر من صفحة لو زادت
  function paginateContents(entries, firstY, firstBottom, nextY, nextBottom) {
    const groups = [];
    let cur = [];
    let y = firstY;
    let bottom = firstBottom;
    for (const e of entries) {
      const h = entryHeight(e);
      if (y + h > bottom && cur.length) {
        groups.push(cur);
        cur = [];
        y = nextY;
        bottom = nextBottom;
      }
      cur.push(e);
      y += h;
    }
    groups.push(cur);
    return groups;
  }

  function drawContentsGroup(p, entries, y, continued) {
    const M = 48;
    if (continued) {
      p.rect(0, 0, A4W, 12, BRAND);
      p.text("حقّ ابني", A4W - M, 56, { size: 12, weight: 700, color: BRAND_DARK });
      p.text("محتويات الملف (تكملة)", A4W - M, 84, { size: 13, weight: 700, color: BRAND_DARK });
      y = 116;
    } else {
      p.text("محتويات الملف", A4W - M, y, { size: 13, weight: 700, color: BRAND_DARK });
      y += 20;
    }
    for (const e of entries) {
      p.text(e.num + ".", A4W - M, y, { size: 10.5, weight: 700, color: BRAND });
      p.text(e.title, A4W - M - 18, y, { size: 10.5, weight: 600 });
      y += 14;
      if (e.sub) {
        p.text(e.sub, A4W - M - 18, y, { size: 9, color: SOFT });
        y += 12;
      }
      p.text(e.pageText, 60, y - 12, { size: 9, color: SOFT, align: "left" });
      y += 3;
    }
    return y;
  }

  /* ---------------------- الملخص ---------------------- */
  function drawSummary(p, data) {
    const M = 48;
    const W = A4W - M * 2;
    p.rect(0, 0, A4W, 96, BRAND);
    p.text("حقّ ابني", A4W - M, 44, { size: 18, weight: 700, color: "#ffffff" });
    p.text("ملخص في صفحة واحدة", A4W - M, 70, { size: 12.5, color: "#d9ece4" });

    let y = 140;
    p.text("ملخص عن الطفل", A4W - M, y, { size: 11, color: SOFT });
    y += 24;
    p.text(data.childName || "بدون اسم", A4W - M, y, { size: 21, weight: 700, color: BRAND_DARK });
    y += 22;
    p.text("اتجهّز بتاريخ " + (data.preparedOn || ""), A4W - M, y, { size: 9.5, color: SOFT });
    y += 20;

    // بيانات الطفل
    p.rule(M, y, A4W - M, y, LINE, 0.6);
    y += 20;
    p.text("بيانات الطفل", A4W - M, y, { size: 11.5, weight: 700, color: BRAND_DARK });
    y += 18;
    for (const r of data.rows) {
      p.text(r[0], A4W - M, y + 9, { size: 9.5, color: SOFT });
      p.text(r[1], A4W - M - 140, y + 9, { size: 10, weight: 600 });
      y += 20;
    }

    // اللي في الأوراق
    y += 8;
    p.rule(M, y, A4W - M, y, LINE, 0.6);
    y += 20;
    p.text("اللي في الأوراق (بكلام الأسرة، ومنسوب لكل ورقة)", A4W - M, y, { size: 11.5, weight: 700, color: BRAND_DARK });
    y += 20;

    const bottomLimit = A4H - 210;
    const notes = data.notes || [];
    let drawn = 0;
    for (const n of notes) {
      const head =
        "«" + n.label + "»" + (n.source ? " — " + n.source : "") + (n.date ? " — " + n.date : "") + ":";
      const headLines = p.wrap(head, W, 9.5, 700);
      const bodyLines = p.wrap(n.note, W, 10, 400);
      const need = headLines.length * 13 + bodyLines.length * 15 + 8;
      if (y + need > bottomLimit) break;
      for (const hl of headLines) {
        p.text(hl, A4W - M, y, { size: 9.5, weight: 700, color: BRAND_DARK });
        y += 13;
      }
      for (const bl of bodyLines) {
        p.text(bl, A4W - M, y, { size: 10 });
        y += 15;
      }
      y += 8;
      drawn++;
    }
    if (!notes.length) {
      y = p.para("لسه مفيش ورق مكتوب فيه إيه اللي بيقوله.", A4W - M, y, W, { size: 10, color: SOFT });
      y += 8;
    }
    const rest = notes.length - drawn;
    if (rest > 0) {
      y = p.para(
        "وفيه " + rest + " ورق تانية مرفقة في الملف، وتفاصيلها في الصفحات اللي بعد كده.",
        A4W - M,
        y,
        W,
        { size: 9.5, color: SOFT }
      );
      y += 4;
    }

    // الدعم المطلوب
    y = Math.min(y + 6, A4H - 196);
    p.rule(M, y, A4W - M, y, LINE, 0.6);
    y += 20;
    p.text("الدعم اللي الأسرة بتطلبه", A4W - M, y, { size: 11.5, weight: 700, color: BRAND_DARK });
    y += 18;
    const support = data.support || [];
    if (support.length) {
      for (const s of support) {
        if (y > A4H - 132) break;
        p.text("•", A4W - M, y, { size: 10, color: BRAND });
        const line = s.label + "  (" + s.ref + ")";
        y = p.para(line, A4W - M - 14, y, W - 14, { size: 10, lineHeight: 14 });
        y += 3;
      }
    } else {
      y = p.para("لسه مختارش الدعم المطلوب.", A4W - M, y, W, { size: 10, color: SOFT });
    }

    p.rule(M, A4H - 118, A4W - M, A4H - 118, LINE, 0.5);
    p.para(
      "الملخص ده بيعيد صياغة اللي في أوراق الأسرة بالكلام السهل. مش تشخيص ولا تقييم طبي، ومش بيحدد نوع الإعاقة ولا درجتها، ومش بديل عن التقرير الأصلي. الأوراق الأصلية مرفقة في الملف ده.",
      A4W - M,
      A4H - 104,
      W,
      { size: 8.5, color: SOFT, lineHeight: 12 }
    );
    p.text("اتعمل بتطبيق «حقّ ابني» على جهاز الأسرة. البيانات مش مرفوعة على أي سيرفر.", A4W - M, A4H - 76, {
      size: 8.5,
      color: SOFT,
    });
  }

  /* ---------------------- الصفحة الفاصلة ---------------------- */
  function drawDivider(p, doc, index, totalDocs) {
    const M = 48;
    const W = A4W - M * 2;
    p.rect(0, 0, A4W, 10, BRAND);
    let y = 90;
    p.text(doc.childName || "", A4W - M, y, { size: 10, color: SOFT });
    p.text("ورقة " + (index + 1) + " من " + totalDocs, M, y, { size: 10, color: SOFT, align: "left" });
    y += 30;
    p.para(doc.typeLabel, A4W - M, y, W, { size: 21, weight: 700, color: BRAND_DARK, lineHeight: 30 });
    y += doc.typeLabel.length > 34 ? 62 : 34;

    p.text("الجهة اللي طلّعتها", A4W - M, y, { size: 9.5, color: SOFT });
    y += 17;
    p.text(doc.source || "مش مكتوب", A4W - M, y, { size: 12, weight: 600 });
    y += 24;
    p.text("تاريخ الورقة", A4W - M, y, { size: 9.5, color: SOFT });
    y += 17;
    p.text(doc.dateText || "مش مكتوب", A4W - M, y, { size: 12, weight: 600 });
    if (doc.kind === "pdf" && doc.pageCount > 1) {
      p.text("عدد صفحات الورقة", A4W - M - 220, y - 17, { size: 9.5, color: SOFT });
      p.text(String(doc.pageCount) + " صفحات", A4W - M - 220, y, { size: 12, weight: 600 });
    }
    y += 30;

    if (doc.note) {
      p.rule(M, y, A4W - M, y, LINE, 0.6);
      y += 22;
      p.text("اللي الورقة دي بتقوله (بكلام ولي الأمر)", A4W - M, y, { size: 11, weight: 700, color: BRAND_DARK });
      y += 20;
      y = p.para(doc.note, A4W - M, y, W, { size: 11.5, lineHeight: 19, maxLines: 16 });
    }

    p.para(
      doc.kind === "pdf"
        ? "الصفحات اللي بعدها هي الورقة الأصلية زي ما هي، من غير أي تعديل ولا قص."
        : "الصفحة اللي بعدها صورة الورقة الأصلية زي ما هي.",
      A4W - M,
      A4H - 96,
      W,
      { size: 9, color: SOFT }
    );
  }

  function drawImagePage(p, img, doc, index) {
    const M = 40;
    const boxTop = 58;
    const boxH = A4H - boxTop - 96;
    const box = p.imageContain(img, M, boxTop, A4W - M * 2, boxH);
    p.rect(box.x - 2, box.y - 2, box.w + 4, box.h + 4, null, "#dde5e0");
    p.text("ورقة " + (index + 1) + " — " + doc.typeLabel, A4W - M, A4H - 60, { size: 8.5, color: SOFT });
  }

  function loadImage(blob) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        resolve(img);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      };
      img.onerror = (e) => {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    });
  }

  /* ---------------------- دمج أوراق PDF ---------------------- */
  async function loadPdf(blob) {
    if (typeof PDFLib === "undefined" || !PDFLib.PDFDocument) {
      const e = new Error("pdf-lib مش محمّل");
      e.code = "nolib";
      throw e;
    }
    const bytes = await blob.arrayBuffer();
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    return { doc: doc, pageCount: doc.getPageCount() };
  }

  function pageRangeText(from, count) {
    if (count <= 1) return "صفحة " + from;
    return "صفحات " + from + "–" + (from + count - 1);
  }

  /* docs: [{kind:'image'|'pdf', typeLabel, source, dateText, note, blob}]
     data: {childName, rows, summary:{rows, notes, support, preparedOn}}
     بيرجع {blob, pages, mergedPdf, unmerged:[{label, reason}]} */
  async function buildBundle(data, docs, onProgress) {
    // 1) نقرا أوراق الـ PDF الأول، عشان نعرف عدد صفحات كل واحدة ونشيل اللي مش مقروء
    const src = [];
    const unmerged = [];
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      src[i] = null;
      if (d.kind !== "pdf") continue;
      try {
        src[i] = await loadPdf(d.blob);
      } catch (err) {
        const msg = String((err && err.message) || err);
        unmerged.push({
          label: d.typeLabel,
          reason: /encrypt/i.test(msg) ? "encrypted" : "unreadable",
        });
      }
    }

    const included = [];
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      if (d.kind === "pdf" && !src[i]) continue;
      included.push({ doc: d, index: i, pages: d.kind === "pdf" ? src[i].pageCount : 1 });
    }

    // 2) محتويات الغلاف — أرقام الصفحات بتتحسب قبل الرسم
    const M = 48;
    const headBottom = coverHeadBottom(data.rows);
    const contentsTop = headBottom + 26 + 20;
    const contentsBottom = A4H - 108;
    const entries = included.map((it, i) => ({
      num: i + 1,
      title: it.doc.typeLabel,
      sub: [it.doc.source, it.doc.dateText].filter(Boolean).join(" — "),
      pages: it.pages,
      pageText: "",
    }));
    const groups = paginateContents(entries, contentsTop, contentsBottom, 116 + 20, A4H - 108);
    const coverPages = groups.length;
    const summaryPages = 1;
    let cursor = coverPages + summaryPages + 1;
    for (const e of entries) {
      // الصفحة اللي بعد الفاصلة = أول صفحة من الورقة نفسها
      e.pageText = pageRangeText(cursor + 1, e.pages);
      cursor += 1 + e.pages;
    }
    const totalPages = cursor - 1;

    // 3) نرسم صفحات التطبيق بالترتيب
    const canvases = [];
    const slots = [];
    let pageNo = 0;

    for (let g = 0; g < groups.length; g++) {
      const p = newPage();
      if (g === 0) drawCoverHead(p, data);
      drawContentsGroup(p, groups[g], contentsTop, g > 0);
      if (g === 0) {
        p.para(
          "الملف ده اتجهّز على جهاز الأسرة. مفيش أي بيانات اترفعت على أي سيرفر، والأوراق الأصلية معاكم.",
          A4W - M,
          A4H - 88,
          A4W - M * 2,
          { size: 9, color: SOFT, lineHeight: 13 }
        );
      }
      pageNo++;
      footer(p, pageNo, totalPages);
      canvases.push(p.canvas);
      slots.push({ kind: "canvas" });
    }

    // صفحة الملخص
    const sp = newPage();
    drawSummary(sp, data.summary);
    pageNo++;
    footer(sp, pageNo, totalPages);
    canvases.push(sp.canvas);
    slots.push({ kind: "canvas" });

    // الأوراق
    for (let i = 0; i < included.length; i++) {
      if (onProgress) onProgress(i, included.length);
      const it = included[i];
      const div = newPage();
      drawDivider(
        div,
        {
          childName: data.childName,
          typeLabel: it.doc.typeLabel,
          source: it.doc.source,
          dateText: it.doc.dateText,
          note: it.doc.note,
          kind: it.doc.kind,
          pageCount: it.pages,
        },
        i,
        included.length
      );
      pageNo++;
      footer(div, pageNo, totalPages);
      canvases.push(div.canvas);
      slots.push({ kind: "canvas" });

      if (it.doc.kind === "image") {
        const img = await loadImage(it.doc.blob);
        const pg = newPage();
        drawImagePage(pg, img, it.doc, i);
        pageNo++;
        footer(pg, pageNo, totalPages);
        canvases.push(pg.canvas);
        slots.push({ kind: "canvas" });
      } else {
        for (let k = 0; k < it.pages; k++) {
          pageNo++;
          slots.push({ kind: "pdf", srcIndex: it.index, page: k });
        }
      }
    }
    if (onProgress) onProgress(included.length, included.length);

    // 4) نجمع: صفحات الـ canvas في PDF صغير، وبعدين ندمج أوراق الأسرة زي ما هي
    const canvasPdf = toPdfBlob(canvases, 0.85);
    const hasPdfDocs = slots.some((s) => s.kind === "pdf");
    if (!hasPdfDocs) {
      return { blob: canvasPdf, pages: totalPages, mergedPdf: 0, unmerged: unmerged };
    }

    const { PDFDocument } = PDFLib;
    const out = await PDFDocument.create();
    const canvasDoc = await PDFDocument.load(await canvasPdf.arrayBuffer());
    let ci = 0;
    for (const s of slots) {
      if (s.kind === "canvas") {
        const [pg] = await out.copyPages(canvasDoc, [ci++]);
        out.addPage(pg);
      } else {
        const [pg] = await out.copyPages(src[s.srcIndex].doc, [s.page]);
        out.addPage(pg);
      }
    }
    try {
      out.setTitle("ملف الطفل — " + (data.childName || ""));
      out.setAuthor("حقّ ابني");
      out.setSubject("ملف أوراق الطفل للتقديم على المدرسة");
      out.setCreator("حقّ ابني (على جهاز الأسرة)");
      out.setProducer("حقّ ابني");
    } catch (e) {
      /* الميتاداتا مش أساسية */
    }
    const bytes = await out.save();
    const mergedPdf = included.filter((it) => it.doc.kind === "pdf").length;
    return {
      blob: new Blob([bytes], { type: "application/pdf" }),
      pages: totalPages,
      mergedPdf: mergedPdf,
      unmerged: unmerged,
    };
  }

  return {
    newPage,
    toPdfBlob,
    buildBundle,
    loadImage,
    A4W,
    A4H,
    BRAND,
    BRAND_DARK,
    SOFT,
    LINE,
    INK,
  };
})();
