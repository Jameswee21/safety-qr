// 관리자 화면
(function () {
  const app = $("#app");
  let role = "", tab = "patrol", places = [];
  const show = (...kids) => app.replaceChildren(...[modeBanner(), ...kids].flat().filter(Boolean));
  const daysAgo = (n) => ymd(Date.now() - n * 86400000);

  // ---------- 로그인 ----------
  function login(msg) {
    const acc = h("select", {}, Object.entries(APP_CONFIG.accounts).map(([k, v]) => h("option", { value: k }, v.label)));
    const pw = h("input", { type: "password", required: true, autocomplete: "current-password" });
    const err = h("div", {}, msg && h("p", { class: "msg bad", role: "alert" }, msg));
    const btn = h("button", { class: "btn" }, "로그인");
    show(h("form", { class: "card", style: "max-width:420px;width:100%;margin:auto", onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true;
      try { role = await Store.signIn(acc.value, pw.value); home(); }
      catch (x) { err.replaceChildren(h("p", { class: "msg bad", role: "alert" }, x.message)); btn.disabled = false; }
    } }, h("h1", {}, "관리자 로그인"), h("label", { class: "f" }, "계정", acc),
      h("label", { class: "f" }, "비밀번호", Store.demoHint && h("small", {}, Store.demoHint), pw), err, btn));
  }

  // ---------- 틀 ----------
  const TABS = { patrol: ["순찰 기록", patrolTab], tbm: ["TBM 기록", tbmTab], place: ["장소 관리", placeTab], qr: ["QR 인쇄", qrTab], set: ["설정", setTab] };
  let panel;
  async function home() {
    try { places = await Store.places(); } catch (e) { return handle(e, () => show(errorBox(e, home))); }
    panel = h("div", { class: "stack", role: "tabpanel" });
    const btns = Object.entries(TABS).filter(([k]) => k !== "set" || Store.canEdit(role)).map(([k, [name]]) =>
      h("button", { type: "button", role: "tab", "aria-selected": String(k === tab), onclick: () => { tab = k; btns.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.k === k))); TABS[k][1](); }, "data-k": k }, name));
    show(h("div", { class: "row no-print", style: "justify-content:space-between" }, h("h1", {}, "안전 기록 관리"),
      h("button", { type: "button", class: "btn line small", onclick: async () => { await Store.signOut(); role = ""; login(); } }, "로그아웃")),
      h("div", { class: "tabs", role: "tablist" }, btns), panel);
    TABS[tab][1]();
  }
  function handle(e, other) {
    if (e.code === "expired" || e.code === "42501") { role = ""; login(e.message); } else other();
  }
  // 늦게 도착한 응답이 다른 탭을 덮어쓰지 않게 합니다.
  let ticket = 0;
  async function fill(box, job) {
    const mine = ++ticket;
    box.replaceChildren(h("p", { class: "muted" }, "불러오는 중입니다…"));
    try { const out = await job(); if (mine === ticket) box.replaceChildren(...[out].flat().filter(Boolean)); }
    catch (e) { if (mine === ticket) handle(e, () => box.replaceChildren(errorBox(e, () => fill(box, job)))); }
  }

  // 엑셀에서 열리는 CSV. = + - @ 로 시작하는 값은 수식으로 실행되지 않게 막습니다.
  function csv(name, head, rows) {
    const cell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"', '""') + '"'; };
    const url = URL.createObjectURL(new Blob(["\ufeff" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function range(run) {
    const from = h("input", { type: "date", value: daysAgo(6) }), to = h("input", { type: "date", value: ymd() });
    [from, to].forEach((x) => x.addEventListener("change", run));
    return { from, to, ok: () => from.value && to.value && from.value <= to.value };
  }
  const badRange = () => h("p", { class: "msg bad" }, "시작일이 종료일보다 늦지 않게 골라 주세요.");
  const table = (head, rows) => h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), h("tbody", {}, rows)));

  // ---------- 순찰 ----------
  let patrolKeep = {};   // 수정·삭제하고 돌아와도 고른 조건을 유지합니다
  const PFIELD = { name: "순찰자", result: "결과", checks: "점검 항목", memo: "특이사항" };
  const patrolLog = (x) => (x.edits || []).map((e) => `${fmtFull(e.at)} 마스터 수정 (${(e.fields || []).map((k) => PFIELD[k]).filter(Boolean).join(", ")}) - 사유: ${e.reason}`);
  function patrolTab(msg) {
    const today = h("div", { class: "today" }), out = h("div", { class: "stack" });
    let rows = [];
    const targets = places.filter((p) => p.patrol);
    const names = [...new Set([...targets.map((p) => p.name)])];
    const sel = h("select", { onchange: draw }, h("option", { value: "" }, "전체 장소"), names.map((n) => h("option", { value: n }, n)));
    const res = h("select", { onchange: draw }, h("option", { value: "" }, "전체 결과"), Object.entries(RESULT).map(([k, v]) => h("option", { value: k }, v)));
    const r = range(run), fix = Store.canFix(role);
    if (patrolKeep.from) { r.from.value = patrolKeep.from; r.to.value = patrolKeep.to; sel.value = patrolKeep.place; res.value = patrolKeep.result; }
    const remember = () => { patrolKeep = { from: r.from.value, to: r.to.value, place: sel.value, result: res.value }; };
    const picked = () => rows.filter((x) => (!sel.value || x.placeName === sel.value) && (!res.value || x.result === res.value));
    const badText = (x) => x.checks.filter((c) => c.ok === false).map((c) => c.t).join(", ");
    const view = () => {
      const list = picked();
      return [h("p", { class: "muted" }, `${list.length}건`), list.length
        ? table(["순찰 일시", "장소", "순찰자", "결과", "이상 항목·특이사항", fix && ""].filter((v) => v !== false), list.map((x) => h("tr", {}, h("td", { class: "n" }, fmtFull(x.at)), h("td", { class: "w" }, x.placeName), h("td", { class: "w" }, x.name),
          h("td", {}, h("span", { class: "tag " + x.result }, RESULT[x.result])), h("td", {}, [badText(x), x.memo].filter(Boolean).join(" / "), patrolLog(x).map((s) => h("div", { class: "muted" }, s))),
          fix && h("td", {}, h("div", { class: "row", style: "flex-wrap:nowrap" }, h("button", { type: "button", class: "btn line small", onclick: () => patrolEdit(x) }, "수정"),
            h("button", { type: "button", class: "btn red small", onclick: () => patrolRemove(x) }, "삭제"))))))
        : h("p", { class: "empty" }, "이 기간에 순찰 기록이 없습니다.")];
    };
    function draw() { remember(); out.replaceChildren(...view()); }
    function run() {
      if (!r.ok()) { out.replaceChildren(badRange()); return; }
      remember();
      fill(out, async () => {
        const [all, day] = await Promise.all([Store.patrols(r.from.value, r.to.value), Store.patrols(ymd(), ymd())]);
        rows = all;
        today.replaceChildren(...targets.filter((p) => p.active !== false).map((p) => {
          const mine = day.filter((x) => x.place === p.code);
          return h("div", { class: "card" }, h("span", {}, `${p.icon || ""} ${p.name}`), h("b", {}, mine.length ? `오늘 ${mine.length}회` : "오늘 기록 없음"),
            h("span", { class: "muted" }, mine.length ? `마지막 ${fmtTime(mine[0].at)} ${mine[0].name}` : "아직 순찰하지 않았습니다"),
            mine.some((x) => x.result === "bad") && h("span", { class: "tag bad", style: "justify-self:start" }, "이상 있음"));
        }));
        return view();
      });
    }
    panel.replaceChildren(...[typeof msg === "string" && h("p", { class: "msg ok", role: "status" }, msg), today, h("div", { class: "bar" }, h("label", { class: "f" }, "시작일", r.from), h("label", { class: "f" }, "종료일", r.to), h("label", { class: "f" }, "장소", sel), h("label", { class: "f" }, "결과", res),
      h("button", { type: "button", class: "btn line small", onclick: () => csv(`순찰기록_${r.from.value}_${r.to.value}.csv`, ["순찰일시", "장소", "순찰자", "결과", "이상항목", "특이사항", "점검저장일시", "수정이력"],
        picked().map((x) => [fmtFull(x.at), x.placeName, x.name, RESULT[x.result], badText(x), x.memo, x.finishedAt ? fmtFull(x.finishedAt) : "", patrolLog(x).join(" / ")])) }, "엑셀용 파일 받기")), out].filter(Boolean));
    run();
  }

  const patrolHead = (x) => h("p", {}, h("b", {}, `${x.placeName} / ${x.name}`), h("span", { class: "muted", style: "display:block" }, fmtFull(x.at)));
  function patrolRemove(x) {
    reasonForm(() => patrolTab(), "순찰 기록 삭제", h("div", { class: "card" }, patrolHead(x),
      h("p", { class: "msg bad" }, "삭제하면 목록에서 사라지고, 이 화면에서는 되돌릴 수 없습니다. 원본은 증빙을 위해 DB와 백업에 남습니다.")),
      "삭제", "red", "예) 시험 삼아 스캔함", async (why) => { await Store.patrolDelete(x.id, why); patrolTab(`${x.placeName} / ${x.name} 순찰 기록을 삭제했습니다.`); });
  }

  function patrolEdit(x) {
    const p = { name: x.name, result: x.result, memo: x.memo || "", checks: x.checks.map((c) => c.ok) };
    const name = h("input", { type: "text", value: p.name, maxlength: "30", oninput: (e) => { p.name = e.target.value; } });
    const memo = h("textarea", { maxlength: "1000", oninput: (e) => { p.memo = e.target.value; } }); memo.value = p.memo;
    const result = h("select", { onchange: (e) => { p.result = e.target.value; } }, Object.entries(RESULT).filter(([k]) => k !== "scan" || x.result === "scan").map(([k, v]) => h("option", { value: k, selected: k === p.result }, v)));
    const mark = (i, v, label, cls) => h("label", { class: cls }, h("input", { type: "radio", name: "c" + i, checked: p.checks[i] === v, onchange: () => {
      p.checks[i] = v;   // 항목을 바꾸면 결과도 순찰 화면과 같은 규칙으로 맞춥니다
      p.result = p.checks.includes(false) ? "bad" : "ok"; result.value = p.result;
    } }), label);
    reasonForm(() => patrolTab(), "순찰 기록 수정", [
      h("p", { class: "msg info" }, "순찰 일시와 장소는 QR을 스캔한 증거라 고칠 수 없습니다. 고치기 전 내용은 DB에 남고, 수정 일시와 사유가 목록에 표시됩니다."),
      h("div", { class: "card" }, patrolHead(x), h("div", { class: "two" }, h("label", { class: "f" }, "순찰자", name), h("label", { class: "f" }, "결과", result)),
        x.checks.length > 0 && h("div", {}, x.checks.map((c, i) => h("div", { class: "chk", role: "radiogroup", "aria-label": c.t }, h("span", {}, c.t), h("span", { class: "seg" }, mark(i, true, "정상", ""), mark(i, false, "이상", "no"))))),
        h("label", { class: "f" }, "특이사항", memo))],
      "수정 저장", "", "예) 순찰자 이름 오타 수정", async (why) => {
        if (!p.name.trim()) throw new Error("순찰자 이름을 입력해 주세요.");
        if (p.result !== "bad" && p.checks.includes(false)) throw new Error("이상으로 표시한 항목이 있으면 결과도 ‘이상’이어야 합니다.");
        await Store.patrolUpdate(x.id, x.rev, { ...p, name: p.name.trim(), memo: p.memo.trim() }, why);
        patrolTab("수정했습니다.");
      });
  }

  // ---------- TBM ----------
  const workNames = (ids) => (ids || []).map((id) => (TBM_WORKS.find((w) => w.id === id) || { name: id }).name).join(", ");
  let tbmDays = null;   // 일지를 보고 돌아와도 고른 기간을 유지합니다
  function tbmTab(msg) {
    const out = h("div", { class: "stack" });
    let rows = [];
    const r = range(run);
    if (tbmDays) [r.from.value, r.to.value] = tbmDays;
    function run() {
      if (!r.ok()) { out.replaceChildren(badRange()); return; }
      tbmDays = [r.from.value, r.to.value];
      fill(out, async () => {
        rows = await Store.tbms(r.from.value, r.to.value);
        if (!rows.length) return h("p", { class: "empty" }, "이 기간에 TBM 기록이 없습니다.");
        return [h("p", { class: "muted" }, `${rows.length}건`), table(["실시 일시", "장소", "작업명", "업체", "리더", "인원", "중점 위험요인", ""], rows.map((x) => h("tr", {}, h("td", { class: "n" }, fmtFull(x.at)), h("td", {}, x.placeName), h("td", {}, x.title), h("td", {}, x.company), h("td", {}, x.leader), h("td", {}, x.headcount + "명"), h("td", {}, x.keyRisk),
          h("td", {}, h("button", { type: "button", class: "btn line small", onclick: () => detail(x.id) }, "일지 보기")))))];
      });
    }
    panel.replaceChildren(...[typeof msg === "string" && h("p", { class: "msg ok", role: "status" }, msg), h("div", { class: "bar" }, h("label", { class: "f" }, "시작일", r.from), h("label", { class: "f" }, "종료일", r.to),
      h("button", { type: "button", class: "btn line small", onclick: () => csv(`TBM기록_${r.from.value}_${r.to.value}.csv`, ["실시일시", "장소", "작업명", "업체", "리더", "참석인원", "작업종류", "중점위험요인"],
        rows.map((x) => [fmtFull(x.at), x.placeName, x.title, x.company, x.leader, x.headcount, workNames(x.workTypes), x.keyRisk])) }, "엑셀용 파일 받기")), out].filter(Boolean));
    run();
  }

  function detail(id, msg) {
    const box = h("div", { class: "stack" }), tools = h("div", { class: "row" });
    panel.replaceChildren(...[h("div", { class: "row no-print" }, h("button", { type: "button", class: "btn line small", onclick: () => tbmTab() }, "목록으로"), h("button", { type: "button", class: "btn small", onclick: () => print() }, "인쇄·PDF 저장"), tools),
      msg && h("p", { class: "msg ok no-print", role: "status" }, msg), box].filter(Boolean));
    fill(box, async () => {
      const t = await Store.tbm(id);
      if (!t) return h("p", { class: "empty" }, "일지를 찾을 수 없습니다.");
      if (Store.canFix(role)) tools.replaceChildren(h("button", { type: "button", class: "btn line small", onclick: () => tbmEdit(t) }, "수정"),
        h("button", { type: "button", class: "btn red small", onclick: () => tbmRemove(t) }, "삭제"));
      return tbmReport(t);
    });
    scrollTo(0, 0);
  }

  // 수정·삭제 공통: 사유를 받고 저장합니다. 마스터에게만 버튼이 보이고 DB에서도 다시 확인합니다.
  function reasonForm(back, title, body, label, cls, hint, job) {
    ticket++;
    const reason = h("input", { type: "text", maxlength: "200", placeholder: hint });
    const err = h("div"), btn = h("button", { class: "btn " + cls }, label);
    panel.replaceChildren(h("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      if (!reason.value.trim()) { err.replaceChildren(h("p", { class: "msg bad", role: "alert" }, "사유를 입력해 주세요.")); reason.focus(); return; }
      btn.disabled = true;
      try { await job(reason.value.trim()); scrollTo(0, 0); }
      catch (x) { handle(x, () => { err.replaceChildren(errorBox(x)); btn.disabled = false; }); }
    } }, h("h2", {}, title), body, h("div", { class: "card" }, h("label", { class: "f" }, "사유", h("small", {}, "이력에 남습니다"), reason)), err,
      h("div", { class: "nav" }, h("button", { type: "button", class: "btn line", onclick: back }, "취소"), btn)));
    scrollTo(0, 0);
  }

  function tbmRemove(t) {
    reasonForm(() => detail(t.id), "TBM 기록 삭제", h("div", { class: "card" },
      h("p", {}, h("b", {}, t.title), h("span", { class: "muted", style: "display:block" }, `${fmtFull(t.at)} / ${t.placeName} / 참석자 ${t.attendees.length}명`)),
      h("p", { class: "msg bad" }, "삭제하면 목록과 일지에서 사라지고, 이 화면에서는 되돌릴 수 없습니다. 원본은 증빙을 위해 DB와 백업에 남습니다.")),
      "삭제", "red", "예) 시험 삼아 등록함", async (why) => { await Store.tbmDelete(t.id, why); tbmTab(`‘${t.title}’ 기록을 삭제했습니다.`); });
  }

  function tbmEdit(t) {
    const p = { place: t.place, title: t.title, company: t.company || "", leader: t.leader, work: t.work || "", note: t.note || "", keyRisk: t.keyRisk || "",
      ppe: (t.ppe || []).map((c) => !!c.ok), checks: (t.checks || []).map((c) => !!c.ok), attendees: t.attendees.map((a, i) => ({ i, name: a.name })) };
    const text = (label, key, max) => h("label", { class: "f" }, label, h("input", { type: "text", value: p[key], maxlength: String(max), oninput: (e) => { p[key] = e.target.value; } }));
    const area = (label, key) => { const x = h("textarea", { maxlength: "1000", oninput: (e) => { p[key] = e.target.value; } }); x.value = p[key]; return h("label", { class: "f" }, label, x); };
    const pick = (label, key, options) => h("label", { class: "f" }, label, h("select", { onchange: (e) => { p[key] = e.target.value; } }, options.map(([v, name]) => h("option", { value: v, selected: v === p[key] }, name))));
    const marks = (label, key) => h("fieldset", {}, h("legend", {}, label), h("div", { class: "two" }, (t[key] || []).map((c, i) =>
      h("label", { class: "c" }, h("input", { type: "checkbox", checked: p[key][i], onchange: (e) => { p[key][i] = e.target.checked; } }), c.t))));
    const sites = places.filter((x) => x.tbm && x.code !== t.place).map((x) => [x.code, x.name]);
    const risks = [...new Set([p.keyRisk, ...(t.risks || []).map((r) => r.t)])].map((x) => [x, x || "선택 안 함"]);
    const people = h("div");
    const drawPeople = () => people.replaceChildren(...p.attendees.map((a) => h("div", { class: "person" },
      h("input", { type: "text", value: a.name, maxlength: "30", "aria-label": "참석자 이름", oninput: (e) => { a.name = e.target.value; } }), sigSvg(t.attendees[a.i].sig),
      h("button", { type: "button", class: "link", disabled: p.attendees.length < 2, "aria-label": a.name + " 빼기", onclick: () => { p.attendees = p.attendees.filter((x) => x !== a); drawPeople(); } }, "빼기"))));
    drawPeople();
    reasonForm(() => detail(t.id), "TBM 기록 수정", [
      h("p", { class: "msg info" }, "실시 일시, 작업 종류, 위험요인과 대책, 서명, 사진은 당시 기록이라 고칠 수 없습니다. 고치기 전 내용은 DB에 남고, 수정 일시와 사유가 일지에 표시됩니다."),
      h("div", { class: "card" }, h("div", { class: "two" }, text("작업명", "title", 100), pick("장소", "place", [[t.place, t.placeName], ...sites]), text("업체 또는 부서", "company", 60), text("TBM 리더", "leader", 30), pick("중점 위험요인", "keyRisk", risks)),
        area("작업 내용", "work"), area("건의·특이사항", "note")),
      marks("보호구", "ppe"), marks("작업 전 확인", "checks"),
      h("fieldset", {}, h("legend", {}, "참석자"), h("p", { class: "muted" }, "이름을 고치거나 뺄 수 있습니다. 서명이 필요하므로 새로 추가할 수는 없습니다."), people)],
      "수정 저장", "", "예) 업체명 오타 수정", async (why) => {
        const s = (x) => x.trim();
        if (!s(p.title) || !s(p.leader)) throw new Error("작업명과 TBM 리더를 입력해 주세요.");
        if (p.attendees.some((a) => !s(a.name))) throw new Error("이름이 비어 있는 참석자가 있습니다.");
        await Store.tbmUpdate(t.id, t.rev, { ...p, title: s(p.title), company: s(p.company), leader: s(p.leader), work: s(p.work), note: s(p.note), attendees: p.attendees.map((a) => ({ i: a.i, name: s(a.name) })) }, why);
        detail(t.id, "수정했습니다.");
      });
  }

  // ---------- 장소 ----------
  function placeTab(msg) {
    ticket++;
    const edit = Store.canEdit(role);
    panel.replaceChildren(...[
      typeof msg === "string" && h("p", { class: "msg ok", role: "status" }, msg),
      edit && h("div", { class: "row" }, h("button", { type: "button", class: "btn small", onclick: () => editor(null, false) }, "장소 추가"), h("button", { type: "button", class: "btn line small", onclick: () => editor(null, true) }, "공사 현장 추가")),
      h("p", { class: "muted" }, "순찰 구역을 늘리려면 장소를 열어 ‘순찰 기록’을 켜세요. 이미 붙인 QR은 그대로 쓸 수 있습니다."),
      table(["장소", "분류", "순찰", "TBM", "상태", ""], places.map((p) => h("tr", {}, h("td", {}, `${p.icon || ""} ${p.name}`, p.location && h("div", { class: "muted" }, p.location)), h("td", {}, p.category),
        h("td", {}, p.patrol && h("span", { class: "tag ok" }, "켜짐")), h("td", {}, p.tbm && h("span", { class: "tag ok" }, "켜짐")), h("td", {}, p.active === false ? h("span", { class: "tag off" }, "사용 안 함") : "사용 중"),
        h("td", {}, edit && h("button", { type: "button", class: "btn line small", "aria-label": p.name + " 수정", onclick: () => editor(p, false) }, "수정")))))].filter(Boolean));
  }

  function editor(src, site) {
    const p = structuredClone(src || { name: "", icon: site ? "🚧" : "⚠️", category: site ? "공사 현장" : "시설·기계", location: "", access: site ? "작업 관계자 외 출입금지. 작업 시작 전 TBM을 진행하세요." : "관계자 외 출입금지.",
      patrol: false, tbm: site, active: true, hazards: [], ppe: site ? ["안전모", "안전화"] : [], checks: [], emergency: ["작업을 멈추고 주변 사람을 대피시킵니다", "원내 응급 호출과 119 신고 후 안전관리자에게 알립니다"], basis: [], workTypes: site ? ["hospital"] : [],
      sort: Math.max(0, ...places.map((x) => x.sort || 0)) + 10 });
    const code = src ? src.code : (site ? "w-" : "p-") + Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("") + Date.now().toString(36).slice(-3);
    const text = (label, key, attrs) => h("label", { class: "f" }, label, h("input", { type: "text", value: p[key] || "", maxlength: "200", ...attrs, oninput: (e) => { p[key] = e.target.value; } }));
    const area = (label, key, hint) => { const t = h("textarea", { oninput: (e) => { p[key] = lines(e.target.value); } }); t.value = (p[key] || []).join("\n"); return h("label", { class: "f" }, label, h("small", {}, hint || "한 줄에 하나씩"), t); };
    const check = (label, key) => h("label", { class: "c" }, h("input", { type: "checkbox", checked: !!p[key], onchange: (e) => { p[key] = e.target.checked; sync(); } }), label);
    p.contact ||= { name: "", tel: "" };
    p.hazards ||= []; p.workTypes ||= [];

    const hzBox = h("div", { class: "stack" });
    const drawHz = () => hzBox.replaceChildren(...p.hazards.map((z, i) => {
      const prev = h("textarea", { oninput: (e) => { z.p = lines(e.target.value); } }); prev.value = (z.p || []).join("\n");
      const desc = h("textarea", { style: "min-height:64px", oninput: (e) => { z.d = e.target.value; } }); desc.value = z.d || "";
      return h("fieldset", {}, h("legend", {}, `위험요소 ${i + 1}`),
        h("div", { class: "two" }, h("label", { class: "f" }, "이름", h("input", { type: "text", maxlength: "60", value: z.t, oninput: (e) => { z.t = e.target.value; } })),
          h("label", { class: "f" }, "위험 정도", h("select", { onchange: (e) => { z.lv = e.target.value; } }, h("option", { value: "high", selected: z.lv === "high" }, "중대 (사망·중상 위험)"), h("option", { value: "mid", selected: z.lv !== "high" }, "주의 (부상·질병 위험)")))),
        h("label", { class: "f" }, "설명", desc), h("label", { class: "f" }, "예방방법", h("small", {}, "한 줄에 하나씩"), prev),
        h("button", { type: "button", class: "link", onclick: () => { p.hazards.splice(i, 1); drawHz(); } }, "이 위험요소 빼기"));
    }));
    drawHz();

    const siteBox = h("fieldset", {}, h("legend", {}, "공사·작업 정보"),
      h("div", { class: "two" }, text("업체명", "company"), text("시작일", "start", { type: "date" }), text("종료일", "end", { type: "date" })),
      h("p", {}, h("b", {}, "진행하는 작업 종류 "), h("span", { class: "muted" }, "고른 작업의 위험요인이 QR 화면과 TBM에 자동으로 나옵니다.")),
      h("div", { class: "two" }, TBM_WORKS.map((w) => h("label", { class: "c" }, h("input", { type: "checkbox", checked: p.workTypes.includes(w.id), onchange: (e) => { p.workTypes = e.target.checked ? [...p.workTypes, w.id] : p.workTypes.filter((x) => x !== w.id); } }), w.name))));
    const checksBox = area("순찰 점검 항목", "checks", "한 줄에 하나씩. 순찰자가 정상/이상으로 표시합니다");
    const sync = () => { siteBox.hidden = !p.tbm; checksBox.hidden = !p.patrol; };
    const err = h("div"), btn = h("button", { class: "btn" }, "저장");
    const cats = [...new Set(places.map((x) => x.category).filter(Boolean))];

    panel.replaceChildren(h("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      const bad = !p.name.trim() ? "장소 이름을 입력해 주세요." : p.hazards.some((z) => !z.t.trim()) ? "이름이 비어 있는 위험요소가 있습니다." : "";
      if (bad) { err.replaceChildren(h("p", { class: "msg bad", role: "alert" }, bad)); return; }
      btn.disabled = true;
      const { code: _drop, ...data } = p;
      if (!data.contact.tel.trim()) delete data.contact;
      try { await Store.placeSave(code, { ...data, name: p.name.trim() }); places = await Store.places(); placeTab(`‘${p.name.trim()}’ 저장했습니다.` + (src ? "" : " QR 인쇄 탭에서 QR을 출력하세요.")); scrollTo(0, 0); }
      catch (x) { handle(x, () => { err.replaceChildren(errorBox(x)); btn.disabled = false; }); }
    } },
      h("h2", {}, src ? p.name + " 수정" : site ? "공사 현장 추가" : "장소 추가"),
      h("div", { class: "card" }, h("div", { class: "two" }, text("이름", "name", { maxlength: "40" }), text("위치", "location", { placeholder: "예) 본관 지하 1층" }), text("분류", "category", { list: "cats" }), text("아이콘(이모지)", "icon", { maxlength: "8" })),
        h("datalist", { id: "cats" }, cats.map((c) => h("option", { value: c }))), text("출입 안내", "access"),
        h("div", { class: "two" }, h("label", { class: "f" }, "담당 연락처 이름", h("input", { type: "text", value: p.contact.name, maxlength: "30", oninput: (e) => { p.contact.name = e.target.value; } })),
          h("label", { class: "f" }, "전화·내선", h("input", { type: "tel", value: p.contact.tel, maxlength: "20", oninput: (e) => { p.contact.tel = e.target.value; } }))),
        h("div", {}, check("순찰 기록 (QR을 스캔하면 순찰 시각을 남깁니다)", "patrol"), check("TBM 진행 (공사·작업 현장)", "tbm"), check("사용 중 (끄면 QR 화면과 목록에서 숨깁니다. 기록은 남습니다)", "active"))),
      siteBox, h("h3", {}, "위험요소와 예방방법"), hzBox, h("button", { type: "button", class: "btn line", onclick: () => { p.hazards.push({ t: "", lv: "high", d: "", p: [] }); drawHz(); } }, "위험요소 추가"),
      h("div", { class: "card" }, checksBox, area("필요한 보호구", "ppe"), area("사고가 났을 때 행동", "emergency", "순서대로 한 줄에 하나씩"), area("법적 근거", "basis")),
      err, h("div", { class: "nav" }, h("button", { type: "button", class: "btn line", onclick: () => placeTab() }, "취소"), btn)));
    sync(); scrollTo(0, 0);
  }

  // ---------- QR ----------
  function qrTab() {
    ticket++;
    const base = (APP_CONFIG.publicUrl || new URL(".", location.href).href).replace(/\/?$/, "/");
    const onlyHere = /^(file:|https?:\/\/(localhost|127\.|\[::1\]))/.test(base);
    const live = places.filter((p) => p.active !== false);
    const on = new Set(live.filter((p) => p.patrol).map((p) => p.code));
    const out = h("div", { class: "labels" });
    const count = h("span", { class: "muted" });
    const size = h("select", { onchange: () => draw() }, h("option", { value: "" }, "A4 한 장에 4개"), h("option", { value: "big" }, "A4 한 장에 1개"));
    const printBtn = h("button", { type: "button", class: "btn small", onclick: () => print() }, "인쇄");
    function draw() {
      const list = live.filter((p) => on.has(p.code));
      out.className = "labels " + size.value;
      count.textContent = `${list.length}곳 선택`;
      printBtn.disabled = !list.length;
      out.replaceChildren(...list.map((p) => {
        // 실제 작업의 위험을 병원 공통 위험보다 앞에, 작업마다 하나씩 먼저 보여 줍니다.
        const works = TBM_WORKS.filter((w) => (p.workTypes || []).includes(w.id)).sort((a, b) => (a.id === "hospital") - (b.id === "hospital"));
        const high = (list) => (list || []).filter((z) => z.lv === "high");
        const hz = [...new Set([...high(p.hazards), ...works.map((w) => high(w.hazards)[0]).filter(Boolean), ...works.flatMap((w) => high(w.hazards))])].slice(0, 3);
        return h("div", { class: "label" }, h("div", { class: "hd" }, p.tbm ? "작업구역 안전안내" : "위험구역 안전안내", h("strong", {}, p.name), p.location && h("span", {}, p.location)),
          qrSvg(`${base}place.html?c=${encodeURIComponent(p.code)}&s=1`),
          hz.length > 0 && h("p", { class: "rk" }, hz.map((z) => z.t).join(" · ")),
          h("p", { class: "gd" }, h("b", {}, "휴대폰 카메라로 스캔하세요"), h("br"), p.patrol ? "순찰 담당자는 스캔하면 순찰 시각이 기록됩니다" : p.tbm ? "작업 전 이 화면에서 TBM을 진행하세요" : "위험요소와 예방방법을 볼 수 있습니다", APP_CONFIG.orgName && h("br"), APP_CONFIG.orgName));
      }));
    }
    const boxes = live.map((p) => h("label", { class: "c" }, h("input", { type: "checkbox", checked: on.has(p.code), onchange: (e) => { e.target.checked ? on.add(p.code) : on.delete(p.code); draw(); } }), p.name));
    const all = (v) => { live.forEach((p) => (v ? on.add(p.code) : on.delete(p.code))); boxes.forEach((b) => { b.querySelector("input").checked = v; }); draw(); };
    panel.replaceChildren(...[
      onlyHere && h("div", { class: "msg bad no-print" }, h("p", {}, h("b", {}, "아직 붙이면 안 되는 QR입니다.")), h("p", {}, `지금 주소(${base})는 이 PC에서만 열립니다. 인터넷에 올린 주소의 관리자 화면에서 인쇄하세요.`)),
      Store.mode === "demo" && !onlyHere && h("p", { class: "msg bad no-print" }, "시험 모드의 장소 목록입니다. 붙일 QR은 인터넷에 올린 주소의 관리자 화면에서 인쇄하세요."),
      h("fieldset", { class: "no-print" }, h("legend", {}, "인쇄할 장소"), h("div", { class: "row" }, h("button", { type: "button", class: "btn line small", onclick: () => all(true) }, "모두 선택"), h("button", { type: "button", class: "btn line small", onclick: () => all(false) }, "모두 해제")), h("div", { class: "two" }, boxes)),
      h("div", { class: "bar no-print" }, h("label", { class: "f" }, "크기", size), printBtn, count), out].filter(Boolean));
    draw();
  }

  // ---------- 설정 ----------
  function setTab() {
    ticket++;
    const code = h("input", { type: "text", required: true, minlength: "6", maxlength: "40", autocomplete: "off" });
    const msg = h("div"), btn = h("button", { class: "btn" }, "순찰 코드 바꾸기");
    panel.replaceChildren(h("form", { class: "card", style: "max-width:480px", onsubmit: async (e) => {
      e.preventDefault(); btn.disabled = true;
      try { await Store.patrolCodeSet(code.value); code.value = ""; msg.replaceChildren(h("p", { class: "msg ok", role: "status" }, "바꿨습니다. 순찰 담당자에게 새 코드를 알려 주세요.")); }
      catch (x) { handle(x, () => msg.replaceChildren(errorBox(x))); }
      btn.disabled = false;
    } }, h("h2", {}, "순찰 코드"),
      h("p", {}, "순찰 담당자가 휴대폰을 처음 등록할 때 입력하는 코드입니다. 담당자가 아닌 사람이 순찰 기록을 남기지 못하게 막습니다."),
      h("p", { class: "muted" }, "바꾸면 모든 순찰 휴대폰에서 다음 스캔 때 새 코드를 한 번 입력해야 합니다."),
      h("label", { class: "f" }, "새 순찰 코드", h("small", {}, "6자 이상"), code), msg, btn));
  }

  (async () => { role = await Store.role(); role ? home() : login(); })();
})();
