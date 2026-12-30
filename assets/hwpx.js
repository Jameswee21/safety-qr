// TBM 출력용 한글 파일(HWPX) 만들기. 서버로 보내지 않고 이 브라우저 안에서 만듭니다.
//   TbmHwpx.build(내용, 서명 칸 수) → Blob      TbmHwpx.fileName(내용) → 파일 이름
// 참석자 이름과 서명, 실시 일시는 현장에서 손으로 쓰도록 항상 비워 둡니다.
(function () {
  const NS = "http://www.hancom.co.kr/";
  const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const XMLNS = `xmlns:hp="${NS}hwpml/2011/paragraph" xmlns:hs="${NS}hwpml/2011/section" xmlns:hc="${NS}hwpml/2011/core" xmlns:hh="${NS}hwpml/2011/head"`;
  // XML에 넣을 수 없는 제어문자를 빼고 특수문자를 바꿉니다.
  const esc = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[\t\r\n]+/g, " ").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/g, "$1").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const mm = (n) => Math.round(n * 283.465);
  const WIDTH = 51024;                       // 본문 폭 (A4, 좌우 여백 15mm)

  // ---------- 서식 ----------
  // 글자: [크기(pt), 굵게, 색]
  const CHARS = { base: [10], bold: [10, 1], title: [18, 1], head: [12, 1], key: [13, 1], small: [9, 0, "#444444"], tiny: [2] };
  // 문단: [정렬, 줄간격(%), 왼쪽 여백, 첫 줄, 위, 아래]
  const PARAS = { body: ["JUSTIFY", 150, 0, 0, 0, 0], center: ["CENTER", 140, 0, 0, 0, 0], left: ["LEFT", 140, 0, 0, 0, 0], item: ["LEFT", 140, 1300, -1300, 0, 0], head: ["LEFT", 140, 0, 0, 900, 300], title: ["CENTER", 130, 0, 0, 0, 400] };
  // 테두리: [종류, 굵기, 배경]
  const FILLS = { none: ["NONE", "0.1 mm"], clear: ["NONE", "0.1 mm", "none"], cell: ["SOLID", "0.12 mm"], label: ["SOLID", "0.12 mm", "#EDEDED"], key: ["SOLID", "0.5 mm", "#FFF2CC"] };
  const idx = (o, k) => Object.keys(o).indexOf(k);
  const seven = (tag, v) => `<hh:${tag} ` + ["hangul", "latin", "hanja", "japanese", "other", "symbol", "user"].map((l) => `${l}="${v}"`).join(" ") + "/>";

  function headerXml() {
    const list = (tag, items) => `<hh:${tag} itemCnt="${items.length}">${items.join("")}</hh:${tag}>`;
    const fonts = ["HANGUL", "LATIN", "HANJA", "JAPANESE", "OTHER", "SYMBOL", "USER"].map((l) =>
      `<hh:fontface lang="${l}" fontCnt="1"><hh:font id="0" face="함초롬돋움" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font></hh:fontface>`);
    const fills = Object.values(FILLS).map(([type, width, bg], i) => `<hh:borderFill id="${i + 1}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>`
      + ["left", "right", "top", "bottom"].map((s) => `<hh:${s}Border type="${type}" width="${width}" color="#000000"/>`).join("") + '<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>'
      + (bg ? `<hc:fillBrush><hc:winBrush faceColor="${bg}" hatchColor="#999999" alpha="0"/></hc:fillBrush>` : "") + "</hh:borderFill>");
    const chars = Object.values(CHARS).map(([pt, bold, color], i) => `<hh:charPr id="${i}" height="${pt * 100}" textColor="${color || "#000000"}" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2">`
      + seven("fontRef", 0) + seven("ratio", 100) + seven("spacing", 0) + seven("relSz", 100) + seven("offset", 0) + (bold ? "<hh:bold/>" : "")
      + '<hh:underline type="NONE" shape="SOLID" color="#000000"/><hh:strikeout shape="NONE" color="#000000"/><hh:outline type="NONE"/><hh:shadow type="NONE" color="#C0C0C0" offsetX="10" offsetY="10"/></hh:charPr>');
    const paras = Object.values(PARAS).map(([align, line, left, intent, prev, next], i) => {
      const m = (k) => "<hh:margin>" + Object.entries({ intent, left, right: 0, prev, next }).map(([n, v]) => `<hc:${n} value="${v * k}" unit="HWPUNIT"/>`).join("") + `</hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/>`;
      return `<hh:paraPr id="${i}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="1" suppressLineNumbers="0" checked="0" textDir="LTR"><hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/>`
        + `<hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="BREAK_WORD" widowOrphan="0" keepWithNext="${i === idx(PARAS, "head") ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/>`
        + `<hp:switch><hp:case hp:required-namespace="${NS}hwpml/2016/HwpUnitChar">${m(1)}</hp:case><hp:default>${m(2)}</hp:default></hp:switch>`
        + '<hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>';
    });
    return `${XML}<hh:head ${XMLNS} version="1.5" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>`
      + list("fontfaces", fonts) + list("borderFills", fills) + list("charProperties", chars)
      + list("tabProperties", ['<hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/>'])
      + list("numberings", ['<hh:numbering id="1" start="0"><hh:paraHead start="1" level="1" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0">^1.</hh:paraHead></hh:numbering>'])
      + list("paraProperties", paras)
      + list("styles", ['<hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/>'])
      + '</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument><hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption><hh:trackchageConfig flags="56"/></hh:head>';
  }

  // ---------- 본문 조각 ----------
  let seq = 0;
  const run = (text, ch) => `<hp:run charPrIDRef="${idx(CHARS, ch || "base")}">${text === "" ? "<hp:t/>" : `<hp:t>${esc(text)}</hp:t>`}</hp:run>`;
  const p = (text, para, ch, brk) => `<hp:p id="${++seq}" paraPrIDRef="${idx(PARAS, para || "body")}" styleIDRef="0" pageBreak="${brk ? 1 : 0}" columnBreak="0" merged="0">${run(text, ch)}</hp:p>`;
  const wrapP = (inner) => `<hp:p id="${++seq}" paraPrIDRef="0" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${idx(CHARS, "tiny")}">${inner}</hp:run></hp:p>`;

  // 칸: { t: 글자 또는 글자 배열, w: 차지하는 열 수, para, ch, fill, top }
  // opt.head: 쪽마다 되풀이할 머리글 줄 수, opt.whole: 두 쪽으로 나누지 않음
  const textW = (t) => [...String(t)].reduce((n, x) => n + (x.charCodeAt(0) < 256 ? 0.5 : 0.95), 0);
  function table(widths, rows, opt = {}) {
    const pad = 400;
    const cells = rows.map(({ h: min, c: list }, r) => {
      let col = 0;
      const made = list.map((c) => {
        const at = col, span = c.w || 1; col += span;
        const width = widths.slice(at, col).reduce((a, b) => a + b, 0);
        const texts = Array.isArray(c.t) ? c.t : [c.t ?? ""];
        const pt = CHARS[c.ch || "base"][0], room = Math.max(1, (width - pad * 2 - PARAS[c.para || "left"][2]) / (pt * 100));
        const need = texts.reduce((n, t) => n + Math.max(1, Math.ceil(textW(t) / room)), 0) * pt * 140 + 500;   // 뷰어용 어림값. 한글은 열 때 다시 계산합니다
        return { c, at, span, width, texts, need };
      });
      return { made, height: Math.max(min || 0, ...made.map((m) => m.need)), r };
    });
    const total = cells.reduce((n, x) => n + x.height, 0);
    const body = cells.map(({ made, height, r }) => "<hp:tr>" + made.map(({ c, at, span, width, texts }) =>
      `<hp:tc name="" header="${r < (opt.head || 0) ? 1 : 0}" hasMargin="1" protect="0" editable="0" dirty="0" borderFillIDRef="${idx(FILLS, c.fill || "cell") + 1}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="${c.top ? "TOP" : "CENTER"}" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">`
      + texts.map((t) => p(t, c.para || "left", c.ch)).join("")
      + `</hp:subList><hp:cellAddr colAddr="${at}" rowAddr="${r}"/><hp:cellSpan colSpan="${span}" rowSpan="1"/><hp:cellSz width="${width}" height="${height}"/><hp:cellMargin left="${pad}" right="${pad}" top="200" bottom="200"/></hp:tc>`).join("") + "</hp:tr>").join("");
    return wrapP(`<hp:tbl id="${++seq}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="TABLE" repeatHeader="${opt.head ? 1 : 0}" rowCnt="${rows.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="${idx(FILLS, "cell") + 1}" noAdjust="0">`
      + `<hp:sz width="${WIDTH}" widthRelTo="ABSOLUTE" height="${total}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="${opt.whole ? 1 : 0}" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>`
      + `<hp:outMargin left="0" right="0" top="0" bottom="${opt.whole ? 0 : mm(3)}"/><hp:inMargin left="${pad}" right="${pad}" top="200" bottom="200"/>${body}</hp:tbl><hp:t/>`);
  }
  const L = (t, more) => ({ t, para: "center", ch: "bold", fill: "label", ...more });

  function firstPara() {
    const note = (tag, len, between, place) => `<hp:${tag}><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="${len}" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="${between}" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="${place}" beneathText="0"/></hp:${tag}>`;
    return '<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" tabStopVal="4000" tabStopUnit="HWPUNIT" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/>'
      + '<hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/><hp:lineNumberShape restartType="0" countBy="0" distance="0" startNumber="0"/>'
      + `<hp:pagePr landscape="WIDELY" width="59528" height="84186" gutterType="LEFT_ONLY"><hp:margin header="${mm(7)}" footer="${mm(7)}" gutter="0" left="4252" right="4252" top="${mm(5)}" bottom="${mm(3)}"/></hp:pagePr>`
      + note("footNotePr", -1, 283, "EACH_COLUMN") + note("endNotePr", 14692344, 0, "END_OF_DOCUMENT")
      + ["BOTH", "EVEN", "ODD"].map((t) => `<hp:pageBorderFill type="${t}" borderFillIDRef="1" textBorder="PAPER" headerInside="0" footerInside="0" fillArea="PAPER"><hp:offset left="1417" right="1417" top="1417" bottom="1417"/></hp:pageBorderFill>`).join("")
      + '</hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl><hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/></hp:ctrl>';
  }

  const WHEN = "20        년        월        일        시        분   ~        시        분";

  function sectionXml(t, slots) {
    seq = 0;
    const works = TBM_WORKS.filter((w) => (t.workTypes || []).includes(w.id));
    const permits = works.filter((w) => w.permit);
    const box = (list) => (list || []).length ? list.map((c) => (c.ok ? "■ " : "□ ") + c.t) : [""];
    // 항목을 n개 열에 위에서 아래로 나눠 담습니다.
    const split = (list, n) => { const k = Math.ceil(list.length / n); return Array.from({ length: n }, (_, i) => { const x = list.slice(i * k, (i + 1) * k); return { t: x.length ? x : "", w: 6 / n, para: "item", top: 1 }; }); };
    const info = [8000, 19512, 7000, 16512];
    const one = (k, v, h, more) => ({ h: h || mm(7.5), c: [L(k), { t: v, w: 3, ...more }] });
    const title = `<hp:p id="${++seq}" paraPrIDRef="${idx(PARAS, "title")}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0"><hp:run charPrIDRef="${idx(CHARS, "title")}">${firstPara()}</hp:run>${run("TBM(작업 전 안전점검회의) 일지", "title")}</hp:p>`;
    const page1 = [title,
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
    return `${XML}<hs:sec ${XMLNS}>${[...page1, ...page2].join("")}</hs:sec>`;
  }

  // ---------- 묶기 (압축하지 않는 ZIP) ----------
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  function zip(files) {
    const enc = new TextEncoder(), parts = [], dir = [];
    let at = 0, dirSize = 0;
    const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const rec = (size, list) => { const b = new DataView(new ArrayBuffer(size)); let o = 0; for (const [n, v] of list) { n === 2 ? b.setUint16(o, v, true) : b.setUint32(o, v, true); o += n; } return new Uint8Array(b.buffer); };
    for (const [name, text] of files) {
      const nm = enc.encode(name), body = enc.encode(text);
      let c = 0xffffffff;
      for (const x of body) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
      c = (c ^ 0xffffffff) >>> 0;
      const common = [[2, 0], [2, 0], [2, time], [2, day], [4, c], [4, body.length], [4, body.length], [2, nm.length], [2, 0]];
      parts.push(rec(30, [[4, 0x04034b50], [2, 20], ...common]), nm, body);
      dir.push(rec(46, [[4, 0x02014b50], [2, 20], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), nm);
      at += 30 + nm.length + body.length; dirSize += 46 + nm.length;
    }
    return new Blob([...parts, ...dir, rec(22, [[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, dirSize], [4, at], [2, 0]])], { type: "application/hwp+zip" });
  }

  function build(t, slots) {
    const pkg = "http://www.hancom.co.kr/hwpml/2016/meta/pkg#", rdf = (about, inner) => `<rdf:Description rdf:about="${about}">${inner}</rdf:Description>`;
    const part = (f, type) => rdf("", `<ns0:hasPart xmlns:ns0="${pkg}" rdf:resource="${f}"/>`) + rdf(f, `<rdf:type rdf:resource="${pkg}${type}"/>`);
    return zip([
      ["mimetype", "application/hwp+zip"],       // 반드시 첫 번째
      ["version.xml", `${XML}<hv:HCFVersion xmlns:hv="${NS}hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="1" os="1" xmlVersion="1.4" application="Hancom Office Hangul" appVersion="11, 0, 0, 0 WIN32LEWindows_10"/>`],
      ["Contents/header.xml", headerXml()],
      ["Contents/section0.xml", sectionXml(t, slots)],
      ["Contents/content.hpf", `${XML}<opf:package xmlns:opf="http://www.idpf.org/2007/opf/" version="" unique-identifier="" id=""><opf:metadata><opf:title>${esc("TBM 일지 - " + t.title)}</opf:title><opf:language>ko</opf:language></opf:metadata><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/><opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`],
      ["settings.xml", `${XML}<ha:HWPApplicationSetting xmlns:ha="${NS}hwpml/2011/app"><ha:CaretPosition listIDRef="0" paraIDRef="0" pos="0"/></ha:HWPApplicationSetting>`],
      ["Preview/PrvText.txt", "TBM(작업 전 안전점검회의) 일지\r\n" + t.title],
      ["META-INF/container.xml", `${XML}<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/><ocf:rootfile full-path="Preview/PrvText.txt" media-type="text/plain"/><ocf:rootfile full-path="META-INF/container.rdf" media-type="application/rdf+xml"/></ocf:rootfiles></ocf:container>`],
      ["META-INF/container.rdf", `${XML}<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${part("Contents/header.xml", "HeaderFile")}${part("Contents/section0.xml", "SectionFile")}${rdf("", `<rdf:type rdf:resource="${pkg}Document"/>`)}</rdf:RDF>`],
      ["META-INF/manifest.xml", `${XML}<odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`]
    ]);
  }

  const fileName = (t) => `TBM_${String(t.title).replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40) || "일지"}_${ymd()}.hwpx`;
  window.TbmHwpx = { build, fileName };
})();
