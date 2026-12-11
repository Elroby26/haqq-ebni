/* حقّ ابني — بناء ملف PDF من غير أي مكتبة خارجية.
   بنرسم كل صفحة على canvas (عشان العربي يطلع صح)، وبعدين نحطها JPEG جوه PDF بسيط. */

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

  function drawCover(p, data) {
    const M = 48;
    const W = A4W - M * 2;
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
      y += 24;
      p.rule(M, y, A4W - M, y, "#e9eeeb", 0.5);
    }

    y += 26;
    p.text("محتويات الملف", A4W - M, y, { size: 13, weight: 700, color: BRAND_DARK });
    y += 20;
    data.contents.forEach((c, i) => {
      p.text((i + 1) + ".", A4W - M, y, { size: 10.5, weight: 700, color: BRAND });
      p.text(c.title, A4W - M - 18, y, { size: 10.5, weight: 600 });
      y += 15;
      const sub = [c.source, c.date].filter(Boolean).join(" — ");
      if (sub) {
        p.text(sub, A4W - M - 18, y, { size: 9, color: SOFT });
        y += 13;
      }
      p.text("صفحة " + c.page, 60, y - 13, { size: 9, color: SOFT, align: "left" });
      y += 5;
    });

    p.para(
      "الملف ده اتجهّز على جهاز الأسرة. مفيش أي بيانات اترفعت على أي سيرفر، والأوراق الأصلية معاكم.",
      A4W - M,
      A4H - 96,
      W,
      { size: 9, color: SOFT, lineHeight: 13 }
    );
  }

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
    y += 30;

    if (doc.note) {
      p.rule(M, y, A4W - M, y, LINE, 0.6);
      y += 22;
      p.text("اللي الورقة دي بتقوله (بكلام ولي الأمر)", A4W - M, y, { size: 11, weight: 700, color: BRAND_DARK });
      y += 20;
      y = p.para(doc.note, A4W - M, y, W, { size: 11.5, lineHeight: 19, maxLines: 16 });
    }

    p.para("الصفحة اللي بعدها صورة الورقة الأصلية زي ما هي.", A4W - M, A4H - 96, W, { size: 9, color: SOFT });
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

  /* docs: [{typeLabel, source, dateText, note, blob}] — بس الصور */
  async function buildChildFile(data, docs, onProgress) {
    const pages = [];
    const total = 1 + docs.length * 2;
    const cover = newPage();
    drawCover(cover, {
      childName: data.childName,
      rows: data.rows,
      contents: docs.map((d, i) => ({
        title: d.typeLabel,
        source: d.source,
        date: d.dateText,
        page: 2 + i * 2,
      })),
    });
    footer(cover, 1, total);
    pages.push(cover.canvas);

    for (let i = 0; i < docs.length; i++) {
      if (onProgress) onProgress(i, docs.length);
      const d = docs[i];
      const div = newPage();
      drawDivider(div, d, i, docs.length);
      footer(div, 2 + i * 2, total);
      pages.push(div.canvas);

      const img = await loadImage(d.blob);
      const pg = newPage();
      drawImagePage(pg, img, d, i);
      footer(pg, 3 + i * 2, total);
      pages.push(pg.canvas);
    }
    if (onProgress) onProgress(docs.length, docs.length);
    return { blob: toPdfBlob(pages, 0.85), pages: pages.length };
  }

  return { newPage, toPdfBlob, buildChildFile, loadImage, A4W, A4H, BRAND, BRAND_DARK, SOFT, LINE, INK };
})();
