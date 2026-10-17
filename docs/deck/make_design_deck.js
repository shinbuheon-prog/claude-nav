// claude-nav — Claude 도입 네비게이터 전체 흐름 설계안 (16:9 · 14장 · 내부 기획용)
// 벤치마크: 高垣 龍平 「AI Ready なコンテキスト基盤…」(Cortex, 2026.09.16) 도식 4종 + Claude Code 실전 사례집 P1~P6
// 빌드: node docs/deck/make_design_deck.js  (pptxgenjs는 10_Claude영업/02_템플릿·스킬에셋/문서생성기/덱빌더/node_modules 재사용)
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
const TOTAL = 14;
const FOOT = "Claude 도입 네비게이터 (claude-nav) 전체 흐름 설계안 · 내부 기획용 · Classmethod Korea";
const NB = t => (typeof t === "string" ? t.replace(/(\d)(?=\d)/g, "$1⁠").replace(/(\d)(시트|개월|명|원|일|회|종|건|%)/g, "$1⁠$2") : t);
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
    return { text: NB(cell.text), options: { fontFace: F, fontSize: opt.fontSize, valign: "middle", color: i === 0 ? CYAN : (cell.color || TXT), bold: i === 0 || !!cell.bold, fill: { color: i === 0 ? DEEP : (i % 2 === 0 ? CARD : "0D1727") }, align: cell.align || "left" } };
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
    s.addText(NB(it.title), { x: x + 0.24, y: y + (it.tag ? 0.5 : 0.24), w: CW - 0.48, h: 0.62, fontFace: F, fontSize: 15, bold: true, color: WHITE, valign: "top" });
    s.addText(NB(it.body), { x: x + 0.24, y: y + 1.18, w: CW - 0.48, h: h - 1.3, fontFace: F, fontSize: it.fs || 11.5, color: TXT, valign: "top", lineSpacingMultiple: 1.28 });
  });
}
// 번호 단계 상자 N개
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
// 도식용 기본 요소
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
function pill(s, x, y, w, text, color) {
  s.addShape("roundRect", { x, y, w, h: 0.3, fill: { color: BG }, line: { color, width: 1 }, rectRadius: 0.15 });
  s.addText(text, { x, y, w, h: 0.3, fontFace: F, fontSize: 9, bold: true, color, align: "center", valign: "middle" });
}
const B = t => ({ text: t, bold: true, color: WHITE });

/* ═══════ 01 표지 ═══════ */
let s = pptx.addSlide();
s.background = { color: BG };
s.addShape("rect", { x: 0, y: 0, w: W, h: 0.055, fill: { color: CYAN } });
logo(s);
s.addText("CLASSMETHOD KOREA  —  NEW BUSINESS DESIGN DRAFT", { x: MX, y: 1.9, w: 9, h: 0.3, fontFace: F, fontSize: 11, bold: true, color: CYAN });
s.addText("Claude 도입 네비게이터\n전체 흐름 설계안", { x: MX, y: 2.3, w: 11.8, h: 1.7, fontFace: F, fontSize: 40, bold: true, color: WHITE, valign: "top", lineSpacingMultiple: 1.12 });
s.addShape("rect", { x: MX, y: 4.2, w: 0.9, h: 0.06, fill: { color: CYAN } });
s.addText("Claude Enterprise 도입 고객사에 유료로 배포하는 도입지원 웹앱 — 자산화 · 문의창구 · 대시보드 · 팀 지식 계층", { x: MX, y: 4.42, w: 11.8, h: 0.4, fontFace: F, fontSize: 14, color: TXT });
s.addText("컨텍스트 레이어 도식(Cortex, 2026.09.16 본사 세미나)과 Claude Code 실전 사례집의 운영 패턴을 벤치마크", { x: MX, y: 4.9, w: 11.5, h: 0.36, fontFace: F, fontSize: 12, color: DIM });
s.addText("Ver. 2026.10.16 (초안 v0.1)  ·  내부 기획용 · 대외 배포 금지  ·  작성 신부헌", { x: MX, y: H - 0.85, w: 10, h: 0.3, fontFace: F, fontSize: 10.5, color: "6C8199" });

/* ═══════ 02 한눈에 ═══════ */
s = slide("01 — 요약", "답변서 PDF와 미팅 설명을, 고객사가 스스로 쓰는 제품으로", "고객사 26곳에 쌓인 도입지원 자산을 한 번 정제해 두고, 계약 날인 이후 온보딩 때 접근 권한을 부여합니다.");
cards(s, [
  { accent: RED, tag: "지금의 문제", title: "자산이 파일 단위로 흩어지고\n단가가 PDF에 굳는다", body: "답변서·가이드가 고객별 PDF로만 남아 다음 고객에게 다시 만든다.\n도입 후 사내 질문은 담당자 한 사람에게 몰리고, 그 사람이 다시 당사에 묻는다.\n사용량은 콘솔 CSV를 손으로 계산한다." },
  { accent: CYAN, tag: "제품", title: "확정된 지식만 올려 두는\n도입지원 계층", body: "원본(공식 문서·답변서·사용량) 앞에 「확정 지식층」을 한 단 둔다.\n문의창구는 그 층에서만 답하고 출처를 반드시 남긴다.\n대시보드·FAQ·라이브러리·사례집이 같은 층을 읽는다." },
  { accent: GREEN, tag: "사업 가치", title: "라이선스와 별도 유료,\n갱신 근거까지 쌓인다", body: "고객사 월 정액(시트 구간별)으로 반복 매출.\n담당자 문의 50% 감소, 자체 해결률 70%를 목표 지표로.\n부서별 활용·절감 지표가 갱신 영업의 근거가 된다." },
], 1.95, 3.95);
point(s, "핵심 원칙 세 가지: 출처 없는 답변 금지 · 승인은 사람만 · 숫자는 실측/추정/미완을 구분해 표기 (실전 사례집 P2·P5 차용)");
src(s, "근거: docs/PRD.md §1~§3, §8 · 사례집 「Claude Code로 만든 8개 프로젝트」 공통 패턴");

