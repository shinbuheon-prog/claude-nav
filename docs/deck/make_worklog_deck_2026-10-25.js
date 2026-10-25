// claude-nav — 작업 정리 덱 (2026.10.24~25, 16:9 · 12장 · 내부 공유용). 커밋 7513a87 → bef2788의 결정·구현·검증·남은 일.
// 헬퍼·브랜드는 make_design_deck_v04.js에서 복사. 빌드: node docs/deck/make_worklog_deck_2026-10-25.js
const path = require("path");
const fs = require("fs");
const DECKBUILDER = "C:/Users/shin.buheon/Desktop/10_Claude영업/02_템플릿·스킬에셋/문서생성기/덱빌더/node_modules/pptxgenjs";
const pptxgen = fs.existsSync(DECKBUILDER) ? require(DECKBUILDER) : require("pptxgenjs");
const pptx = new pptxgen();
pptx.defineLayout({ name: "W", width: 13.32, height: 7.5 });
pptx.layout = "W";

const BG = "0A1220", CARD = "111E33", CARD2 = "16243C", CYAN = "2BC4E8", DEEP = "0D3547";
const GREEN = "45C98A", BLUE = "27B7DC", ORANGE = "F2A45C", GOLD = "E8C25A", PURPLE = "A58BE8", RED = "E8736B";
const WHITE = "FFFFFF", TXT = "D6DEE8", DIM = "8FA3B8", LINE = "24354F";
const F = "Noto Sans KR";
const W = 13.32, H = 7.5, MX = 0.72;
const LOGO = "C:/Users/shin.buheon/Desktop/10_Claude영업/02_템플릿·스킬에셋/브랜드/logo_white.png";
const IMG = path.join(__dirname, "..", "demo", "img");
const TOTAL = 12;
const VER = "2026.10.25";
const FOOT = "Claude 도입 네비게이터 (claude-nav) 작업 정리 2026.10.24~25 · 내부 공유용 · Classmethod Korea";
const NB = t => (typeof t === "string" ? t.replace(/(\d)(?=\d)/g, "$1⁠").replace(/(\d)(시트|개월|명|원|일|회|종|건|장|개|%)/g, "$1⁠$2") : t);
let pageNo = 0;

