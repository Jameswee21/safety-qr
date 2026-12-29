// 화면 공통 도구
(function () {
  // DOM 만들기. 글자는 항상 텍스트로만 넣으므로 입력값에 태그가 있어도 실행되지 않습니다.
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k in el && typeof v !== "string") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
    return el;
  }
  const NS = "http://www.w3.org/2000/svg";
  function svg(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...kids);
    return el;
  }

  const dt = (opt) => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hourCycle: "h23", ...opt });
  const F = {
    date: dt({ year: "numeric", month: "long", day: "numeric", weekday: "short" }),
    time: dt({ hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    parts: dt({ year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
  };
  const parts = (d) => Object.fromEntries(F.parts.formatToParts(new Date(d)).map((p) => [p.type, p.value]));
  const fmtDate = (d) => F.date.format(new Date(d));
  const fmtTime = (d) => F.time.format(new Date(d));
  const ymd = (d) => { const p = parts(d || Date.now()); return `${p.year}-${p.month}-${p.day}`; };
  const fmtFull = (d) => { const p = parts(d); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`; };

  const RESULT = { scan: "순찰만", ok: "정상", bad: "이상" };
  const LEVEL = { high: "중대", mid: "주의" };

  function qrSvg(text) {
    const q = new QRCodeModel(-1, 0);   // 오류복원 M
    q.addData(text); q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return svg("svg", { viewBox: `0 0 ${n + 8} ${n + 8}`, class: "qr", role: "img", "aria-label": "QR 코드", "shape-rendering": "crispEdges" },
      svg("rect", { width: n + 8, height: n + 8, fill: "#fff" }), svg("path", { d, fill: "#000" }));
  }

  // 서명은 선 좌표만 저장합니다. 정해진 글자 외에는 그리지 않습니다.
  const sigSvg = (d) => svg("svg", { viewBox: "0 0 300 120", class: "sig", role: "img", "aria-label": "서명" },
    svg("path", { d: /^[ML0-9 ]*$/.test(d || "") ? d : "", fill: "none", stroke: "#111", "stroke-width": "3", "stroke-linecap": "round", "stroke-linejoin": "round" }));

  // 위험요인 카드
  function hazardCard(z) {
    return h("article", { class: "hz " + (z.lv === "high" ? "high" : "mid") },
      h("h3", {}, h("span", { class: "lv" }, LEVEL[z.lv] || LEVEL.mid), z.t),
      z.d && h("p", {}, z.d),
      (z.p || []).length > 0 && h("ul", {}, z.p.map((x) => h("li", {}, x))));
  }

  const telHref = (tel) => "tel:" + String(tel).replace(/[^0-9+]/g, "");
  function contactBox(place) {
    const c = (place && place.contact && place.contact.tel) ? place.contact : APP_CONFIG.defaultContact;
    return h("div", { class: "calls" },
      h("a", { class: "btn red", href: "tel:119" }, "119 신고"),
      c && c.tel && h("a", { class: "btn line", href: telHref(c.tel) }, `${c.name} ${c.tel}`));
  }

  function modeBanner() {
    if (Store.mode !== "demo") return null;
    return h("p", { class: "demo" }, "시험 모드입니다. 기록이 이 브라우저에만 저장됩니다.");
  }

  // 오류를 화면에 남기고 다시 시도할 수 있게 합니다.
  function errorBox(err, retry) {
    return h("div", { class: "msg bad", role: "alert" }, h("p", {}, err.message || "처리하지 못했습니다."),
      retry && h("button", { type: "button", class: "btn line", onclick: retry }, "다시 시도"));
  }

  const lines = (s) => String(s || "").split("\n").map((x) => x.trim()).filter(Boolean);
  const $ = (s) => document.querySelector(s);
  const param = (k) => new URLSearchParams(location.search).get(k) || "";

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-app-name]").forEach((e) => { e.textContent = APP_CONFIG.appName; });
  });

  Object.assign(window, { h, svg, $, param, lines, fmtDate, fmtTime, fmtFull, ymd, qrSvg, sigSvg, hazardCard, contactBox, modeBanner, errorBox, telHref, RESULT, LEVEL });
})();