/* ═══════ 03 전체 구조도 (Cortex 도식 1 벤치마크) ═══════ */
s = slide("02 — 전체 구조", "정보 소스 → 확정 지식층 → 사람: 세 층으로 본 전체 그림", "Cortex의 「情報ソース → Context Layer(Gold) → 人間」 구조를 도입지원 도메인으로 옮긴 것입니다.");
{
  // 상단: 정보 소스 6칸
  const srcs = [
    ["Anthropic 공식 문서", "support · docs · trust\n일 1회 수집·요약", BLUE],
    ["당사 답변서·덱", "01_고객사 · 00_마스터\n24건 시드 (읽기 전용)", BLUE],
    ["관리콘솔 데이터", "Analytics API (v1)\nCSV 업로드 (폴백)", GREEN],
    ["임직원 등록", "프롬프트 · 프로젝트 · Skill\n유즈케이스 사례", ORANGE],
    ["고객사 관리자", "사내 FAQ 답변\n승격 승인", ORANGE],
    ["Compliance API", "대화 로그 · 감사 로그\n(v2 · opt-in)", DIM],
  ];
  const n = srcs.length, G = 0.18, CW = (W - 2 * MX - G * (n - 1)) / n, Y0 = 1.9, H0 = 0.86;
  srcs.forEach((it, i) => {
    const x = MX + i * (CW + G);
    box(s, x, Y0, CW, H0, it[0], it[1], it[2], { fs: 11, bfs: 9 });
    vline(s, x + CW / 2, Y0 + H0, Y0 + H0 + 0.22, it[2], it[2] === DIM);
    hline(s, x + CW / 2, W / 2, Y0 + H0 + 0.22, it[2], it[2] === DIM);
  });
  vline(s, W / 2, Y0 + H0 + 0.22, Y0 + H0 + 0.5, CYAN, false, true);
  // 중앙: 네비게이터 + Gold 5칸
  const Y1 = Y0 + H0 + 0.5, H1 = 2.25;
  s.addShape("rect", { x: MX, y: Y1, w: W - 2 * MX, h: H1, fill: { color: "0C1A2E" }, line: { color: CYAN, width: 1.25 }, rectRadius: 0.1 });
  s.addText("Claude 도입 네비게이터", { x: MX + 0.3, y: Y1 + 0.08, w: 6, h: 0.34, fontFace: F, fontSize: 14, bold: true, color: WHITE });
  s.addText("고객사별 테넌트. 원본을 읽어 정제하고, 확정된 것만 아래 층에 올린다", { x: MX + 4.2, y: Y1 + 0.1, w: 7.5, h: 0.3, fontFace: F, fontSize: 10, color: DIM });
  const GY = Y1 + 0.5, GH = H1 - 0.62, GX = MX + 0.3, GW = W - 2 * MX - 0.6;
  s.addShape("rect", { x: GX, y: GY, w: GW, h: GH, fill: { color: "13223A" }, line: { color: GOLD, width: 1 }, rectRadius: 0.08 });
  s.addText("확정 지식층 (Gold)  —  사람이 승인한 것만 놓인다", { x: GX + 0.2, y: GY + 0.06, w: 8, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: GOLD });
  const gold = [["FAQ", "공용 + 고객사\n시효 태그"], ["가이드 · 교육", "관리자 · 임직원\n카드형 콘텐츠"], ["라이브러리", "프롬프트 · 프로젝트\nSkill"], ["사례집", "만든 것·활용·규모\n상태·사고와 대응"], ["사용량 지표", "실측 / 잠정\n라벨 필수"], ["운영 규칙", "시효 · 마스킹\n보존 기간"]];
  const gn = gold.length, gg = 0.16, gw = (GW - 0.4 - gg * (gn - 1)) / gn, gy = GY + 0.42, gh = GH - 0.54;
  gold.forEach((g, i) => box(s, GX + 0.2 + i * (gw + gg), gy, gw, gh, g[0], g[1], GOLD, { fill: CARD2, fs: 11, bfs: 9, tc: WHITE }));
  // 하단: 사람 3역할
  const Y2 = Y1 + H1 + 0.42, roles = [["CM 운영자", "테넌트 개설 · 자산화 검수 · 에스컬레이션 응답", CYAN], ["고객사 관리자", "키 등록 · 대시보드 · 사내 FAQ · 승격 승인", GREEN], ["고객사 임직원", "질문 · 교육 · 라이브러리 등록 · 사례 작성", ORANGE]];
  const rw = 3.6, rg = 0.5, rx0 = (W - (rw * 3 + rg * 2)) / 2;
  roles.forEach((r, i) => {
    const x = rx0 + i * (rw + rg);
    vline(s, x + rw / 2, Y1 + H1, Y2, r[2], true, true);
    box(s, x, Y2, rw, 0.62, r[0], r[1], r[2], { fs: 11.5, bfs: 9 });
  });
  s.addText("점선: 출처를 거쳐 접근", { x: W / 2 + 0.15, y: Y1 + H1 + 0.08, w: 2.4, h: 0.26, fontFace: F, fontSize: 8.5, color: DIM, align: "left" });
}
src(s, "벤치마크: Cortex 전체 구조도(情報ソース→Context Layer(Gold)→人間) · 대응: docs/PRD.md §3, docs/ARCHITECTURE.md");