function logo(s) { s.addImage({ path: LOGO, x: W - MX - 1.68 * 0.838, y: 0.93 - 0.581 * 0.493, w: 1.68, h: 0.581 }); }
function slide(section, title, sub) {
  const s = pptx.addSlide(); pageNo++;
  s.background = { color: BG };
  s.addShape("rect", { x: 0, y: 0, w: W, h: 0.055, fill: { color: CYAN } });
  s.addShape("rect", { x: 0, y: 0.055, w: 0.09, h: 0.42, fill: { color: CYAN } });
  s.addText(section, { x: MX - 0.35, y: 0.09, w: 6, h: 0.32, fontFace: F, fontSize: 10, color: DIM, bold: true });
  logo(s);
  s.addText(title, { x: MX, y: 0.62, w: W - 2 * MX - 1.75, h: 0.62, fontFace: F, fontSize: 26, bold: true, color: WHITE });
  s.addShape("rect", { x: MX, y: 1.28, w: 0.62, h: 0.05, fill: { color: CYAN } });
  if (sub) s.addText(NB(sub), { x: MX, y: 1.4, w: W - 2 * MX - 0.3, h: 0.34, fontFace: F, fontSize: 12, color: TXT });
  s.addText(FOOT, { x: MX, y: H - 0.4, w: 9, h: 0.28, fontFace: F, fontSize: 8.5, color: "5A6E85" });
  s.addText(String(pageNo + 1).padStart(2, "0") + " / " + TOTAL, { x: W - MX - 1.2, y: H - 0.4, w: 1.2, h: 0.28, fontFace: F, fontSize: 8.5, color: "5A6E85", align: "right" });
  return s;
}
function point(s, text, y) {
  const yy = y || H - 1.32;
  s.addShape("rect", { x: MX, y: yy, w: W - 2 * MX, h: 0.62, fill: { color: DEEP } });
  s.addShape("rect", { x: MX, y: yy, w: 0.075, h: 0.62, fill: { color: CYAN } });
  s.addText("POINT", { x: MX + 0.28, y: yy + 0.14, w: 0.9, h: 0.34, fontFace: F, fontSize: 9.5, bold: true, color: CYAN });
  s.addText(NB(text), { x: MX + 1.25, y: yy + 0.05, w: W - 2 * MX - 1.55, h: 0.52, fontFace: F, fontSize: 11.5, color: WHITE, valign: "middle" });
}
function src(s, text) { s.addText(NB(text), { x: MX, y: H - 0.66, w: W - 2 * MX, h: 0.24, fontFace: F, fontSize: 8.5, color: "6C8199" }); }
function tbl(s, rows, o) {
  const opt = Object.assign({ x: MX, y: 1.95, w: W - 2 * MX, fontSize: 12, rowH: 0.5, colW: null }, o || {});
  const t = rows.map((r, i) => r.map(c => {
    const cell = typeof c === "object" ? c : { text: c };
    return { text: NB(cell.text), options: { fontFace: F, fontSize: opt.fontSize, valign: "middle", color: i === 0 ? CYAN : (cell.color || TXT), bold: i === 0 || !!cell.bold, fill: { color: i === 0 ? DEEP : (cell.fill || (i % 2 === 0 ? CARD : "0D1727")) }, align: cell.align || "left" } };
  }));
  s.addTable(t, { x: opt.x, y: opt.y, w: opt.w, colW: opt.colW, rowH: opt.rowH, border: { type: "solid", color: LINE, pt: 0.75 } });
}
function cards(s, items, y, h) {
  const n = items.length, G = 0.28, CW = (W - 2 * MX - G * (n - 1)) / n;
  items.forEach((it, i) => {
    const x = MX + i * (CW + G);
    s.addShape("rect", { x, y, w: CW, h, fill: { color: CARD }, line: { color: LINE, width: 0.75 } });
    s.addShape("rect", { x, y, w: CW, h: 0.055, fill: { color: it.accent } });
    if (it.tag) s.addText(it.tag, { x: x + 0.24, y: y + 0.2, w: CW - 0.48, h: 0.26, fontFace: F, fontSize: 10, bold: true, color: it.accent });
    s.addText(NB(it.title), { x: x + 0.24, y: y + (it.tag ? 0.5 : 0.24), w: CW - 0.48, h: 0.62, fontFace: F, fontSize: it.tfs || 15, bold: true, color: WHITE, valign: "top" });
    s.addText(NB(it.body), { x: x + 0.24, y: y + 1.18, w: CW - 0.48, h: h - 1.3, fontFace: F, fontSize: it.fs || 11.5, color: TXT, valign: "top", lineSpacingMultiple: 1.28 });
  });
}
function steps(s, items, y, h, accent) {
  const n = items.length, G = 0.22, CW = (W - 2 * MX - G * (n - 1)) / n;
  items.forEach((it, i) => {
    const x = MX + i * (CW + G);
    s.addShape("rect", { x, y, w: CW, h, fill: { color: CARD }, line: { color: LINE, width: 0.75 } });
    s.addShape("rect", { x, y, w: CW, h: 0.055, fill: { color: accent } });
    s.addText(String(i + 1), { x: x + 0.2, y: y + 0.16, w: 0.4, h: 0.36, fontFace: "Consolas", fontSize: 17, bold: true, color: accent });
    s.addText(NB(it[0]), { x: x + 0.6, y: y + 0.16, w: CW - 0.78, h: 0.36, fontFace: F, fontSize: 12.5, bold: true, color: WHITE, valign: "middle" });
    s.addText(NB(it[1]), { x: x + 0.2, y: y + 0.62, w: CW - 0.4, h: h - 0.7, fontFace: F, fontSize: 10.5, color: TXT, valign: "top", lineSpacingMultiple: 1.25 });
  });
}
function box(s, x, y, w, h, title, body, accent, o) {
  o = o || {};
  s.addShape("rect", { x, y, w, h, fill: { color: o.fill || CARD }, line: { color: accent || LINE, width: o.lw || 1 }, rectRadius: 0.08 });
  if (title) s.addText(NB(title), { x: x + 0.1, y: y + 0.06, w: w - 0.2, h: body ? 0.34 : h - 0.12, fontFace: F, fontSize: o.fs || 11.5, bold: true, color: o.tc || WHITE, align: o.align || "center", valign: "middle" });
  if (body) s.addText(NB(body), { x: x + 0.1, y: y + 0.4, w: w - 0.2, h: h - 0.46, fontFace: F, fontSize: o.bfs || 9.5, color: o.bc || TXT, align: o.align || "center", valign: "top", lineSpacingMultiple: 1.2 });
}
function vline(s, x, y1, y2, color, dash, arrow) {
  const up = y2 < y1;
  s.addShape("line", { x, y: Math.min(y1, y2), w: 0, h: Math.abs(y2 - y1), flipV: up, line: { color: color || DIM, width: 1.25, dashType: dash ? "dash" : "solid", endArrowType: arrow ? "triangle" : undefined } });
}
function hline(s, x1, x2, y, color, dash, arrow) {
  const back = x2 < x1;
  s.addShape("line", { x: Math.min(x1, x2), y, w: Math.abs(x2 - x1), h: 0, flipH: back, line: { color: color || DIM, width: 1.25, dashType: dash ? "dash" : "solid", endArrowType: arrow ? "triangle" : undefined } });
}
function pill(s, x, y, w, text, color, filled) {
  s.addShape("roundRect", { x, y, w, h: 0.3, fill: { color: filled ? color : BG }, line: { color, width: 1 }, rectRadius: 0.15 });
  s.addText(text, { x, y, w, h: 0.3, fontFace: F, fontSize: 9, bold: true, color: filled ? BG : color, align: "center", valign: "middle" });
}
function label(s, x, y, w, text, color, o) { o = o || {}; s.addText(NB(text), { x, y, w, h: o.h || 0.3, fontFace: F, fontSize: o.fs || 11, bold: o.bold !== false, color: color || WHITE, align: o.align || "left", valign: "middle" }); }
function para(s, x, y, w, h, text, o) { o = o || {}; s.addText(NB(text), { x, y, w, h, fontFace: F, fontSize: o.fs || 10, color: o.color || TXT, valign: o.valign || "top", lineSpacingMultiple: o.ls || 1.28, align: o.align || "left", bold: !!o.bold }); }
// 상태 pill 색: 시연 가능(GREEN) · 구축 중(ORANGE) · 로드맵(PURPLE) · 완료(GREEN) · 일부(ORANGE) · 대기(DIM)
const ST = { demo: ["시연 가능", GREEN], building: ["구축 중", ORANGE], roadmap: ["로드맵", PURPLE], done: ["완료", GREEN], part: ["일부", ORANGE], wait: ["대기", DIM], code: ["코드 측 충족", BLUE] };
const stCell = k => ({ text: ST[k][0], color: ST[k][1], bold: true, align: "center" });
const B = t => ({ text: t, bold: true, color: WHITE });

