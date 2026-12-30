// TBM 출력용 PDF 만들기. 양식(form.js)을 쪽마다 그림으로 그려 PDF로 묶습니다.
// 글꼴 파일 없이 어느 기기에서나 한글이 깨지지 않게 하려는 방식입니다. 서버로 보내지 않습니다.
//   await TbmPdf.build(내용, 서명 칸 수) → Blob
(function () {
  const { CHARS, PARAS, FILLS, WIDTH, mm } = TbmForm;
  const PAGE_W = 59528, PAGE_H = 84186, LEFT = (PAGE_W - WIDTH) / 2, TOP = mm(12), BOTTOM = PAGE_H - mm(11);
  const DPI = 200, K = DPI / 7200;
  const FACE = '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", sans-serif';
  const PADX = 400, PADY = 220;
  const font = (ch) => `${CHARS[ch][1] ? 700 : 400} ${CHARS[ch][0] * 100 * K}px ${FACE}`;

  // 낱말 단위로 줄을 나누고, 한 줄보다 긴 낱말만 글자 단위로 자릅니다.
  function wrap(ctx, text, width) {
    const out = [];
    let line = "";
    for (const word of String(text).match(/\s+|\S+/g) || [""]) {
      if (ctx.measureText(line + word).width <= width) { line += word; continue; }
      if (line.trim()) { out.push(line); line = ""; }
      if (!word.trim()) continue;
      for (const c of word) {
        if (line && ctx.measureText(line + c).width > width) { out.push(line); line = ""; }
        line += c;
      }
    }
    out.push(line);
    return out;
  }

  // 글 묶음을 줄로 나눠 높이와 함께 돌려줍니다. item 은 첫 표시(□, ·) 뒤로 줄을 맞춥니다.
  function block(ctx, texts, para, ch, width) {
    ctx.font = font(ch);
    const lh = CHARS[ch][0] * PARAS[para][1], rows = [];
    for (const t of texts) {
      const mark = para === "item" ? (String(t).match(/^[□■·] /) || [""])[0] : "";
      const inset = mark ? ctx.measureText(mark).width / K : 0;
      wrap(ctx, String(t).slice(mark.length), (width - inset) * K).forEach((s, i) => rows.push({ s, mark: i ? "" : mark, inset }));
    }
    return { rows, lh, height: rows.length * lh, para, ch };
  }

  // 양식을 쪽별 그리기 목록으로 바꿉니다.
  function layout(ctx, doc) {
    const pages = [[]];
    let y = TOP;
    const newPage = () => { pages.push([]); y = TOP; };
    const put = (x) => pages.at(-1).push(x);
    const measure = (x) => {
      const rows = x.rows.map(({ h = 0, c: cells }) => {
        let col = 0;
        const made = cells.map((c) => {
          const left = x.widths.slice(0, col).reduce((a, b) => a + b, 0), w = x.widths.slice(col, col += c.w || 1).reduce((a, b) => a + b, 0);
          return { c, left, w, b: block(ctx, Array.isArray(c.t) ? c.t : [c.t ?? ""], c.para || "left", c.ch || "base", w - PADX * 2) };
        });
        return { made, height: Math.max(h, ...made.map((m) => m.b.height + PADY * 2)) };
      });
      return { rows, height: rows.reduce((n, r) => n + r.height, 0) };
    };
    doc.forEach((x, i) => {
      if (!x.rows) {
        const [, , , , before, after] = PARAS[x.para], b = block(ctx, [x.text], x.para, x.ch, WIDTH);
        const follow = x.para === "head" && doc[i + 1] ? measure(doc[i + 1]) : null;   // 제목만 앞 쪽에 남지 않게 합니다
        const need = b.height + before + after + (follow ? (doc[i + 1].opt.whole ? follow.height : follow.rows.slice(0, 2).reduce((n, r) => n + r.height, 0)) : 0);
        if (x.brk || y + need > BOTTOM) newPage();
        y += y === TOP ? 0 : before;
        put({ b, x: LEFT, y, w: WIDTH });
        y += b.height + after;
        return;
      }
      const m = measure(x), head = m.rows.slice(0, x.opt.head || 0);
      const row = (r) => { put({ row: r, y }); y += r.height; };
      if (x.opt.whole && y + m.height > BOTTOM && m.height <= BOTTOM - TOP) newPage();
      for (const r of m.rows) {
        if (y + r.height > BOTTOM && y > TOP) { newPage(); if (!head.includes(r)) head.forEach(row); }
        row(r);
      }
      y += mm(3);
    });
    return pages;
  }

  function paint(ctx, items, no) {
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.textBaseline = "middle";
    const text = (b, x, y, w) => {
      ctx.font = font(b.ch); ctx.fillStyle = CHARS[b.ch][2] || "#000";
      b.rows.forEach((r, i) => {
        const cy = (y + b.lh * (i + 0.5)) * K;
        ctx.textAlign = PARAS[b.para][0] === "CENTER" ? "center" : "left";
        if (ctx.textAlign === "center") return ctx.fillText(r.s.trim(), (x + w / 2) * K, cy);
        if (r.mark) ctx.fillText(r.mark, x * K, cy);
        ctx.fillText(r.s, (x + r.inset) * K, cy);
      });
    };
    const strong = [];
    for (const it of items) {
      if (it.b) { text(it.b, it.x, it.y, it.w); continue; }
      for (const { c, left, w, b } of it.row.made) {
        const x = LEFT + left, fill = c.fill || "cell", x0 = Math.round(x * K), y0 = Math.round(it.y * K);
        const box = [x0, y0, Math.round((x + w) * K) - x0, Math.round((it.y + it.row.height) * K) - y0];   // 옆 칸과 선이 정확히 겹치게 합니다
        if (FILLS[fill][2]) { ctx.fillStyle = FILLS[fill][2]; ctx.fillRect(...box); }
        if (fill === "key") strong.push(box);
        ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.strokeRect(box[0] + 0.5, box[1] + 0.5, box[2], box[3]);
        text(b, x + PADX, it.y + (c.top ? PADY : (it.row.height - b.height) / 2), w - PADX * 2);
      }
    }
    ctx.strokeStyle = "#000"; ctx.lineWidth = 4;
    strong.forEach((box) => ctx.strokeRect(...box));
    ctx.font = font("small"); ctx.fillStyle = "#444"; ctx.textAlign = "center";
    ctx.fillText(`- ${no} -`, ctx.canvas.width / 2, (PAGE_H - mm(7)) * K);
  }

  async function build(t, slots) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(PAGE_W * K); canvas.height = Math.round(PAGE_H * K);
    const ctx = canvas.getContext("2d");
    const pages = layout(ctx, TbmForm.doc(t, slots)), images = [];
    for (let i = 0; i < pages.length; i++) {
      paint(ctx, pages[i], i + 1);
      const blob = await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("그림을 만들지 못했습니다"))), "image/jpeg", 0.92));
      images.push(new Uint8Array(await blob.arrayBuffer()));
    }
    canvas.width = canvas.height = 0;   // 휴대폰 메모리를 바로 돌려줍니다

    // PDF 묶기: 1 목록, 2 쪽 모음, 3 문서 정보, 이후 쪽마다 [쪽, 그리기, 그림]
    const enc = new TextEncoder(), parts = [], at = [];
    let size = 0;
    const add = (x) => { const u = typeof x === "string" ? enc.encode(x) : x; parts.push(u); size += u.length; };
    const obj = (n, dict, data) => { at[n] = size; add(`${n} 0 obj\n${dict}\n`); if (data) { add("stream\n"); add(data); add("\nendstream\n"); } add("endobj\n"); };
    const W = PAGE_W / 100, H = PAGE_H / 100;
    const hex = "FEFF" + [...`TBM 일지 - ${t.title}`].flatMap((c) => c.length > 1 ? [c.charCodeAt(0), c.charCodeAt(1)] : [c.charCodeAt(0)]).map((n) => n.toString(16).padStart(4, "0")).join("");
    add("%PDF-1.4\n"); add(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, `<< /Type /Pages /Count ${images.length} /Kids [${images.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}] >>`);
    obj(3, `<< /Title <${hex}> >>`);
    images.forEach((img, i) => {
      const n = 4 + i * 3, draw = enc.encode(`q ${W} 0 0 ${H} 0 0 cm /Im Do Q`);
      obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${n + 1} 0 R /Resources << /XObject << /Im ${n + 2} 0 R >> >> >>`);
      obj(n + 1, `<< /Length ${draw.length} >>`, draw);
      obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${Math.round(PAGE_W * K)} /Height ${Math.round(PAGE_H * K)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.length} >>`, img);
    });
    const start = size, count = at.length;
    add(`xref\n0 ${count}\n0000000000 65535 f \n` + at.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return new Blob(parts, { type: "application/pdf" });
  }

  window.TbmPdf = { build };
})();