/* ═══════ 04 정제 3층 ═══════ */
s = slide("03 — 지식 정제 계층", "원본 → 정제 → 확정: 정제도에 따라 세 층으로 나눈다", "Cortex의 「精製度で 3 層」을 그대로 따릅니다. 전사에 보이는 것은 확정(Gold)뿐입니다.");
{
  const layers = [
    ["Bronze · 원본", "들어온 그대로 보관", "답변서 PDF · 덱 PPTX · 관리콘솔 CSV · Analytics API 응답 · (v2) 대화 로그\n임직원이 올린 프롬프트·Skill 원문\nS3 + asset_pages. 수정하지 않는다", DIM],
    ["Silver · 정제", "AI가 분해·요약·분류", "페이지 → Q&A 후보 1~3개 (출처 페이지 번호 보존)\n고객사명·담당자명·금액 마스킹 후보 표시\n단가·한도·모델명 감지 → 시효 태그 요청\nqa_candidates 큐 (status: pending)", BLUE],
    ["Gold · 확정", "사람이 승인한 것만", "검수자가 수정·폐기·승격. 승인자·일시 기록\n개인 → 부서 → 전사 승격 (promotions)\ncontents(status: published) — 문의창구·FAQ·교육이 읽는 유일한 층\nDB 트리거가 비인간 역할의 published 전환을 막는다", GOLD],
  ];
  const Y = 1.95, LH = 1.15, G = 0.2;
  layers.forEach((l, i) => {
    const y = Y + i * (LH + G);
    s.addShape("rect", { x: MX, y, w: W - 2 * MX, h: LH, fill: { color: CARD }, line: { color: l[3], width: 1 }, rectRadius: 0.08 });
    s.addShape("rect", { x: MX, y, w: 0.09, h: LH, fill: { color: l[3] } });
    s.addText(l[0], { x: MX + 0.3, y: y + 0.12, w: 2.6, h: 0.4, fontFace: F, fontSize: 15, bold: true, color: l[3] });
    s.addText(l[1], { x: MX + 0.3, y: y + 0.55, w: 2.6, h: 0.4, fontFace: F, fontSize: 10.5, color: TXT });
    s.addText(NB(l[2]), { x: MX + 3.1, y: y + 0.1, w: W - 2 * MX - 3.4, h: LH - 0.2, fontFace: F, fontSize: 10.5, color: TXT, valign: "middle", lineSpacingMultiple: 1.25 });
    if (i < 2) { vline(s, MX + 1.6, y + LH, y + LH + G, l[3], false, true); }
  });
  pill(s, W - MX - 3.2, Y + 2 * (LH + G) + LH - 0.42, 1.0, "실측", GREEN);
  pill(s, W - MX - 2.1, Y + 2 * (LH + G) + LH - 0.42, 1.0, "추정", ORANGE);
  pill(s, W - MX - 1.0, Y + 2 * (LH + G) + LH - 0.42, 1.0, "미완", PURPLE);
}
point(s, "승인 상태 전환은 사람만 한다(P2). 앱 규칙이 아니라 DB 함수·역할 정책으로 막고, 누가 승인했는지 남긴다.", H - 1.32);
src(s, "벤치마크: Cortex 「データを精製度で 3 層に分けて捉えている」 · 대응: docs/DB.md, prisma/sql/rls.sql guard_publish()");

/* ═══════ 05 파이프라인 4단계 ═══════ */
s = slide("04 — 자산화 파이프라인", "연결 → 동기화 → 증류 → 적재: 매일 도는 네 단계", "Cortex의 「繋ぐ · 同期 · 蒸留 · 追記」 파이프라인을 도입지원 소스에 맞춘 것입니다.");
{
  const st = [
    ["연결", "소스를 등록한다", "공식 문서 허용 도메인 목록\n고객사 Analytics API 키 (Secrets Manager)\n당사 영업 폴더 시드 24건\n임직원 등록 폼", CYAN],
    ["동기화", "매일 차분을 들여온다", "공식 문서: content_hash로 변경분만\nAnalytics: 전일 활동 (1일 지연)·비용(4h~24h)\n업로드: 즉시 S3 → 분해 큐", BLUE],
    ["증류", "확정 후보만 뽑는다", "페이지 → Q&A 분해 (Haiku급)\n마스킹 후보 · 시효 감지\n공식 문서 요약 + 링크 (원문 복제 금지)\n바뀐 문서 인용 FAQ에 재확인 표시", ORANGE],
    ["적재", "Gold 6칸에 쌓는다", "검수 통과 → FAQ · 가이드 · 라이브러리 · 사례집 · 사용량 지표 · 운영 규칙\n승격 기록 (promotions)\n임베딩 갱신 (pgvector)", GOLD],
  ];
  const n = 4, G = 0.3, CW = (W - 2 * MX - G * (n - 1)) / n, Y = 1.95, CH = 2.55;
  st.forEach((it, i) => {
    const x = MX + i * (CW + G);
    s.addShape("rect", { x, y: Y, w: CW, h: CH, fill: { color: i === 2 ? "0F2A3A" : CARD }, line: { color: it[3], width: i === 2 ? 1.5 : 0.75 }, rectRadius: 0.08 });
    s.addText(it[0], { x: x + 0.22, y: Y + 0.14, w: CW - 0.44, h: 0.42, fontFace: F, fontSize: 20, bold: true, color: WHITE });
    s.addText(it[1], { x: x + 0.22, y: Y + 0.56, w: CW - 0.44, h: 0.3, fontFace: F, fontSize: 11, color: it[3], bold: true });
    s.addText(NB(it[2]), { x: x + 0.22, y: Y + 0.95, w: CW - 0.44, h: CH - 1.05, fontFace: F, fontSize: 10, color: TXT, valign: "top", lineSpacingMultiple: 1.25 });
    if (i < n - 1) hline(s, x + CW, x + CW + G, Y + CH / 2, DIM, false, true);
  });
  // 하단 수렴 도식
  const Y2 = Y + CH + 0.35, srcs = ["공식 문서", "답변서·덱", "Analytics API", "CSV 업로드", "임직원 등록", "관리자 FAQ"];
  const sn = srcs.length, sg = 0.22, sw = (W - 2 * MX - sg * (sn - 1)) / sn;
  srcs.forEach((t, i) => {
    const x = MX + i * (sw + sg);
    box(s, x, Y2, sw, 0.42, t, null, LINE, { fs: 10, fill: CARD2 });
    vline(s, x + sw / 2, Y2 + 0.42, Y2 + 0.62, DIM, true);
    hline(s, x + sw / 2, W / 2, Y2 + 0.62, DIM, true);
  });
  vline(s, W / 2, Y2 + 0.62, Y2 + 0.82, GOLD, false, true);
  box(s, W / 2 - 2.2, Y2 + 0.82, 4.4, 0.44, "테넌트별 Gold 저장소 (RDS Postgres + pgvector · S3)", null, GOLD, { fs: 10.5, fill: "13223A" });
}
src(s, "벤치마크: Cortex 「繋ぐ·同期·蒸留·追記 / 毎晩 22 時に確定だけを抽出」 · 대응: docs/AI_SYSTEMS.md F6, docs/ARCHITECTURE.md 백그라운드 작업");