// 작은 카드: 태그·제목·본문을 위에서부터 붙여 쓴다(cards는 본문 위치가 고정이라 낮은 카드에서 비어 보임)
function mini(s, items, y, h) {
  const n = items.length, G = 0.28, CW = (W - 2 * MX - G * (n - 1)) / n;
  items.forEach((it, i) => {
    const x = MX + i * (CW + G);
    s.addShape("rect", { x, y, w: CW, h, fill: { color: CARD }, line: { color: LINE, width: 0.75 } });
    s.addShape("rect", { x, y, w: CW, h: 0.055, fill: { color: it.accent } });
    let yy = y + 0.16;
    if (it.tag) { s.addText(it.tag, { x: x + 0.24, y: yy, w: CW - 0.48, h: 0.24, fontFace: F, fontSize: 9.5, bold: true, color: it.accent }); yy += 0.26; }
    s.addText(NB(it.title), { x: x + 0.24, y: yy, w: CW - 0.48, h: 0.34, fontFace: F, fontSize: 13, bold: true, color: WHITE, valign: "middle" });
    s.addText(NB(it.body), { x: x + 0.24, y: yy + 0.4, w: CW - 0.48, h: y + h - yy - 0.5, fontFace: F, fontSize: it.fs || 10.5, color: TXT, valign: "top", lineSpacingMultiple: 1.25 });
  });
}

/* ═══════ 01 표지 ═══════ */
let s = pptx.addSlide();
s.background = { color: BG };
s.addShape("rect", { x: 0, y: 0, w: W, h: 0.055, fill: { color: CYAN } });
logo(s);
s.addText("CLASSMETHOD KOREA  —  NEW BUSINESS WORK LOG", { x: MX, y: 1.9, w: 9, h: 0.3, fontFace: F, fontSize: 11, bold: true, color: CYAN });
s.addText("Claude 도입 네비게이터\n작업 정리 (10.24 ~ 10.25)", { x: MX, y: 2.3, w: 11.8, h: 1.7, fontFace: F, fontSize: 40, bold: true, color: WHITE, valign: "top", lineSpacingMultiple: 1.12 });
s.addShape("rect", { x: MX, y: 4.2, w: 0.9, h: 0.06, fill: { color: CYAN } });
s.addText("답변 엔진 추상화 · 공식 문서 코퍼스 · 유료 옵션 설계 · 고객사 운영 컨텍스트(F11)", { x: MX, y: 4.42, w: 11.8, h: 0.4, fontFace: F, fontSize: 14, color: TXT });
s.addText("커밋 12건(7513a87 → bef2788)의 결정·구현·검증 결과와 남은 일을 한 권으로. 상세는 저장소 docs/ 와 ADR-013·014·015.", { x: MX, y: 4.9, w: 11.8, h: 0.6, fontFace: F, fontSize: 11.5, color: DIM, lineSpacingMultiple: 1.25 });
s.addText(`Ver. ${VER}  ·  내부 공유용 · 대외 배포 금지  ·  작성 신부헌`, { x: MX, y: H - 0.85, w: 11, h: 0.3, fontFace: F, fontSize: 10.5, color: "6C8199" });

