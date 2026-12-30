// TBM 출력 양식의 내용과 모양. 한글(hwpx.js)과 PDF(pdf.js)가 함께 씁니다.
//   TbmForm.doc(내용, 서명 칸 수) → 문단·표 목록
// 참석자 이름과 서명, 실시 일시는 현장에서 손으로 쓰도록 항상 비워 둡니다.
(function () {
  // 길이 단위는 한글과 같은 1/7200인치입니다.
  const mm = (n) => Math.round(n * 283.465);
  const WIDTH = 51024;                       // 본문 폭 (A4, 좌우 여백 15mm)

  // 글자: [크기(pt), 굵게, 색]
  const CHARS = { base: [10], bold: [10, 1], title: [18, 1], head: [12, 1], key: [13, 1], small: [9, 0, "#444444"], tiny: [2] };
  // 문단: [정렬, 줄간격(%), 왼쪽 여백, 첫 줄, 위, 아래]
  const PARAS = { body: ["JUSTIFY", 150, 0, 0, 0, 0], center: ["CENTER", 140, 0, 0, 0, 0], left: ["LEFT", 140, 0, 0, 0, 0], item: ["LEFT", 140, 1300, -1300, 0, 0], head: ["LEFT", 140, 0, 0, 900, 300], title: ["CENTER", 130, 0, 0, 0, 400] };
  // 테두리: [종류, 굵기, 배경]
  const FILLS = { none: ["NONE", "0.1 mm"], clear: ["NONE", "0.1 mm", "none"], cell: ["SOLID", "0.12 mm"], label: ["SOLID", "0.12 mm", "#EDEDED"], key: ["SOLID", "0.5 mm", "#FFF2CC"] };

  const p = (text, para, ch, brk) => ({ text, para, ch, brk });
  // 칸: { t: 글자 또는 글자 배열, w: 차지하는 열 수, para, ch, fill, top }
  // opt.head: 쪽마다 되풀이할 머리글 줄 수, opt.whole: 두 쪽으로 나누지 않음
  const table = (widths, rows, opt = {}) => ({ widths, rows, opt });
  const L = (t, more) => ({ t, para: "center", ch: "bold", fill: "label", ...more });
  const WHEN = "20        년        월        일        시        분   ~        시        분";

  function doc(t, slots) {
    const works = TBM_WORKS.filter((w) => (t.workTypes || []).includes(w.id));
    const permits = works.filter((w) => w.permit);
    const box = (list) => (list || []).length ? list.map((c) => (c.ok ? "■ " : "□ ") + c.t) : [""];
    // 항목을 n개 열에 위에서 아래로 나눠 담습니다.
    const split = (list, n) => { const k = Math.ceil(list.length / n); return Array.from({ length: n }, (_, i) => { const x = list.slice(i * k, (i + 1) * k); return { t: x.length ? x : "", w: 6 / n, para: "item", top: 1 }; }); };
    const info = [8000, 19512, 7000, 16512];
    const one = (k, v, h, more) => ({ h: h || mm(7.5), c: [L(k), { t: v, w: 3, ...more }] });
    const page1 = [
      p("TBM(작업 전 안전점검회의) 일지", "title", "title"),
      table(info, [
        APP_CONFIG.orgName && one("기관", APP_CONFIG.orgName),
        one("실시 일시", WHEN, mm(10)),
        { h: mm(8), c: [L("작업 장소"), { t: t.placeName }, L("업체·부서"), { t: t.company }] },
        one("작업명", t.title, 0, { ch: "bold" }),
        one("작업 종류", works.map((w) => w.name).join(", ")),
        one("작업 내용", lines(t.work).length ? lines(t.work) : "", mm(12)),
        permits.length && one("작업허가", permits.map((w) => `□ ${w.name}: ${w.permit}`), 0, { para: "item" }),
        { h: mm(11), c: [L("TBM 리더"), { t: t.leader }, L("리더 서명"), { t: "" }] },
        { h: mm(11), c: [L(["오늘의 중점", "위험요인"]), { t: t.keyRisk, w: 3, para: "center", ch: "key", fill: "key" }] }
      ].filter(Boolean)),
      p("공유할 위험요인과 대책", "head", "head"),
      table([15000, WIDTH - 15000], [
        { h: mm(7), c: [L("위험요인"), L("대책")] },
        ...(t.risks || []).map((r) => ({ c: [{ t: `[${LEVEL[r.lv] || LEVEL.mid}] ${r.t}`, ch: "bold" }, { t: (r.p || []).map((x) => "· " + x), para: "item" }] })),
        { h: mm(11), c: [{ t: "현장에서 추가한 위험요인", ch: "small", top: 1 }, { t: "" }] }
      ], { head: 1 }),
      table(Array(6).fill(WIDTH / 6), [
        { h: mm(7), c: [L("보호구 착용 (현장에서 확인한 뒤 □에 표시)", { w: 6 })] }, { c: split(box(t.ppe), 3) },
        { h: mm(7), c: [L("작업 전 점검 (현장에서 확인한 뒤 □에 표시)", { w: 6 })] }, { c: split(box(t.checks), 2) }
      ], { whole: 1 })];

    const half = Math.ceil(slots / 2), cols = [3200, 6000, 6000, 10312];
    const rowH = Math.min(mm(13), Math.floor(mm(175) / half));
    const page2 = [
      p("TBM 참석자 서명부", "title", "title", true),
      table(info, [
        one("실시 일시", WHEN, mm(10)),
        { h: mm(8), c: [L("작업명"), { t: t.title }, L("참석 인원"), { t: "총            명", para: "center" }] },
        { h: mm(8), c: [L("작업 장소"), { t: t.placeName }, L("업체·부서"), { t: t.company }] }
      ]),
      p("오늘 작업의 위험요인과 대책, 보호구, 비상시 대피 방법을 듣고 이해했습니다.", "head", "bold"),
      table([...cols, ...cols], [
        { h: mm(8), c: ["번호", "소속", "성명", "서명", "번호", "소속", "성명", "서명"].map((x) => L(x)) },
        ...Array.from({ length: half }, (_, i) => ({ h: rowH, c: [i + 1, half + i + 1].flatMap((n) => [{ t: String(n), para: "center" }, { t: "" }, { t: "" }, { t: "" }]) }))
      ], { head: 1 }),
      p("이름과 서명은 TBM 실시를 증명하는 용도로만 보관합니다.", "left", "small"),
      p("건의·특이사항", "head", "head"),
      table([WIDTH], [{ h: mm(18), c: [{ t: lines(t.note).length ? lines(t.note) : "", top: 1 }] }], { whole: 1 })];
    return [...page1, ...page2];
  }

  const fileName = (t) => `TBM_${String(t.title).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "일지"}_${ymd()}`;
  window.TbmForm = { doc, fileName, CHARS, PARAS, FILLS, WIDTH, mm };
})();