/* ═══════ 06 Gold → 근거 ═══════ */
s = slide("05 — 출처 규칙", "확정 지식에서 언제든 근거로 내려갈 수 있어야 한다", "Cortex의 「決定·用語·ルール·メンバー → 議事録·課題·資料へ」와 같은 구조. 문의창구의 모든 문장이 아래 셋 중 하나에 닿습니다.");
{
  const Y = 1.95, GH = 1.55;
  s.addShape("rect", { x: MX, y: Y, w: W - 2 * MX, h: GH, fill: { color: "13223A" }, line: { color: GOLD, width: 1.25 }, rectRadius: 0.1 });
  s.addText("확정 지식층 (Gold)", { x: MX + 0.25, y: Y + 0.08, w: 5, h: 0.32, fontFace: F, fontSize: 12.5, bold: true, color: GOLD });
  const g = [["FAQ", "Q · A · 시효 · 출처 n개"], ["가이드 · 교육", "카드 · 원본 페이지"], ["라이브러리", "프롬프트 · 작성자 · 승격 이력"], ["사례집", "숫자마다 실측/추정 라벨"]];
  const gn = 4, gg = 0.3, gw = (W - 2 * MX - 0.5 - gg * 3) / gn, gy = Y + 0.48;
  const gx = i => MX + 0.25 + i * (gw + gg);
  g.forEach((it, i) => box(s, gx(i), gy, gw, 0.9, it[0], it[1], GOLD, { fill: CARD2, fs: 12, bfs: 9.5 }));
  // 근거 3종
  const Y2 = Y + GH + 1.1, ev = [["공식 문서", "support.claude.com · docs · trust\nURL + 수집일 + content_hash\n요약만 보여주고 원문은 링크", BLUE], ["답변서 · 덱 페이지", "asset_pages (파일 · 페이지 번호)\n고객사명 마스킹 사본\n당사 검수자 · 검수일", CYAN], ["사용량 데이터", "Analytics API 응답 · CSV 행\ndata_refreshed_at 이전 = 실측\n이후 구간 = 잠정", GREEN]];
  const ew = 3.5, eg = 0.6, ex0 = (W - (ew * 3 + eg * 2)) / 2;
  ev.forEach((e, i) => {
    const x = ex0 + i * (ew + eg);
    box(s, x, Y2, ew, 1.25, e[0], e[1], e[2], { fs: 12, bfs: 9.5 });
    // Gold 각 칸에서 근거로 점선
    [0, 1, 2, 3].forEach(k => { const sx = gx(k) + gw / 2; s.addShape("line", { x: Math.min(sx, x + ew / 2), y: gy + 0.9, w: Math.abs(x + ew / 2 - sx), h: Y2 - (gy + 0.9), flipH: sx > x + ew / 2, line: { color: "3A4E68", width: 0.75, dashType: "dash" } }); });
  });
  s.addText("근거에 닿는다 (reaches the evidence)", { x: W / 2 - 2, y: Y + GH + 0.42, w: 4, h: 0.26, fontFace: F, fontSize: 9, color: DIM, align: "center" });
}
point(s, "출처를 댈 수 없으면 「확인 필요」로 남기고 관리자 → CM 운영자 순으로 에스컬레이션한다. 인용과 출처가 맞지 않는 답변은 자동 폐기.");
src(s, "벤치마크: Cortex Context Layer → Minutes·Issues·Documents · 대응: docs/AI_SYSTEMS.md F1 4단계 후처리, CLAUDE.md Domain Rules");