/* ═══════ 02 요약 ═══════ */
s = slide("01 — 요약", "이틀 동안 무엇이 바뀌었나", "기능 3묶음과 사업 설계 1묶음. 모두 main에 푸시했고 테스트는 전부 통과합니다.");
cards(s, [
  { accent: CYAN, tag: "S1 · S3", title: "답변 엔진을\n갈아끼울 수 있게", body: "고객 화면(임직원·관리자) 기반을 깔고, 검색·생성을 AnswerEngine 인터페이스 뒤로 옮겼다.\n테넌트별로 own·STORM을 고른다.", fs: 10.5 },
  { accent: GREEN, tag: "ADR-014", title: "공식 문서를\n두 번째 근거로", body: "공식 문서 채택 → 헤딩 청크 → own 엔진 검색 → 등급 D 답 → Silver 후보 자동 등록.\n한국어 질문은 한→영 사전으로 해결.", fs: 10.5 },
  { accent: GOLD, tag: "사업 설계", title: "유료 옵션으로\n파는 방식", body: "타겟은 AWS Marketplace 구독 고객.\n효과는 보장하지 않고 활용 방법별 기대 효과로 쓴다.\n일본 Cortex 사례를 종합했다.", fs: 10.5 },
  { accent: PURPLE, tag: "F11 · ADR-015", title: "고객사 규칙·용어를\n답변의 전제로", body: "관리자가 적은 규칙·용어가 답변 프롬프트 앞에 들어가고, 용어는 검색어를 넓힌다.\n답변에 「사내 규칙」 카드.", fs: 10.5 },
], 1.95, 3.55);
point(s, "검증: 단위 테스트 294건 · DB 통합 127건 통과, 골든 20문항 고정값 유지, 브라우저로 화면 확인. 결정은 grill-spec Q108~Q145를 거쳐 ADR 3건으로 남겼다.");
src(s, "근거: git log 7513a87..bef2788 · docs/adr/013·014·015 · docs/PRODUCTION_READINESS.md §4");

/* ═══════ 03 타임라인 ═══════ */
s = slide("02 — 커밋 타임라인", "커밋 12건, 순서대로", "모든 커밋은 요청 시에만 만들었고 pre-commit 훅(고객사명·시크릿 차단)을 통과했습니다.");
tbl(s, [
  ["날짜", "커밋", "내용", "묶음"],
  ["10.24", "7513a87", "S3 고객 화면(임직원·관리자)·i18n 기반 + 설계안 덱 v0.3", "S1 · S3"],
  ["10.24", "7760d0e", "S1 답변 엔진 추상화: AnswerEngine(own·fake), 테넌트별 answer.engine, 골든 하네스", "S1 · S3"],
  ["10.24", "e28a716", "사이오닉 미팅(10/26·27) 준비: 질문지 개정판, 한 장 브리프, PoC 기록 양식", "미팅"],
  ["10.25", "ef4c59b", "ADR-014 ① 공식 문서 후보 채택 흐름(분류 제안·S-### 코드·즉시 수집)", "ADR-014"],
  ["10.25", "12a5e02", "② 헤딩 청크 테이블·docs.index 작업", "ADR-014"],
  ["10.25", "e007d47", "③ own 엔진 두 번째 소스: 공식 청크 Hit·수화·등급 D·발췌 300자", "ADR-014"],
  ["10.25", "4a01708", "④ 등급 D 답 → Silver 후보 자동 등록(하루 20건)", "ADR-014"],
  ["10.25", "af5c64b · 4eb3c9c", "⑤ 골든 20문항·임베딩 판단 자료 → A안 한→영 검색어 사전", "ADR-014"],
  ["10.25", "425f28a · dadd7f1", "타겟·역할·3단계 시나리오, 기대 효과 표기, Cortex 사례 종합", "사업 설계"],
  ["10.25", "bef2788", "F11 고객사 운영 컨텍스트 v1(용어·규칙)", "F11"],
], { fontSize: 10.5, rowH: 0.4, colW: [0.85, 1.85, 7.9, 1.28] });
src(s, "근거: git log --since=2026-10-23 (origin/main = bef2788)");

