// TBM 일지 (작성 완료 화면과 관리자 화면에서 함께 씁니다)
window.tbmReport = function (t) {
  const row = (k, ...v) => h("tr", {}, h("th", { scope: "row" }, k), h("td", {}, ...v));
  const works = (t.workTypes || []).map((id) => (TBM_WORKS.find((w) => w.id === id) || { name: id }).name).join(", ");
  const photoOk = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(t.photo || "");
  const mark = (list) => h("ul", { class: "plain" }, (list || []).map((c) => h("li", {}, c.t + (c.ok ? " - 확인" : " - 미확인"))));
  return h("div", { class: "card report" },
    h("h1", {}, "TBM(작업 전 안전점검회의) 일지"),
    h("div", { class: "scroll" }, h("table", {}, h("tbody", {},
      APP_CONFIG.orgName && row("기관", APP_CONFIG.orgName),
      row("실시 일시", `${fmtDate(t.at)} ${fmtTime(t.at)}`),
      row("장소", t.placeName),
      row("작업명", t.title),
      row("업체", t.company || "-"),
      row("TBM 리더", t.leader),
      row("작업 종류", works),
      row("작업 내용", t.work || "-"),
      row("중점 위험요인", h("b", {}, t.keyRisk || "-"))))),
    h("h2", {}, "공유한 위험요인과 대책"),
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "위험요인"), h("th", {}, "대책"))),
      h("tbody", {}, (t.risks || []).map((r) => h("tr", {}, h("td", {}, `[${LEVEL[r.lv] || LEVEL.mid}] ${r.t}`), h("td", {}, h("ul", { class: "plain" }, (r.p || []).map((x) => h("li", {}, x))))))))),
    h("div", { class: "two" },
      h("section", {}, h("h2", {}, "보호구"), mark(t.ppe)),
      h("section", {}, h("h2", {}, "작업 전 확인"), mark(t.checks))),
    t.note && h("section", {}, h("h2", {}, "건의·특이사항"), h("p", {}, t.note)),
    h("h2", {}, `참석자 ${(t.attendees || []).length}명`),
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "번호"), h("th", {}, "이름"), h("th", {}, "서명"))),
      h("tbody", {}, (t.attendees || []).map((a, i) => h("tr", {}, h("td", {}, String(i + 1)), h("td", {}, a.name), h("td", {}, sigSvg(a.sig))))))),
    photoOk && h("section", {}, h("h2", {}, "TBM 사진"), h("img", { class: "photo", src: t.photo, alt: "TBM 실시 사진" })));
};