/* ═══════ 07 화면 설계안 ═══════ */
s = slide("06 — 화면 설계안", "드릴다운 3열: 분류 → 항목 → 근거", "Cortex 데모 화면(みどりマート)의 「경로(드릴다운)」 UI를 임직원 화면의 기본 탐색으로 씁니다. 아래는 와이어프레임입니다.");
{
  const X = MX, Y = 1.9, FW = W - 2 * MX, FH = 4.1;
  s.addShape("rect", { x: X, y: Y, w: FW, h: FH, fill: { color: "0E1930" }, line: { color: LINE, width: 1 }, rectRadius: 0.08 });
  // 헤더
  s.addShape("rect", { x: X, y: Y, w: FW, h: 0.5, fill: { color: "13223A" } });
  s.addText("○○제약  Claude 도입 네비게이터", { x: X + 0.2, y: Y, w: 5, h: 0.5, fontFace: F, fontSize: 12, bold: true, color: WHITE, valign: "middle" });
  s.addShape("roundRect", { x: X + FW - 2.9, y: Y + 0.1, w: 2.7, h: 0.3, fill: { color: ORANGE }, rectRadius: 0.15 });
  s.addText("도입에 대해 AI에게 묻기 (출처 포함)", { x: X + FW - 2.9, y: Y + 0.1, w: 2.7, h: 0.3, fontFace: F, fontSize: 9, bold: true, color: BG, align: "center", valign: "middle" });
  // 탭
  const tabs = ["Home", "FAQ (128)", "가이드 (42)", "라이브러리 (67)", "사례집 (19)", "대시보드", "관리"];
  let tx = X + 0.2; tabs.forEach((t, i) => { const tw = 0.3 + t.length * 0.14; s.addText(t, { x: tx, y: Y + 0.58, w: tw, h: 0.3, fontFace: F, fontSize: 10, bold: i === 1, color: i === 1 ? CYAN : TXT, valign: "middle" }); if (i === 1) s.addShape("rect", { x: tx, y: Y + 0.88, w: tw, h: 0.03, fill: { color: CYAN } }); tx += tw + 0.25; });
  s.addText("FAQ › 감사 로그 › 「감사 로그는 Team 플랜에도 있나요?」", { x: X + 0.2, y: Y + 1.0, w: 9, h: 0.28, fontFace: F, fontSize: 9.5, color: CYAN });
  // 3열
  const CY = Y + 1.35, CH = FH - 1.55, cg = 0.2, c1 = 2.6, c2 = 4.4, c3 = FW - 0.4 - c1 - c2 - 2 * cg;
  const col = (x, w, title) => { s.addShape("rect", { x, y: CY, w, h: CH, fill: { color: CARD }, line: { color: LINE, width: 0.75 } }); s.addText(title, { x: x + 0.12, y: CY + 0.06, w: w - 0.24, h: 0.3, fontFace: F, fontSize: 10, bold: true, color: DIM }); };
  col(X + 0.2, c1, "분류");
  ["플랜 · 비용 (31)", "SSO · 계정 (18)", "감사 로그 · 보안 (24) ◀", "데이터 보존 (12)", "프로젝트 · Skill (22)", "사용량 · 토큰 (21)"].forEach((t, i) => s.addText(t, { x: X + 0.32, y: CY + 0.42 + i * 0.33, w: c1 - 0.3, h: 0.3, fontFace: F, fontSize: 9.5, color: i === 2 ? WHITE : TXT, bold: i === 2 }));
  const x2 = X + 0.2 + c1 + cg; col(x2, c2, "감사 로그 · 보안 (24)");
  ["감사 로그는 Team 플랜에도 있나요?  ◀", "로그는 어디서 내보내나요?", "로그로 답할 수 없는 질문은?", "보존 기간은 어떻게 정하나요?", "퇴사자 계정은 어떻게 정리하나요?", "외부 공유는 누가 막나요?"].forEach((t, i) => { s.addShape("ellipse", { x: x2 + 0.14, y: CY + 0.5 + i * 0.33, w: 0.09, h: 0.09, fill: { color: i === 0 ? CYAN : GOLD } }); s.addText(t, { x: x2 + 0.3, y: CY + 0.4 + i * 0.33, w: c2 - 0.4, h: 0.3, fontFace: F, fontSize: 9.5, color: i === 0 ? WHITE : TXT, bold: i === 0 }); });
  const x3 = x2 + c2 + cg; col(x3, c3, "답과 근거");
  s.addText("아니요. 감사 로그는 Enterprise 플랜에서만 제공됩니다. Team 플랜은 관리자 콘솔의 구성원 관리까지입니다. [1][2]", { x: x3 + 0.14, y: CY + 0.4, w: c3 - 0.28, h: 0.8, fontFace: F, fontSize: 9.5, color: WHITE, lineSpacingMultiple: 1.25 });
  s.addText("[1] support.claude.com — Audit logs (수집 2026-10-15)\n[2] 당사 FAQ 자산 #A5-p7 · 검수 2026-09-29\n시효: 2026-09-16 이후 플랜 기준", { x: x3 + 0.14, y: CY + 1.25, w: c3 - 0.28, h: 0.85, fontFace: F, fontSize: 8.5, color: DIM, lineSpacingMultiple: 1.25 });
  pill(s, x3 + 0.14, CY + CH - 0.42, 1.05, "공식 근거 있음", GREEN);
  pill(s, x3 + 1.3, CY + CH - 0.42, 1.2, "당사 검수 완료", CYAN);
}
src(s, "벤치마크: Cortex 「ナレッジグラフ · 経路(ドリルダウン)」 화면 · 대응: docs/DESIGN.md Component Inventory (ContentCard · CitationChip)");

/* ═══════ 08 역할별 여정 ═══════ */
s = slide("07 — 사용자 흐름", "세 역할이 같은 Gold 층을 다른 방향에서 쓴다", "관리자용·임직원용 앱을 따로 만들지 않고 한 앱에서 역할로 나눕니다. 콘텐츠·FAQ·자산이 한 데이터에서 두 화면으로 흐르기 때문입니다.");
{
  const lanes = [
    ["CM 운영자", CYAN, ["테넌트 개설\n관리자 초대", "시드 24건 업로드\n→ Q&A 분해", "검수 · 마스킹\n시효 태깅", "공용 Gold 승격", "에스컬레이션 응답\n→ 공용 FAQ 추가"]],
    ["고객사 관리자", GREEN, ["Analytics 키 등록\n(또는 CSV)", "임직원 초대\n부서 매핑", "대시보드\n미사용 시트 식별", "사내 FAQ 작성\n승격 승인", "갱신 미팅\nROI 뷰 공유"]],
    ["고객사 임직원", ORANGE, ["질문 → FAQ 검색", "없으면 문의창구\n(출처 답변)", "교육 카드\n프롬프트 예시", "잘 쓴 프롬프트\n라이브러리 등록", "사례 작성\n(실측/추정 라벨)"]],
  ];
  const Y = 1.95, LH = 1.2, LG = 0.18, LW = 1.7;
  lanes.forEach((l, li) => {
    const y = Y + li * (LH + LG);
    s.addShape("rect", { x: MX, y, w: W - 2 * MX, h: LH, fill: { color: CARD }, line: { color: LINE, width: 0.75 } });
    s.addShape("rect", { x: MX, y, w: LW, h: LH, fill: { color: "13223A" } });
    s.addShape("rect", { x: MX, y, w: 0.08, h: LH, fill: { color: l[1] } });
    s.addText(l[0], { x: MX + 0.2, y, w: LW - 0.3, h: LH, fontFace: F, fontSize: 12.5, bold: true, color: l[1], valign: "middle" });
    const n = l[2].length, G = 0.32, SX = MX + LW + 0.25, SW = (W - MX - SX - 0.25 - G * (n - 1)) / n;
    l[2].forEach((t, i) => {
      const x = SX + i * (SW + G);
      box(s, x, y + 0.22, SW, LH - 0.44, t, null, l[1], { fs: 10, fill: CARD2 });
      if (i < n - 1) hline(s, x + SW, x + SW + G, y + LH / 2, DIM, false, true);
    });
  });
  // 역할 간 연결 표시
  s.addText("승격 흐름: 임직원(개인) → 관리자(부서·전사) → CM 운영자(공용)  ·  에스컬레이션: 임직원 → 관리자 → CM 운영자", { x: MX, y: Y + 3 * (LH + LG) - 0.05, w: W - 2 * MX, h: 0.3, fontFace: F, fontSize: 10, color: DIM });
}
src(s, "대응: docs/PRD.md §2 사용자, docs/AUTH.md Roles & Permissions");