/* ═══════ 04 S1 ═══════ */
s = slide("03 — S1 답변 엔진 추상화 (ADR-013)", "엔진은 바꿔도, 검증·저장은 공통 층이", "사이오닉 STORM 연동 전에 자체 엔진(own)을 인터페이스 뒤로 옮겨, 같은 질문으로 두 엔진을 비교할 수 있게 했습니다.");
steps(s, [
  ["엔진 선택", "테넌트 설정 answer.engine\n(own 기본 · storm · 시험용 fake)\n운영자가 /tenants에서 변경, 감사 기록"],
  ["캐시", "키 = 정규화 질문 + 플랜 + 엔진\n엔진을 바꾸면 캐시가 섞이지 않는다"],
  ["search", "엔진이 후보 id·점수만 돌려준다\n(Hit: kind gold | official)"],
  ["수화", "공통 층이 RLS로 본문을 다시 읽는다\n남의 테넌트 id는 버린다"],
  ["generate", "직반환이 안 되면 생성 1회\n엔진이 문장·인용 번호를 돌려준다"],
  ["검증·저장", "groundSentences로 인용 대조\ninquiries.engine에 답한 엔진 기록"],
], 1.95, 2.55, CYAN);
mini(s, [
  { accent: RED, title: "폴백하지 않는다", body: "선택한 엔진이 죽으면 다른 엔진으로 넘기지 않고 engine_unavailable로 담당자에게 넘긴다. 일일 요약에 건수.", tfs: 13, fs: 10.5 },
  { accent: GREEN, title: "결과가 같음을 고정", body: "골든 하네스로 추상화 전후 10/10 동일 확인. 이후 ③~⑤·A안까지 20/20 동일 유지.", tfs: 13, fs: 10.5 },
  { accent: BLUE, title: "계약 테스트", body: "fake 엔진(테스트 전용)으로 정상·빈 결과·장애·잘못된 인용을 재현해 공통 층을 검증.", tfs: 13, fs: 10.5 },
], 4.7, 1.75);
src(s, "근거: src/lib/answer/(types·own·fake·registry·validate) · src/lib/ask/ask.ts · docs/adr/013 · grill-spec Q108~Q118");

/* ═══════ 05 미팅 준비 ═══════ */
s = slide("04 — 사이오닉 미팅 준비 (10/26·27)", "S1 결과로 질문지를 다시 썼다", "STORM을 붙일 때 필요한 것만 묻도록, 인터페이스·수화·계량 기준으로 질문을 맞췄습니다.");
cards(s, [
  { accent: CYAN, tag: "STORM_DIRECTION §5", title: "질문지 10항목 개정", body: "search가 id·점수만 줄 수 있는지\n본문 수화를 우리 쪽 RLS로 할 수 있는지\n토큰·요금 계량을 호출 단위로 받을 수 있는지\n테넌트 격리·삭제(purge)·장애 시 응답", fs: 10.5 },
  { accent: GOLD, tag: "docs/ref", title: "한 장 브리프", body: "미팅 목적, 우리가 이미 정한 것(ADR-013), 상대에게 받아야 할 답, 결정 대기 항목(Q102~Q104)을 한 장에.\n외부인 실명은 넣지 않았다.", fs: 10.5 },
  { accent: GREEN, tag: "docs/ref", title: "PoC 테스트 기록 양식", body: "직접 채울 수 있는 표: 질문 · 기대 답 · STORM 답 · 출처 일치 · 응답 시간 · 비고.\n테스트 계정 정보는 문서에 적지 않는다.", fs: 10.5 },
], 1.95, 3.5);
point(s, "미팅 뒤 할 일: §5 결과 표를 채우고 Q102·Q103·Q104를 결정한 다음 S2(STORM 어댑터)를 시작한다.");
src(s, "근거: docs/STORM_DIRECTION.md §5 · docs/ref/storm_meeting_2026-10-26_brief.md · docs/ref/storm_poc_test_2026-10.md");

