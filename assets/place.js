// QR을 스캔하면 열리는 화면. 주소: place.html?c=장소코드&s=1  (s=1 은 QR로 들어왔다는 표시)
(function () {
  const app = $("#app");
  const code = param("c");
  const scanned = param("s") === "1";
  // 스캔 표시를 주소에서 바로 지웁니다. 휴대폰이 나중에 이 탭을 다시 열어도 가짜 순찰이 생기지 않습니다.
  if (scanned) history.replaceState(null, "", "place.html?c=" + encodeURIComponent(code));

  const ME = "sp_me";
  const getMe = () => { try { return JSON.parse(localStorage.getItem(ME)); } catch { return null; } };

  async function load() {
    try {
      const place = (await Store.places()).find((p) => p.code === code && p.active !== false);
      if (!place) {
        app.replaceChildren(h("div", { class: "msg bad" }, h("p", {}, "등록되지 않았거나 사용이 끝난 QR입니다. 안전관리자에게 알려 주세요.")),
          h("a", { class: "btn line", href: "index.html" }, "전체 장소 보기"));
        return;
      }
      render(place);
    } catch (e) { app.replaceChildren(errorBox(e, load)); }
  }

  function render(p) {
    document.title = p.name + " 안전안내";
    const works = TBM_WORKS.filter((w) => (p.workTypes || []).includes(w.id));
    const hazards = [...(p.hazards || []), ...works.flatMap((w) => w.hazards)].sort((a, b) => (a.lv === b.lv ? 0 : a.lv === "high" ? -1 : 1));
    const ppe = [...new Set([...(p.ppe || []), ...works.flatMap((w) => w.ppe)])];
    const basis = [...new Set([...(p.basis || []), ...works.flatMap((w) => w.basis || [])])];
    const period = [p.start, p.end].filter(Boolean).join(" ~ ");

    app.replaceChildren(...[
      modeBanner(),
      h("div", { class: "warn" }, h("div", { class: "tape" }), h("div", { class: "in" },
        h("h1", {}, h("span", { "aria-hidden": "true" }, (p.icon || "⚠️") + " "), p.name),
        [p.location, p.company, period].filter(Boolean).length > 0 && h("p", {}, [p.location, p.company, period].filter(Boolean).join(" · ")),
        hazards.length > 0 && h("ul", { class: "risks" }, hazards.filter((z) => z.lv === "high").slice(0, 6).map((z) => h("li", {}, z.t))),
        p.access && h("p", { class: "access" }, p.access))),
      p.patrol && patrolCard(p),
      p.tbm && h("div", { class: "card" }, h("h2", {}, "작업 전 안전점검회의(TBM)"),
        h("p", {}, "작업을 시작하기 전에 위험요인을 함께 확인하고 참석자 서명을 받으세요."),
        h("a", { class: "btn", href: "tbm.html?m=tbm&c=" + encodeURIComponent(p.code) }, "TBM 시작하기"),
        h("a", { class: "btn line", href: "tbm.html?m=form&c=" + encodeURIComponent(p.code) }, "출력용 양식만 받기")),
      hazards.length > 0 && h("section", {}, h("h2", {}, "위험요소와 예방방법"), h("div", { class: "stack" }, hazards.map(hazardCard))),
      ppe.length > 0 && h("section", {}, h("h2", {}, "필요한 보호구"), h("ul", { class: "chips" }, ppe.map((x) => h("li", {}, x)))),
      h("section", { class: "card" }, h("h2", {}, "사고가 났을 때"),
        (p.emergency || []).length > 0 && h("ol", { class: "plain" }, p.emergency.map((x) => h("li", {}, x))), contactBox(p)),
      APP_CONFIG.reportUrl && h("a", { class: "btn line", href: APP_CONFIG.reportUrl }, "위험요소 신고하기"),
      basis.length > 0 && h("details", { class: "muted" }, h("summary", {}, "법적 근거"), h("ul", { class: "plain" }, basis.map((x) => h("li", {}, x))))
    ].filter(Boolean));
  }

  // ---------- 순찰 ----------
  function patrolCard(p) {
    const card = h("section", { class: "card", "aria-live": "polite" });
    const show = (...kids) => card.replaceChildren(h("h2", {}, "순찰 기록"), ...kids.filter(Boolean));

    async function record(me, isNew) {
      show(h("p", {}, "순찰 시각을 기록하고 있습니다…"));
      try {
        const rec = await Store.patrolAdd(p.code, me.name, me.code);
        localStorage.setItem(ME, JSON.stringify(me));
        done(rec);
      } catch (e) {
        if (e.code === "28P01") {          // 순찰 코드가 틀렸거나 바뀜
          localStorage.removeItem(ME);
          form(me.name, isNew ? e.message : "순찰 코드가 바뀌었습니다. 새 코드를 입력해 주세요.");
        } else {
          show(h("p", {}, h("b", {}, "아직 기록되지 않았습니다.")), errorBox(e, () => record(me, isNew)));
        }
      }
    }

    function form(name, error) {
      const nameIn = h("input", { type: "text", required: true, maxlength: "30", autocomplete: "name", value: name || "" });
      const codeIn = h("input", { type: "password", required: true, autocomplete: "off" });
      show(error && h("p", { class: "msg bad", role: "alert" }, error),
        h("form", { class: "stack", onsubmit: (e) => { e.preventDefault(); const n = nameIn.value.trim(); if (n) record({ name: n, code: codeIn.value }, true); } },
          h("p", { class: "muted" }, "한 번만 등록하면 다음부터는 QR을 스캔하는 순간 자동으로 기록됩니다."),
          h("label", { class: "f" }, "이름", nameIn),
          h("label", { class: "f" }, "순찰 코드", h("small", {}, Store.demoPatrolCode ? "시험용 코드: " + Store.demoPatrolCode : "안전관리자에게 받은 코드"), codeIn),
          h("button", { class: "btn" }, "등록하고 순찰 기록하기")));
    }

    function done(rec) {
      const head = [
        h("div", { class: "msg ok" }, h("div", { class: "stamp" },
          h("p", {}, rec.dup ? "조금 전에 이미 기록한 순찰입니다" : "순찰이 기록되었습니다"),
          h("time", { datetime: rec.at }, fmtDate(rec.at), h("b", {}, fmtTime(rec.at))), h("p", {}, rec.name))),
        h("button", { type: "button", class: "link", onclick: () => { localStorage.removeItem(ME); form("", ""); } }, "다른 사람 이름으로 기록하기")
      ];
      if (rec.finishedAt) { show(...head, finished(rec)); return; }

      const checks = (p.checks || []).map((t) => ({ t, ok: null }));
      const memo = h("textarea", { maxlength: "1000", placeholder: "예) 2번 배전반에서 웅 하는 소리가 남" });
      const err = h("div");
      const rows = checks.map((c, i) => {
        const radio = (ok, text, cls) => h("label", { class: cls }, h("input", { type: "radio", name: "c" + i, onchange: () => { c.ok = ok; } }), text);
        return h("div", { class: "chk", role: "radiogroup", "aria-label": c.t }, h("span", {}, c.t), h("span", { class: "seg" }, radio(true, "정상", ""), radio(false, "이상", "no")));
      });
      const saveBtn = h("button", { class: "btn" }, "점검 결과 저장");
      const save = async (e) => {
        e.preventDefault();
        const left = checks.filter((c) => c.ok === null).length;
        const bad = checks.some((c) => c.ok === false);
        if (left) { err.replaceChildren(h("p", { class: "msg bad", role: "alert" }, `아직 선택하지 않은 항목이 ${left}개 있습니다.`)); return; }
        if (bad && !memo.value.trim()) { err.replaceChildren(h("p", { class: "msg bad", role: "alert" }, "이상이 있는 항목의 내용을 특이사항에 적어 주세요.")); memo.focus(); return; }
        saveBtn.disabled = true;
        try {
          const saved = await Store.patrolFinish(rec.id, bad ? "bad" : "ok", checks, memo.value.trim());
          show(...head, finished(saved));
        } catch (x) { err.replaceChildren(errorBox(x)); saveBtn.disabled = false; }
      };
      show(...head, h("form", { class: "stack", onsubmit: save },
        h("div", { class: "row", style: "justify-content:space-between" }, h("h3", {}, "점검 항목"),
          checks.length > 0 && h("button", { type: "button", class: "btn line small", onclick: () => rows.forEach((r, i) => { if (checks[i].ok === null) r.querySelector("input").click(); }) }, "나머지 모두 정상")),
        h("div", {}, rows),
        h("label", { class: "f" }, "특이사항", memo), err, saveBtn));
    }

    function finished(rec) {
      const bad = rec.checks.filter((c) => c.ok === false);
      if (rec.result !== "bad") return h("p", {}, "점검 결과: 이상 없음으로 저장했습니다.");
      return h("div", { class: "msg bad" }, h("p", {}, h("b", {}, "이상 항목을 저장했습니다. 담당자에게 바로 알려 주세요.")),
        h("ul", { class: "plain" }, bad.map((c) => h("li", {}, c.t))), h("p", {}, rec.memo), contactBox(p));
    }

    const me = getMe();
    if (!scanned) show(h("p", {}, "순찰은 현장에 붙은 QR을 스캔해야 기록됩니다."));
    else if (me) record(me, false);
    else show(h("p", {}, "순찰 담당자이면 이 휴대폰을 등록해 주세요."), h("button", { type: "button", class: "btn", onclick: () => form("", "") }, "순찰 담당자 등록"));
    return card;
  }

  load();
})();