/* ═══════ 09 기능 6개 매핑 ═══════ */
s = slide("08 — 기능 매핑", "기능 여섯 개가 소스와 Gold 칸에 어떻게 대응하는가", "PRD F1~F6을 앞의 세 층 구조 위에 놓은 표입니다.");
tbl(s, [
  ["기능", "입력 소스 (Bronze)", "정제 (Silver)", "쓰는 Gold 칸", "주 사용자", "버전"],
  [B("F1 문의창구"), "공식 문서 · 공용 자산 · 고객사 FAQ", "벡터 검색 → 인용 검증", "FAQ · 가이드", "임직원", "v0"],
  [B("F2 교육 콘텐츠"), "당사 덱 24건 · 일본 원본 5건", "페이지 → 카드 분해", "가이드 · 교육", "임직원 · 관리자", "v1"],
  [B("F3 대시보드"), "Analytics API · CSV 폴백", "스키마 버전 · 실측/잠정 라벨", "사용량 지표", "관리자", "v1"],
  [B("F4 지식 자산화"), "임직원 등록 · (v2) 대화 로그", "태깅 · 승격 워크플로우", "라이브러리 · 사례집", "임직원 → 관리자", "v1 / v2"],
  [B("F5 운영 FAQ"), "관리자 답변 · 미해결 질문", "FAQ 후보 자동 생성", "FAQ(고객사)", "관리자 · 임직원", "v0"],
  [B("F6 자산화 파이프라인"), "답변서 PDF · DOCX · PPTX", "Q&A 분해 · 마스킹 · 시효", "FAQ · 가이드(공용)", "CM 운영자", "v0"],
], { y: 1.95, fontSize: 10.5, rowH: 0.5, colW: [2.2, 2.9, 2.5, 2.0, 1.6, 0.68] });
point(s, "v0는 F6 → F5 → F1 순서로만 만든다. 파일럿 고객사 FAQ 15문항 + 마스터 FAQ가 골든 세트이고, 출처 누락 0건·오답 10% 미만이면 v1로 간다.", 5.75);
src(s, "대응: docs/PRD.md §3, docs/ROADMAP.md v0 판단 기준");

/* ═══════ 10 사용량 데이터 경로 ═══════ */
s = slide("09 — 사용량 연동", "Analytics API가 기본, CSV는 폴백", "2026-10-16 공식 문서로 확인. Claude Enterprise Analytics API는 Primary owner가 claude.ai 조직 설정에서 키를 발급합니다.");
{
  const CW = (W - 2 * MX - 0.3) / 2, Y = 1.95, CH = 2.6;
  box(s, MX, Y, CW, CH, null, null, GREEN, { fill: CARD });
  s.addText("기본 — Claude Enterprise Analytics API", { x: MX + 0.25, y: Y + 0.12, w: CW - 0.5, h: 0.34, fontFace: F, fontSize: 13, bold: true, color: GREEN });
  s.addText(NB("키: Primary owner가 발급, 스코프 read:analytics. 테넌트별 Secrets Manager 보관\n엔드포인트: /v1/organizations/analytics/ (x-api-key + anthropic-version)\n데이터: 사용자별 일간 활동(채팅·Claude Code·Cowork) · DAU/WAU/MAU · 좌석 수 · 대기 초대 · 프로젝트/Skill/커넥터 채택 · 사용자·조직별 토큰·비용\n신선도: 활동 1일 지연 · 비용 4~24시간, 월 마감 후 7일까지 수정\n제약: 2026-01-01 이후 · 조직당 60 rpm · Bedrock 경유 Claude Code 제외"), { x: MX + 0.25, y: Y + 0.5, w: CW - 0.5, h: CH - 0.6, fontFace: F, fontSize: 10, color: TXT, valign: "top", lineSpacingMultiple: 1.3 });
  const X2 = MX + CW + 0.3;
  box(s, X2, Y, CW, CH, null, null, ORANGE, { fill: CARD });
  s.addText("폴백 — 관리콘솔 CSV 업로드", { x: X2 + 0.25, y: Y + 0.12, w: CW - 0.5, h: 0.34, fontFace: F, fontSize: 13, bold: true, color: ORANGE });
  s.addText(NB("쓰는 때: 키 발급을 꺼리는 고객사 · API 장애 · 2026-01-01 이전 구간\n입력: Settings › Analytics 내보내기 CSV를 업로드\n처리: 스키마 버전 감지 → 파싱. 모르는 열은 raw_json에 보존\n한계: 수동 · 기간 제한 · 부서 매핑은 관리자가 따로 올림\n라벨: CSV 기반 숫자는 「업로드 기준일」을 함께 표시"), { x: X2 + 0.25, y: Y + 0.5, w: CW - 0.5, h: CH - 0.6, fontFace: F, fontSize: 10, color: TXT, valign: "top", lineSpacingMultiple: 1.3 });
  tbl(s, [
    ["대시보드 지표", "출처 필드", "라벨 규칙"],
    ["시트 사용률 · 미사용 시트", "activity summaries (seat_count · active users)", "실측"],
    ["부서별 토큰 · 비용", "cost & usage (per user) + 관리자 부서 매핑", "data_refreshed_at 이전 실측 / 이후 잠정"],
    ["Skill · 커넥터 · 프로젝트 채택률", "project / skill / connector usage", "실측"],
    ["월별 추이 · 한도 소진율", "cost & usage (org) + 테넌트 설정 한도", "월 마감+7일 전은 잠정"],
  ], { y: Y + CH + 0.25, fontSize: 10, rowH: 0.34, colW: [3.4, 5.3, 3.18] });
}
src(s, "출처: platform.claude.com/docs/en/manage-claude/analytics-api (2026-10-16 확인) · 대응: docs/API.md, docs/PRD.md F3 · §9-8 키 등록 동의는 보류 항목");

