// TBM: 자료 보기와 작성.  tbm.html?c=장소코드 (작성) / tbm.html?view=작업id (자료)
(function () {
  const app = $("#app");
  const DRAFT = "sp_tbm_draft";
  const BASE_CHECKS = ["참석자 건강상태와 음주 여부 확인", "작업 순서와 각자 역할 공유", "비상시 대피로와 연락처 공유", "위험하면 작업을 멈추고 대피할 수 있음을 안내"];
  const STEPS = ["작업", "위험요인", "점검", "서명"];
  const blank = () => ({ step: 0, place: "", title: "", company: "", leader: "", work: "", workTypes: [], risks: [], keyRisk: "", ppe: [], checks: [], attendees: [], note: "", photo: null });
  let places = [], d = blank();
  let pendingSign = () => false;  // 서명란에 적었지만 아직 추가하지 않은 사람이 있는지

  const readDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT)); } catch { return null; } };
  function keep() {
    try { localStorage.setItem(DRAFT, JSON.stringify(d)); }
    catch { try { localStorage.setItem(DRAFT, JSON.stringify({ ...d, photo: null })); } catch { /* 저장 공간 부족: 화면의 내용은 그대로입니다 */ } }
  }
  const go = (...kids) => { app.replaceChildren(...[modeBanner(), ...kids].filter(Boolean)); scrollTo(0, 0); };

  async function load() {
    const view = TBM_WORKS.find((w) => w.id === param("view"));
    if (view) return material(view);
    try {
      places = (await Store.places()).filter((p) => p.tbm && p.active !== false);
      const saved = readDraft();
      const code = param("c");
      if (saved && saved.title) return home(saved);   // 다른 현장 QR로 들어와도 작성 중인 내용을 덮어쓰지 않습니다
      if (code) return start(code);
      home(null);
    } catch (e) { go(errorBox(e, load)); }
  }

  function start(code) {
    d = blank();
    const p = places.find((x) => x.code === code) || (places.length === 1 ? places[0] : null);
    if (p) { d.place = p.code; d.company = p.company || ""; d.workTypes = [...(p.workTypes || [])]; }
    draw();
  }

  function home(saved) {
    go(h("h1", {}, "TBM 작업 전 안전점검회의"),
      saved && h("div", { class: "msg info" }, h("p", {}, `작성하던 TBM이 있습니다: ${saved.title}`),
        h("div", { class: "row" }, h("button", { type: "button", class: "btn small", onclick: () => { d = { ...blank(), ...saved }; draw(); } }, "이어서 작성"),
          h("button", { type: "button", class: "btn line small", onclick: () => { localStorage.removeItem(DRAFT); start(param("c")); } }, "지우고 새로 작성"))),
      !saved && h("button", { type: "button", class: "btn", onclick: () => start("") }, "TBM 시작하기"),
      h("section", {}, h("h2", {}, "작업별 안전자료"), h("ul", { class: "list" }, TBM_WORKS.map((w) =>
        h("li", {}, h("a", { href: "tbm.html?view=" + w.id }, h("span", { class: "ic", "aria-hidden": "true" }, w.icon),
          h("span", {}, h("b", {}, w.name), h("span", { class: "muted", style: "display:block" }, w.desc)), h("span"))))))); 
  }

  function material(w) {
    document.title = w.name + " 안전자료";
    go(h("a", { href: "tbm.html", class: "no-print" }, "작업별 자료 목록"),
      h("div", { class: "warn" }, h("div", { class: "tape" }), h("div", { class: "in" }, h("h1", {}, w.name), h("p", {}, w.desc), w.permit && h("p", { class: "access" }, w.permit))),
      h("div", { class: "stack" }, w.hazards.map(hazardCard)),
      h("section", {}, h("h2", {}, "필요한 보호구"), h("ul", { class: "chips" }, w.ppe.map((x) => h("li", {}, x)))),
      h("section", { class: "card" }, h("h2", {}, "작업 전 점검"), h("ul", { class: "plain" }, w.checks.map((x) => h("li", {}, x)))),
      h("p", { class: "muted" }, "법적 근거: " + w.basis.join(" / ")),
      h("button", { type: "button", class: "btn line no-print", onclick: () => print() }, "자료 인쇄하기"));
  }

  // ---------- 작성 ----------
  const chosen = () => TBM_WORKS.filter((w) => d.workTypes.includes(w.id));
  // 고른 작업에 맞춰 목록을 다시 만들되, 이미 표시한 것과 직접 추가한 것은 남깁니다.
  function sync() {
    const old = new Map(d.risks.map((r) => [r.t, r]));
    const seen = new Set();
    d.risks = [...chosen().flatMap((w) => w.hazards).filter((z) => !seen.has(z.t) && seen.add(z.t)).map((z) => ({ ...z, use: old.get(z.t)?.use ?? true })),
      ...d.risks.filter((r) => r.own)];
    if (!d.risks.some((r) => r.use && r.t === d.keyRisk)) d.keyRisk = "";
    const merge = (names, prev) => [...new Set(names)].map((t) => ({ t, ok: prev.find((x) => x.t === t)?.ok || false }));
    d.ppe = merge(chosen().flatMap((w) => w.ppe), d.ppe);
    d.checks = merge([...BASE_CHECKS, ...chosen().flatMap((w) => w.checks)], d.checks);
  }

  function draw(error) {
    keep();
    const body = [stepWork, stepRisk, stepCheck, stepSign][d.step]();
    go(h("ol", { class: "steps" }, STEPS.map((s, i) => h("li", { class: i <= d.step ? "on" : "", "aria-current": i === d.step ? "step" : null }, s))),
      ...body.filter(Boolean),
      error && h("p", { class: "msg bad", role: "alert", id: "err" }, error),
      h("div", { class: "nav" },
        h("button", { type: "button", class: "btn line", onclick: () => { if (d.step) { d.step--; draw(); } else { keep(); home(d.title ? d : null); } } }, "이전"),
        d.step < 3 ? h("button", { type: "button", class: "btn", onclick: next }, "다음") : h("button", { type: "button", class: "btn", id: "submit", onclick: submit }, "TBM 완료하고 저장")));
    if (error) $("#err").scrollIntoView({ block: "center" });
  }

  function next() {
    let bad = "";
    if (d.step === 0) {
      if (!d.place) bad = "작업 장소를 선택해 주세요.";
      else if (!d.title.trim()) bad = "작업명을 입력해 주세요.";
      else if (!d.leader.trim()) bad = "TBM 리더 이름을 입력해 주세요.";
      else if (!d.workTypes.length) bad = "작업 종류를 하나 이상 선택해 주세요.";
      else sync();
    } else if (d.step === 1) {
      if (!d.risks.some((r) => r.use)) bad = "공유할 위험요인을 하나 이상 남겨 주세요.";
      else if (!d.keyRisk) bad = "오늘 가장 조심할 중점 위험요인을 하나 골라 주세요.";
    }
    if (!bad) d.step++;
    draw(bad);
  }

  const field = (label, key, attrs, hint) => h("label", { class: "f" }, label, hint && h("small", {}, hint),
    h("input", { type: "text", value: d[key], ...attrs, oninput: (e) => { d[key] = e.target.value; keep(); } }));

  function stepWork() {
    return [h("h1", {}, "오늘 어떤 작업을 하나요?"),
      h("div", { class: "card" },
        h("label", { class: "f" }, "작업 장소", h("select", { onchange: (e) => { d.place = e.target.value; const p = places.find((x) => x.code === d.place); if (p) { if (!d.company) d.company = p.company || ""; d.workTypes = [...new Set([...d.workTypes, ...(p.workTypes || [])])]; } draw(); } },
          h("option", { value: "" }, "선택해 주세요"), places.map((p) => h("option", { value: p.code, selected: p.code === d.place }, p.name)))),
        field("작업명", "title", { maxlength: "100", placeholder: "예) 3병동 천장 배관 교체" }),
        field("업체 또는 부서", "company", { maxlength: "60" }),
        field("TBM 리더", "leader", { maxlength: "30", autocomplete: "name" }),
        h("label", { class: "f" }, "작업 내용", h("small", {}, "선택 입력"), (() => { const t = h("textarea", { maxlength: "1000", oninput: (e) => { d.work = e.target.value; keep(); } }); t.value = d.work; return t; })())),
      h("section", {}, h("h2", {}, "작업 종류 (모두 선택)"), h("div", { class: "stack" }, TBM_WORKS.map((w) =>
        h("label", { class: "pick" }, h("span", { class: "ic", "aria-hidden": "true" }, w.icon), h("span", {}, h("b", {}, w.name), h("span", { class: "muted" }, w.desc)),
          h("input", { type: "checkbox", checked: d.workTypes.includes(w.id), onchange: (e) => { d.workTypes = e.target.checked ? [...d.workTypes, w.id] : d.workTypes.filter((x) => x !== w.id); keep(); } })))))];
  }

  function stepRisk() {
    const permits = chosen().filter((w) => w.permit);
    const t = h("input", { type: "text", maxlength: "60", placeholder: "예) 좁은 통로에서 자재와 부딪힘" });
    const p = h("textarea", { maxlength: "500", placeholder: "한 줄에 하나씩 적어 주세요" });
    const e = h("div");
    return [h("h1", {}, "위험요인을 함께 읽어 주세요"),
      permits.map((w) => h("p", { class: "msg bad" }, h("b", {}, `${w.name}: ${w.permit}`))),
      h("p", { class: "muted" }, "오늘 작업과 관계없는 항목은 체크를 풀고, 가장 조심할 것 하나를 중점 위험요인으로 고르세요."),
      h("div", { class: "stack" }, d.risks.map((r) => {
        const key = h("input", { type: "radio", name: "key", checked: d.keyRisk === r.t, disabled: !r.use, onchange: () => { d.keyRisk = r.t; keep(); } });
        return h("div", { class: "risk" },
          h("label", { class: "c" }, h("input", { type: "checkbox", class: "use", checked: r.use, onchange: (ev) => { r.use = ev.target.checked; key.disabled = !r.use; if (!r.use && d.keyRisk === r.t) { d.keyRisk = ""; key.checked = false; } keep(); } }),
            h("b", {}, h("span", { class: "tag" + (r.lv === "high" ? " bad" : "") }, LEVEL[r.lv]), " " + r.t)),
          r.d && h("p", { class: "muted" }, r.d),
          h("ul", {}, r.p.map((x) => h("li", {}, x))),
          h("label", { class: "key" }, key, "중점 위험요인으로 선택"));
      })),
      h("div", { class: "card" }, h("h2", {}, "현장 위험요인 직접 추가"),
        h("label", { class: "f" }, "위험요인", t), h("label", { class: "f" }, "대책", p), e,
        h("button", { type: "button", class: "btn line", onclick: () => {
          const name = t.value.trim();
          if (!name || !lines(p.value).length) { e.replaceChildren(h("p", { class: "msg bad", role: "alert" }, "위험요인과 대책을 모두 적어 주세요.")); return; }
          if (d.risks.some((r) => r.t === name)) { e.replaceChildren(h("p", { class: "msg bad", role: "alert" }, "이미 목록에 있는 위험요인입니다.")); return; }
          d.risks.push({ t: name, lv: "high", d: "", p: lines(p.value), use: true, own: true }); const y = scrollY; draw(); scrollTo(0, y);
        } }, "목록에 추가"))];
  }

  function stepCheck() {
    const box = (list) => list.map((c) => h("label", { class: "c" }, h("input", { type: "checkbox", checked: c.ok, onchange: (e) => { c.ok = e.target.checked; keep(); } }), c.t));
    const note = h("textarea", { maxlength: "1000", oninput: (e) => { d.note = e.target.value; keep(); } });
    note.value = d.note;
    return [h("h1", {}, "작업 전에 확인하세요"),
      h("p", { class: "muted" }, "실제로 확인한 것만 체크하세요. 체크하지 않은 항목은 일지에 ‘미확인’으로 남습니다."),
      h("p", { class: "muted" }, "출력해서 가져가려면 비워 두세요. 현장에서 표시할 수 있게 빈 네모로 인쇄됩니다."),
      h("div", { class: "card" }, h("h2", {}, "보호구 착용"), h("div", {}, box(d.ppe))),
      h("div", { class: "card" }, h("h2", {}, "작업 전 확인"), h("div", {}, box(d.checks))),
      h("div", { class: "card" }, h("label", { class: "f" }, "건의·특이사항", h("small", {}, "선택 입력"), note))];
  }

  function stepSign() {
    const name = h("input", { type: "text", maxlength: "30", autocomplete: "off" });
    const pad = signPad();
    const e = h("div");
    const err = (m) => e.replaceChildren(h("p", { class: "msg bad", role: "alert" }, m));
    pendingSign = () => {
      if (!name.value.trim() && !pad.path()) return false;
      err("작성 중인 참석자가 있습니다. ‘참석자 추가’를 누르거나 이름과 서명을 지운 뒤 저장해 주세요.");
      e.scrollIntoView({ block: "center" });
      return true;
    };
    const photoBox = h("div", { class: "stack" });
    const file = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try { d.photo = await shrink(f); keep(); drawPhoto(); } catch { photoBox.append(h("p", { class: "msg bad" }, "이 사진은 읽을 수 없습니다. 다른 사진을 골라 주세요.")); }
      ev.target.value = "";
    } });
    const drawPhoto = () => photoBox.replaceChildren(...[
      d.photo && h("img", { class: "photo", src: d.photo, alt: "첨부한 TBM 사진" }),
      h("div", { class: "row" }, h("button", { type: "button", class: "btn line", onclick: () => file.click() }, d.photo ? "사진 바꾸기" : "사진 첨부하기"),
        d.photo && h("button", { type: "button", class: "link", onclick: () => { d.photo = null; keep(); drawPhoto(); } }, "사진 빼기"))].filter(Boolean));
    drawPhoto();
    const missing = [...d.ppe, ...d.checks].filter((c) => !c.ok).length;
    return [h("h1", {}, "참석자 서명을 받으세요"),
      paperCard(),
      h("h2", {}, "이 화면에서 서명받기"),
      missing > 0 && h("p", { class: "msg bad" }, `확인하지 않은 항목이 ${missing}개 있습니다. 그대로 저장하면 ‘미확인’으로 남습니다.`),
      h("div", { class: "msg info" }, h("p", {}, "중점 위험요인: ", h("b", {}, d.keyRisk))),
      h("div", { class: "card" }, h("h2", {}, `참석자 ${d.attendees.length}명`),
        d.attendees.length > 0 && h("div", {}, d.attendees.map((a, i) => h("div", { class: "person" }, h("b", {}, a.name), sigSvg(a.sig),
          h("button", { type: "button", class: "link", "aria-label": a.name + " 빼기", onclick: () => { d.attendees.splice(i, 1); draw(); } }, "빼기")))),
        h("label", { class: "f" }, "이름", name),
        h("div", { class: "stack" }, h("b", {}, "서명"), pad.el, h("button", { type: "button", class: "link", onclick: pad.clear }, "서명 지우기")),
        h("p", { class: "muted" }, "이름과 서명은 TBM 실시를 증명하는 용도로만 보관합니다."), e,
        h("button", { type: "button", class: "btn line", onclick: () => {
          const n = name.value.trim();
          if (!n) return err("이름을 입력해 주세요.");
          if (!pad.path()) return err("서명란에 서명해 주세요.");
          if (d.attendees.length >= 100) return err("한 번에 100명까지 등록할 수 있습니다.");
          d.attendees.push({ name: n, sig: pad.path() }); const y = scrollY; draw(); scrollTo(0, y);
        } }, "참석자 추가")),
      h("div", { class: "card" }, h("h2", {}, "TBM 사진 (선택)"), h("p", { class: "muted" }, "환자나 진료기록이 찍히지 않게 해 주세요."), photoBox, file)];
  }

  function signPad() {
    const path = svg("path", { fill: "none", stroke: "#111", "stroke-width": "3", "stroke-linecap": "round", "stroke-linejoin": "round" });
    const el = svg("svg", { viewBox: "0 0 300 120", class: "pad", role: "img", "aria-label": "서명란" }, path);
    let s = "", last = null;
    const pt = (e) => { const r = el.getBoundingClientRect(); const c = (v, m) => Math.max(0, Math.min(m, Math.round(v))); return [c((e.clientX - r.left) / r.width * 300, 300), c((e.clientY - r.top) / r.height * 120, 120)]; };
    const add = (cmd, p) => { if (s.length < 5000) { s += `${cmd}${p[0]} ${p[1]}`; path.setAttribute("d", s); last = p; } };
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* 캡처가 안 돼도 그릴 수 있습니다 */ } add("M", pt(e)); });
    el.addEventListener("pointermove", (e) => { if (!last) return; const p = pt(e); if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) >= 2) add("L", p); });
    for (const n of ["pointerup", "pointercancel"]) el.addEventListener(n, () => { last = null; });
    return { el, path: () => (s.includes("L") ? s : ""), clear: () => { s = ""; last = null; path.setAttribute("d", ""); } };
  }

  // 긴 변 1024px, 약 220KB 이하 JPEG 로 줄입니다.
  async function shrink(f) {
    const img = await createImageBitmap(f);
    const k = Math.min(1, 1024 / Math.max(img.width, img.height));
    const c = h("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    let q = 0.8, out = c.toDataURL("image/jpeg", q);
    while (out.length > 300000 && q > 0.25) { q -= 0.12; out = c.toDataURL("image/jpeg", q); }
    return out;
  }

  const content = () => ({
    place: d.place, title: d.title.trim(), company: d.company.trim(), leader: d.leader.trim(), work: d.work.trim(), workTypes: d.workTypes,
    keyRisk: d.keyRisk, risks: d.risks.filter((r) => r.use).map(({ t, lv, p }) => ({ t, lv, p })), ppe: d.ppe, checks: d.checks, note: d.note.trim(), attendees: d.attendees
  });

  // 종이로 서명받을 때 쓰는 한글 파일. 참석자 칸은 비워 둡니다.
  function paperCard() {
    const count = h("select", {}, [10, 20, 30, 40].map((n) => h("option", { value: String(n), selected: n === 20 }, `${n}명`)));
    const out = h("div", { role: "status" });
    return h("div", { class: "card" }, h("h2", {}, "출력해서 종이로 서명받기"),
      h("p", {}, "입력한 내용으로 한글 파일을 만듭니다. 일시와 참석자 이름·서명 칸은 비어 있어 현장에서 손으로 쓰면 됩니다."),
      h("label", { class: "f" }, "서명 칸 수", count),
      h("button", { type: "button", class: "btn", id: "hwpx", onclick: () => {
        try {
          const t = { ...content(), placeName: (places.find((x) => x.code === d.place) || {}).name || "" };
          const name = TbmHwpx.fileName(t), url = URL.createObjectURL(TbmHwpx.build(t, Number(count.value)));
          const a = h("a", { href: url, download: name });
          document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          out.replaceChildren(h("p", { class: "msg ok" }, `한글 파일을 내려받았습니다: ${name}`));
        } catch (e) { out.replaceChildren(h("p", { class: "msg bad" }, "한글 파일을 만들지 못했습니다. 새로고침한 뒤 ‘이어서 작성’을 눌러 다시 시도해 주세요.")); console.error(e); }
      } }, "한글 파일 받기"), out,
      h("p", { class: "muted" }, "종이로 서명받은 TBM은 이 앱의 TBM 기록에 남지 않습니다. 서명한 종이를 보관해 주세요."));
  }

  async function submit() {
    if (pendingSign()) return;
    if (!d.attendees.length) return draw("참석자를 한 명 이상 추가해 주세요.");
    const btn = $("#submit");
    btn.disabled = true; btn.textContent = "저장하고 있습니다…";
    const data = content();
    try {
      const saved = await Store.tbmAdd(data, d.photo);
      const full = { ...data, ...saved, photo: d.photo };
      localStorage.removeItem(DRAFT);
      go(h("div", { class: "msg ok no-print" }, h("p", {}, h("b", {}, "TBM을 저장했습니다. 안전하게 작업하세요."))), tbmReport(full),
        h("div", { class: "nav no-print" }, h("a", { class: "btn line", href: "tbm.html" }, "처음으로"), h("button", { type: "button", class: "btn", onclick: () => print() }, "일지 인쇄·PDF 저장")));
    } catch (e) { draw(e.message); }
  }

  load();
})();