/* ═══════ 06 ADR-014 ①~④ ═══════ */
s = slide("05 — 공식 문서 코퍼스 (ADR-014 ①~④)", "공식 문서를 검수 전 근거로 쓰는 4단계", "grill-spec Q119~Q131 결정대로 구현. 공식 문서는 검수된 Gold보다 한 단계 낮은 등급(D)으로만 답합니다.");
steps(s, [
  ["채택", "발견 후보를 운영자가 /assets에서 채택\n자동 분류는 제안만\nS-### 코드 부여 → 즉시 기준선 수집"],
  ["청크", "헤딩 기준 ≤1,200자\n코드 블록·표 보존\nofficial_doc_chunks(전문검색·trigram)\n변경 문서만 docs.index로 재생성"],
  ["검색·답", "own 엔진이 Gold + 공식 청크 반환\n컨텍스트 Gold 8 + 공식 4\n공식만 인용하면 등급 D·안내 문구\n출처는 발췌 300자 + 원문 링크"],
  ["자산화", "등급 D 답 → 공용 Silver 후보 자동 등록\n하루 20건, 같은 질문 하루 1회\n마스킹·시효 감지, 자동 게시 없음\n검수 큐에 「자동 후보」 배지"],
], 1.95, 2.75, GREEN);
mini(s, [
  { accent: GOLD, title: "원문 통째 노출 금지", body: "사용자에게는 발췌 300자와 헤딩 경로·링크만. 문서가 바뀌어 청크가 교체되면 옛 D 답 캐시는 무효.", tfs: 13, fs: 10.5 },
  { accent: CYAN, title: "사람이 승인해야 Gold", body: "자동 등록은 후보까지. 승인하면 공식 문서 코드가 근거(officialRefs) 기본값으로 붙는다.", tfs: 13, fs: 10.5 },
], 4.9, 1.6);
src(s, "근거: src/lib/docs/(adopt·chunk·index) · src/lib/ask/retrieve.ts · src/lib/answer/autocandidate.ts · docs/adr/014");

/* ═══════ 07 ⑤ 골든 측정 ═══════ */
s = slide("06 — 골든 20문항 측정 (ADR-014 ⑤)", "한국어 질문이 영어 문서에 닿지 않았다", "가짜 FAQ 10건 + 공식 문서 픽스처 3건, 질문 20문항으로 검색 재현율을 쟀습니다.");
tbl(s, [
  ["측정 항목", "사전 적용 전", "A안(한→영 사전) 적용 후", "판정"],
  ["Gold FAQ 재현율 @1", "10 / 11", "10 / 11", { text: "유지", color: GREEN, bold: true, align: "center" }],
  ["공식 문서 · 영어 질문 @5", "4 / 4", "4 / 4", { text: "유지", color: GREEN, bold: true, align: "center" }],
  ["공식 문서 · 한국어 질문 @5", { text: "1 / 4", color: RED, bold: true }, { text: "4 / 4", color: GREEN, bold: true }, { text: "해결", color: GREEN, bold: true, align: "center" }],
  ["공식 문서 미검출", { text: "3건", color: RED, bold: true }, { text: "0건", color: GREEN, bold: true }, { text: "해결", color: GREEN, bold: true, align: "center" }],
  ["답변 결과 고정(20문항)", "-", "20 / 20 동일", { text: "후퇴 없음", color: GREEN, bold: true, align: "center" }],
], { fontSize: 12, rowH: 0.48, colW: [3.6, 2.6, 3.4, 2.28], y: 1.95 });
mini(s, [
  { accent: GREEN, tag: "A안 · 완료", title: "한→영 검색어 사전", body: "약 60개 키. 영문 단어는 OR 전문검색. 미검출이 생기면 단어를 더하고 npm run golden으로 전후 비교.", tfs: 13, fs: 10 },
  { accent: ORANGE, tag: "B안 · 보류", title: "임베딩 검색", body: "골든 54문항이 모인 뒤 다시 잰다. 다국어 임베딩 공급자는 DN-4 결정 뒤.", tfs: 13, fs: 10 },
  { accent: DIM, tag: "C안 · 안 함", title: "질문 번역 호출", body: "질문마다 AI 호출이 늘어 토큰 절약 원칙과 충돌.", tfs: 13, fs: 10 },
], 5.0, 1.75);
src(s, "근거: scripts/golden/run.mts · docs/golden/EMBEDDING_DECISION_2026-10-25.md · src/lib/ask/glossary.ts · 수치는 픽스처 기준 실측(실제 문서 규모와 다름)");

/* ═══════ 08 사업 설계 ═══════ */
s = slide("07 — 타겟 · 판매 방식 · 표현 원칙", "민간 잠재고객에게 파는 유료 옵션", "공공기관 제안이 아니라 일반 잠재고객용 영업 덱의 유료 옵션입니다. 효과는 보장하지 않습니다.");
cards(s, [
  { accent: CYAN, tag: "타겟", title: "AWS Marketplace 구독\nClaude Enterprise 고객", body: "비중이 가장 큰 경로를 1순위로.\nBedrock 패키지 고객은 2순위.\n역할: 임직원(질문) · 고객사 관리자(답·규칙) · 클래스메소드 운영자(검수·설정)", fs: 10.5 },
  { accent: GREEN, tag: "도입 시나리오 3단계", title: "따라 할 수 있는 순서", body: "1 확정 FAQ로 자주 묻는 질문을 앱이 답한다\n2 미해결 질문을 관리자가 답해 사내 FAQ로 쌓는다\n3 반복되는 AI 호출을 앱(직반환·캐시)으로 바꾼다", fs: 10.5 },
  { accent: GOLD, tag: "표현 원칙 (DM-87)", title: "보장 대신\n활용 방법별 기대 효과", body: "금지: 「토큰 0 보장」 「N% 감소 보장」 「정확도 보장」\n허용: 활용 방법 · 기대 효과 · 측정 지표 · 수치의 성격(실측/추정/목표)을 함께 적는다", fs: 10.5 },
], 1.95, 3.45);
point(s, "토큰 원칙: AI를 부르지 않는 경로(확정 FAQ 직반환·캐시·사내 컨텍스트 선정)는 토큰이 들지 않는다. 생성이 필요할 때만 호출한다. 이것도 「보장」이 아니라 설계 원칙으로 말한다.");
src(s, "근거: docs/PRD.md §2-1·§2-2·§5 · docs/DEMO.md DM-87 · 고객 소개 덱 11장(08 「기대 효과」) · 설계안 덱 v0.4 03장");