/* ═══════ 11 한 단계 위 ═══════ */
s = slide("10 — 확장 구상 (v2)", "고객사 Gold 위에 「전 고객사 문맥층」을 하나 더 둔다", "Cortex의 「Gold のもう一段上に、全案件の文脈を持つ層(Company Brain)」 구상에 대응합니다. 단, 테넌트 데이터는 섞지 않습니다.");
{
  const cx = 5.3, cy = 4.0, R = 1.05;
  const sats = [["고객사 A Gold", cx - 3.6, cy - 1.55], ["고객사 B Gold", cx + 1.8, cy - 1.55], ["고객사 C Gold", cx - 3.6, cy + 0.95], ["고객사 D Gold", cx + 1.8, cy + 0.95]];
  sats.forEach(t => {
    const sx = t[1] + 0.9, sy = t[2] + 0.3;
    s.addShape("line", { x: Math.min(sx, cx), y: Math.min(sy, cy), w: Math.abs(cx - sx), h: Math.abs(cy - sy), flipH: sx > cx, flipV: sy > cy, line: { color: "3A4E68", width: 0.75, dashType: "dash", endArrowType: "triangle" } });
  });
  s.addShape("ellipse", { x: cx - R, y: cy - R, w: 2 * R, h: 2 * R, fill: { color: "13223A" }, line: { color: PURPLE, width: 1.5 } });
  s.addText("클래스메소드\n도입지원 지식층", { x: cx - R, y: cy - 0.45, w: 2 * R, h: 0.6, fontFace: F, fontSize: 12, bold: true, color: WHITE, align: "center", valign: "middle" });
  s.addText("익명 집계만", { x: cx - R, y: cy + 0.2, w: 2 * R, h: 0.3, fontFace: F, fontSize: 9.5, color: PURPLE, align: "center" });
  sats.forEach(t => box(s, t[1], t[2], 1.8, 0.6, t[0], null, GOLD, { fs: 11, fill: CARD }));
  // 우측 설명
  const EX = 9.1, EW = W - MX - EX;
  s.addText("올라가는 것 (익명 집계)", { x: EX, y: 1.95, w: EW, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: PURPLE });
  s.addText(NB("· 자주 묻는 질문 빈도 · 미해결 질문 유형\n· Skill · 커넥터 채택률 벤치마크 (업종별)\n· 공용 FAQ의 시효 만료 알림\n· 당사 영업이 보는 「다음 고객이 물을 것」"), { x: EX, y: 2.28, w: EW, h: 1.5, fontFace: F, fontSize: 10, color: TXT, lineSpacingMultiple: 1.3 });
  s.addText("올라가지 않는 것", { x: EX, y: 3.85, w: EW, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: RED });
  s.addText(NB("· 고객사 FAQ 본문 · 프롬프트 · 사례 원문\n· 사용자 · 부서 단위 데이터\n· 대화 로그 (Compliance API, opt-in이어도 테넌트 밖으로 나가지 않음)\n· RLS: tenant_id가 다른 행은 DB 수준에서 보이지 않는다"), { x: EX, y: 4.18, w: EW, h: 1.6, fontFace: F, fontSize: 10, color: TXT, lineSpacingMultiple: 1.3 });
  s.addText("순회 에이전트: 일 1회 공식 문서 변경 → 영향받는 모든 테넌트 FAQ에 「재확인」 표시", { x: MX, y: 5.75, w: 7.5, h: 0.3, fontFace: F, fontSize: 9.5, color: DIM });
}
point(s, "갱신 영업의 근거(권장안 C ROI 뷰)는 이 층이 아니라 각 테넌트 안에서 만든다. 위층은 당사가 다음 고객을 더 잘 돕기 위한 집계뿐이다.");
src(s, "벤치마크: Cortex 「Company Brain · 巡回エージェント」 · 대응: docs/PRD.md F4 권장안 C, docs/ARCHITECTURE.md 멀티테넌트 원칙");

/* ═══════ 12 기술 구조 ═══════ */
s = slide("11 — 기술 구조", "AWS 안에서 1인이 운영할 수 있는 최소 구성", "배포 리전은 계약 시 지정하며 계정 발급 경로(AWS Japan)와는 별개입니다. 보안 질의서에는 앱 리전과 Claude 서비스 측 위치(저장: 미국)를 나누어 답합니다.");
{
  const Y = 1.95;
  const BH = 0.92;
  box(s, MX, Y, 2.4, BH, "브라우저", "고객사 임직원 · 관리자\nCM 운영자", LINE, { fill: CARD2, fs: 11.5, bfs: 9 });
  hline(s, MX + 2.4, MX + 3.0, Y + BH / 2, CYAN, false, true);
  box(s, MX + 3.0, Y, 3.4, BH, "Amplify Hosting · Next.js 16", "Server Actions · Route Handlers\nCognito 토큰 → app.tenant_id", CYAN, { fs: 11.5, bfs: 9 });
  const svc = [["Cognito", "로그인 · 역할 클레임\nv2 SAML/OIDC", BLUE], ["RDS Postgres\n+ pgvector", "테넌트 데이터 · 벡터\nRLS 정책", GOLD], ["S3", "업로드 원본\n분해 결과", DIM], ["Bedrock", "Claude 답변 · 분해 · 임베딩\n(추론 범위는 리전별 확인)", GREEN], ["SES", "알림 메일 4종", DIM], ["SQS + Lambda", "PDF 분해 · 임베딩\nCSV 파싱 · 수집 배치", ORANGE]];
  const n = svc.length, G = 0.2, CW = (W - 2 * MX - G * (n - 1)) / n, Y2 = Y + 1.55, HX = MX + 4.7;
  svc.forEach((v, i) => {
    const x = MX + i * (CW + G), tx = x + CW / 2;
    s.addShape("line", { x: Math.min(HX, tx), y: Y + BH, w: Math.abs(tx - HX), h: Y2 - Y - BH, flipH: tx < HX, line: { color: "3A4E68", width: 0.75 } });
    box(s, x, Y2, CW, 1.0, v[0], v[1], v[2], { fs: 11, bfs: 9 });
  });
  const Y3 = Y2 + 1.25;
  box(s, MX, Y3, (W - 2 * MX - 0.3) / 2, 0.7, "외부 연동: Anthropic 공식 문서 (일 1회 수집) · Enterprise Analytics API (고객사 키)", null, BLUE, { fs: 10, fill: CARD2 });
  box(s, MX + (W - 2 * MX - 0.3) / 2 + 0.3, Y3, (W - 2 * MX - 0.3) / 2, 0.7, "비밀: Secrets Manager · 보존: 테넌트별 retention_months(기본 13) · 감사: audit_events", null, RED, { fs: 10, fill: CARD2 });
  tbl(s, [
    ["격리 규칙", "구현"],
    [B("모든 테이블에 tenant_id"), "Postgres RLS: 세션 변수 app.tenant_id와 같은 행 + 공용(NULL) 행만. 공용 행 쓰기는 cm_operator만"],
    [B("published 전환은 사람만"), "DB 트리거 guard_publish(): app.role이 tenant_admin · cm_operator가 아니면 예외"],
  ], { y: Y3 + 0.9, fontSize: 10, rowH: 0.36, colW: [3.0, 8.88] });
}
src(s, "대응: docs/ARCHITECTURE.md 구성도, docs/DB.md RLS 규칙, prisma/sql/rls.sql");

