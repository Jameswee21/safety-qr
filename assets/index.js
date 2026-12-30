(async function () {
  const app = $("#app");
  async function load() {
    try {
      const places = (await Store.places()).filter((p) => p.active !== false);
      const groups = [...new Set(places.map((p) => p.category || "기타"))];
      const box = h("div", { class: "stack" });
      const draw = (q) => {
        const hit = (p) => !q || [p.name, p.location, ...(p.hazards || []).map((z) => z.t)].join(" ").toLowerCase().includes(q);
        const out = groups.map((g) => {
          const list = places.filter((p) => (p.category || "기타") === g && hit(p));
          return list.length > 0 && h("section", {}, h("h2", {}, g), h("ul", { class: "list" }, list.map((p) =>
            h("li", {}, h("a", { href: "place.html?c=" + encodeURIComponent(p.code) },
              h("span", { class: "ic", "aria-hidden": "true" }, p.icon || "⚠️"),
              h("span", {}, h("b", {}, p.name), p.location && h("span", { class: "muted" }, " " + p.location)),
              h("span", { class: "row" }, p.patrol && h("span", { class: "tag" }, "순찰"), p.tbm && h("span", { class: "tag" }, "TBM")))))));
        }).filter(Boolean);
        box.replaceChildren(...(out.length ? out : [h("p", { class: "empty" }, "찾는 장소가 없습니다. 다른 이름으로 검색해 보세요.")]));
      };
      draw("");
      app.replaceChildren(...[
        modeBanner(),
        h("h1", {}, "어느 장소의 위험요소를 볼까요?"),
        h("a", { class: "btn", href: "tbm.html" }, "공사·작업 TBM (진행·양식 받기)"),
        h("input", { type: "search", placeholder: "장소나 위험요소 검색 (예: 감전)", "aria-label": "장소 검색", oninput: (e) => draw(e.target.value.trim().toLowerCase()) }),
        box
      ].filter(Boolean));
    } catch (e) { app.replaceChildren(errorBox(e, load)); }
  }
  load();
})();