/* ═══════ 09 Cortex → ADR-015 ═══════ */
s = slide("08 — 일본 Cortex 사례 → ADR-015", "Cortex에서 빌려온 것: 컨텍스트 층", "본사 Cortex는 개발 프로젝트의 컨텍스트 층. 우리는 「Claude 도입·운영」의 컨텍스트 층으로 유료 버전을 정의했습니다.");
tbl(s, [
  ["Cortex에 있는 것", "우리 쪽 대응", "상태"],
  ["4구획 컨텍스트(결정·용어·담당자·규칙)", "F11 고객사 운영 컨텍스트 — 테넌트별 레코드, 생성 전제·검색 확장", stCell("done")],
  ["Markdown 지식을 Claude에 연결", "F12 ① Gold Markdown+frontmatter 내보내기(ZIP)", stCell("roadmap")],
  ["MCP 서버로 에이전트가 읽기", "F12 ② 읽기 전용 MCP 서버(v2, DN-3 뒤)", stCell("roadmap")],
  ["근거 경로를 보여 주는 뷰", "Q135 근거 경로 뷰 (질문 → 후보 → 인용)", stCell("wait")],
  ["영업 자료의 검토 질문·절차", "Q136 영업 덱 검토 질문·절차, §2-2 연속성 행", stCell("wait")],
], { fontSize: 11, rowH: 0.48, colW: [4.2, 6.2, 1.48] });
point(s, "결정: grill-spec Q132~Q145 전부 권장 답 채택 → ADR-015. 순서는 F11 용어·규칙 → 결정·담당자 → F12 내보내기 → MCP.", 5.25);
src(s, "근거: docs/JP_CASES_SYNTHESIS.md · docs/adr/015-고객사-운영-컨텍스트와-내보내기-MCP.md · PRD F11·F12");

/* ═══════ 10 F11 구현 ═══════ */
s = slide("09 — F11 고객사 운영 컨텍스트 v1", "관리자가 적은 규칙이 답변의 전제가 된다", "검색 후보가 아니라 생성의 전제입니다. 인용·등급·캐시 키는 바뀌지 않습니다.");
{
  const y = 2.0, bw = 2.7, gap = 0.42;
  const xs = [MX, MX + bw + gap, MX + 2 * (bw + gap), MX + 3 * (bw + gap)];
  box(s, xs[0], y, bw, 1.5, "① 관리자 작성", "/app/admin 「사내 컨텍스트」 카드\n규칙 · 용어(동의어 · 영문)\n개정은 supersede, 폐기는 retire", PURPLE);
  box(s, xs[1], y, bw, 1.5, "② 저장", "tenant_context_records\n(분류 B: 자기 테넌트만)\n근거 · 작성자 · 감사 기록", PURPLE);
  box(s, xs[2], y, bw, 1.5, "③ 질문 시 선정", "겹치는 레코드 상위 5건\n≤1,500자 · 규칙 가중\n용어 → 검색 토큰 확장", PURPLE);
  box(s, xs[3], y, bw, 1.5, "④ 답변", "프롬프트 맨 앞 「사내 컨텍스트」\n답변 아래 「사내 규칙·용어」 카드\n사실·수치는 번호 후보에서만", PURPLE);
  for (let i = 0; i < 3; i++) hline(s, xs[i] + bw + 0.04, xs[i + 1] - 0.04, y + 0.75, PURPLE, false, true);
}
mini(s, [
  { accent: RED, title: "입력 게이트", body: "제목 2~120자 · 내용 5~2,000자\n이메일 · 전화 · 마스킹 사전 표현 금지\n담당자 레코드에 개인 연락처 금지\n용어가 아니면 근거 필수", tfs: 13, fs: 10 },
  { accent: GREEN, title: "토큰 영향", body: "선정은 DB와 순수 함수라 AI 호출 없음.\n생성이 일어날 때만 블록 길이만큼 입력 토큰이 는다.", tfs: 13, fs: 10 },
  { accent: BLUE, title: "검증", body: "단위 29건 · DB 4건(격리 · 프롬프트 순서 · 용어로 Gold 검색 · 개정 이력).\n브라우저: 규칙 저장 → SSO 질문에 카드 표시.", tfs: 13, fs: 10 },
], 3.85, 2.25);
src(s, "근거: src/lib/tenant/context.ts · prisma/migrations/20261026000000_f11_tenant_context · tests/context(.db).test.ts · 결정·담당자 종류는 저장만 지원, 화면은 v1 후반");