/* ═══════ 13 로드맵 + 보류 ═══════ */
s = slide("12 — 로드맵과 보류 항목", "v0 내부 PoC → v1 파일럿 유료 → v2 확장", "GitHub Actions는 2026-11-01까지 한도로 멈춰 있어 그때까지 로컬 커밋 게이트가 유일한 자동 차단 장치입니다.");
steps(s, [
  ["v0 내부 PoC · 2026-11", "F6 분해 → F5 FAQ → F1 문의창구 최소형\n시드: 파일럿 고객사 7건 + 마스터 FAQ\n판단: 출처 누락 0건 · 오답 10% 미만"],
  ["v1 파일럿 유료 · 2027-01", "멀티테넌트 RLS · Cognito 초대 · 역할 3종\nF2 교육 · F3 Analytics API + CSV · F4 ①②\n승격 워크플로우 · AWS 배포 (리전은 계약 시 지정)"],
  ["v2 확장 · 2027 상반기", "SSO · Compliance API(③ 대화 로그 opt-in)\nROI 뷰 · 고객사 자체 문서 · 알림 4종\n전 고객사 문맥층 · CDK"],
], 1.95, 1.95, CYAN);
tbl(s, [
  ["#", "결정 전 보류 항목", "누가"],
  ["2", "과금 구간 · 금액 (권장안: 고객사 월 정액, 시트 ~50 / 51~200 / 201+)", "본사 협의"],
  ["3", "브랜드 컬러 · 폰트 (로고 2종만 확보)", "디자인"],
  ["4 · 5", "공식 문서 인용 범위 · 고객 데이터 처리 계약(DPA, 대화 로그 opt-in 포함)", "법무"],
  ["6 · 7", "사업 주체 · 수익 배분 · 파일럿 고객 1곳", "본사 · 영업"],
  ["8", "Primary owner의 Analytics API 키 등록 동의 (거부 시 CSV 폴백)", "영업 · 법무"],
], { y: 4.15, fontSize: 10, rowH: 0.34, colW: [0.7, 9.0, 2.18] });
src(s, "대응: docs/ROADMAP.md, docs/PRD.md §9 (§9-1 API 가용 범위는 2026-10-16 해소)");

/* ═══════ 14 벤치마크 출처 ═══════ */
s = slide("13 — 벤치마크와 차용 출처", "무엇을 어디서 가져왔는가", "도식 문법은 본사 세미나 자료에서, 운영 규칙은 사내 사례집에서, 명세 절차는 공개 스킬에서 가져왔습니다.");
tbl(s, [
  ["출처", "가져온 것", "이 설계안에서의 위치"],
  [B("Cortex — AI Ready なコンテキスト基盤 (高垣 龍平, 2026.09.16)"), "정보 소스 → Gold 층 → 사람 구조 · 정제도 3층 · 繋ぐ/同期/蒸留/追記 · 근거로 내려가기 · 드릴다운 UI · Company Brain", "02 · 03 · 04 · 05 · 06 · 10"],
  [B("Claude Code 실전 사례집 (사내, 2026.10.16)"), "P1 규칙에 날짜와 사고 · P2 승인은 사람만 · P3 자기검토 불신 · P4 장치로 차단 · P5 실측/추정 구분 · P6 상시 문맥 축소 · 사례 카드 해부", "01 · 03 · 07 · CLAUDE.md"],
  [B("mattpocock/skills — grilling"), "구현 전 질문 라운드(프런티어 · 권장 답 · 사실은 AI가, 결정은 사람이)", "grill-spec 스킬 · 기능 착수 절차"],
  [B("A2B2A 실험 (田中 孝明, 2026.09.16)"), "「읽기·계획은 자유, 쓰기만 사람 개입」 거버넌스", "03 정제 계층의 승인 규칙"],
  [B("Anthropic 공식 문서 (2026.10.16 확인)"), "Claude Enterprise Analytics API 범위 · 키 발급 주체 · 신선도 · 제약", "09 사용량 연동"],
], { y: 1.95, fontSize: 10.5, rowH: 0.62, colW: [3.9, 5.6, 2.38] });
point(s, "이 설계안은 초안 v0.1입니다. 보류 항목 7건이 정해지면 02·09·12장을 갱신하고 Ver.를 올립니다.", 5.95);
src(s, "원본 파일 위치: docs/CONTENT_INVENTORY.md D1~D6 · 설계 결정의 단일 출처: docs/PRD.md");

const OUT = path.join(__dirname, "claude-nav_전체흐름_설계안_2026.10.16.pptx");
pptx.writeFile({ fileName: OUT }).then(f => console.log("written:", f));