/* ═══════ 11 검증 현황 ═══════ */
s = slide("10 — 검증 현황", "테스트와 화면 확인 결과", "숫자는 2026-10-25 개발 환경 실측입니다. 실제 Claude API 호출 경로는 이번 범위에서 검증하지 않았습니다.");
tbl(s, [
  ["항목", "결과", "비고"],
  ["단위 테스트 (npm test)", { text: "294건 통과", color: GREEN, bold: true }, "F11 29건 · 사전 · 자동 후보 · 청크 · 엔진 계약 포함"],
  ["DB 통합 테스트 (npm run test:db)", { text: "127건 통과", color: GREEN, bold: true }, "실제 DB · RLS. 파일을 하나씩 실행(교착 방지)"],
  ["골든 하네스 (npm run golden)", { text: "20 / 20 동일", color: GREEN, bold: true }, "추상화 · 공식 문서 · 사전 적용 전후 후퇴 없음"],
  ["타입 · 린트", { text: "통과", color: GREEN, bold: true }, "tsc --noEmit, eslint (변경 파일)"],
  ["브라우저 확인", { text: "확인", color: GREEN, bold: true }, "/app/admin 규칙 · 용어 저장, 문의창구 답변의 「사내 규칙·용어」 카드"],
  ["실제 AI 생성 경로", { text: "미검증", color: ORANGE, bold: true }, "개발 서버에서 Anthropic 호출 1건 실패 로그. 테스트는 가짜 응답기로 검증"],
  ["CI (GitHub Actions)", { text: "미실행", color: ORANGE, bold: true }, "한도 초과로 2026-11-01까지 정지. 로컬 훅 · 테스트로 대신함"],
], { fontSize: 11, rowH: 0.5, colW: [3.9, 2.0, 5.98] });
src(s, "근거: docs/TEST.md Current State · PROGRESS.md · 개발 서버 로그(ai.call_failed 1건)");

/* ═══════ 12 다음 작업 ═══════ */
s = slide("11 — 다음 작업", "남은 일과 누가 하는가", "개발은 제가 이어서 진행할 수 있고, 표시한 항목은 직접 하셔야 진행됩니다.");
tbl(s, [
  ["순서", "작업", "담당", "선행 조건"],
  ["1", "F12 ① Gold Markdown 내보내기 ZIP · 다운로드 라우트 게이트", "개발", "없음 (ADR-015 결정 완료)"],
  ["2", "F11 후반: 결정 · 담당자 화면, 골든 테넌트 용어 픽스처", "개발", "없음"],
  ["3", "사이오닉 미팅 → §5 결과 표 · Q102~Q104 결정 → S2 STORM 어댑터", { text: "직접 + 개발", color: GOLD, bold: true }, "10/26 · 27 미팅"],
  ["4", "PoC 테스트 기록 양식 채우기", { text: "직접", color: GOLD, bold: true }, "테스트 계정 접속"],
  ["5", "공식 문서 후보 72건 채택 (/assets)", { text: "직접", color: GOLD, bold: true }, "운영자 로그인"],
  ["6", "76문항 승인 → 골든 54문항 → 임베딩 재측정", { text: "직접 + 개발", color: GOLD, bold: true }, "검수 큐 승인"],
  ["7", "DN-1~4 결정 (DN-3 MCP · DN-4 임베딩 공급자 포함)", { text: "직접", color: GOLD, bold: true }, "-"],
  ["8", "CI 첫 실행", "개발", "2026-11-01 이후"],
], { fontSize: 11, rowH: 0.46, colW: [0.8, 6.6, 1.7, 2.78] });
src(s, "근거: docs/ROADMAP.md · docs/PRODUCTION_READINESS.md DN-1~4 · docs/adr/015");

const OUT = path.join(__dirname, `claude-nav_작업정리_${VER}.pptx`);
pptx.writeFile({ fileName: OUT }).then(f => console.log("written:", f, "slides:", pageNo + 1));
