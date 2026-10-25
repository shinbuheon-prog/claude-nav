// claude-nav — Claude 도입 네비게이터 전체 흐름 설계안 v0.4 (16:9 · 27장 · 내부 기획용)
// v0.1(2026.10.16, 14장) → v0.2(10.20, 21장) → v0.3(10.23): 기반 공사 B0~B7 반영, 고객 화면(S3), 답변 엔진 2트랙(ADR-013), 기능 명세 F1~F10, 데이터 모델·운영 흐름 추가 → v0.4(10.25): 타겟(AWS Marketplace 구독 고객)·역할·3단계 도입 시나리오·토큰 절약 원칙 장 추가
// 벤치마크: 高垣 龍平 「AI Ready なコンテキスト基盤…」(Cortex, 2026.09.16) 도식 4종 + Claude Code 실전 사례집 P1~P6 + 사이오닉 STORM 파트너 PoC(2026.10)
// 빌드: node docs/deck/make_design_deck_v04.js  (pptxgenjs는 10_Claude영업/02_템플릿·스킬에셋/문서생성기/덱빌더/node_modules 재사용)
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
const TOTAL = 27;
const VER = "2026.10.25";
const FOOT = "Claude 도입 네비게이터 (claude-nav) 전체 흐름 설계안 v0.4 · 내부 기획용 · Classmethod Korea";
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

/* ═══════ 01 표지 ═══════ */
let s = pptx.addSlide();
s.background = { color: BG };
s.addShape("rect", { x: 0, y: 0, w: W, h: 0.055, fill: { color: CYAN } });
logo(s);
s.addText("CLASSMETHOD KOREA  —  NEW BUSINESS DESIGN DRAFT", { x: MX, y: 1.9, w: 9, h: 0.3, fontFace: F, fontSize: 11, bold: true, color: CYAN });
s.addText("Claude 도입 네비게이터\n전체 흐름 설계안", { x: MX, y: 2.3, w: 11.8, h: 1.7, fontFace: F, fontSize: 40, bold: true, color: WHITE, valign: "top", lineSpacingMultiple: 1.12 });
s.addShape("rect", { x: MX, y: 4.2, w: 0.9, h: 0.06, fill: { color: CYAN } });
s.addText("Claude Enterprise 도입 고객사에 유료로 배포하는 도입지원 웹앱 — 자산화 · 문의창구 · 대시보드 · 고객 화면 · 답변 엔진 2트랙", { x: MX, y: 4.42, w: 11.8, h: 0.4, fontFace: F, fontSize: 14, color: TXT });
s.addText("전체 구조 · 지식 흐름 · 화면 · 기능 명세 · 데이터 모델 · 기술 구조 · 운영 · 로드맵을 한 권으로. 벤치마크: Cortex 도식(2026.09.16 본사 세미나) · 사례집 운영 패턴 · 사이오닉 STORM PoC", { x: MX, y: 4.9, w: 11.8, h: 0.6, fontFace: F, fontSize: 11.5, color: DIM, lineSpacingMultiple: 1.25 });
s.addText(`Ver. ${VER} (v0.4)  ·  내부 기획용 · 대외 배포 금지  ·  작성 신부헌  ·  v0.1 10.16 → v0.2 10.20 → v0.3 10.23 → v0.4 10.25`, { x: MX, y: H - 0.85, w: 11, h: 0.3, fontFace: F, fontSize: 10.5, color: "6C8199" });

/* ═══════ 02 요약 ═══════ */
s = slide("01 — 요약", "답변서 PDF와 미팅 설명을, 고객사가 스스로 쓰는 제품으로", "고객사 26곳에 쌓인 도입지원 자산을 한 번 정제해 두고, 계약 날인 이후 온보딩 때 접근 권한을 부여합니다.");
cards(s, [
  { accent: RED, tag: "지금의 문제", title: "자산이 파일 단위로 흩어지고\n단가가 PDF에 굳는다", body: "답변서·가이드가 고객별 PDF로만 남아 다음 고객에게 다시 만든다.\n도입 후 사내 질문은 담당자 한 사람에게 몰리고, 그 사람이 다시 당사에 묻는다.\n사용량은 콘솔 CSV를 손으로 계산한다." },
  { accent: CYAN, tag: "제품", title: "확정된 지식만 올려 두는\n도입지원 계층", body: "원본(공식 문서·답변서·사용량) 앞에 「확정 지식층」을 한 단 둔다.\n문의창구는 그 층에서만 답하고 출처를 반드시 남긴다.\n임직원·관리자 화면과 운영자 콘솔이 같은 층을 읽는다. 답변 엔진은 자체·STORM 중 테넌트별 선택." },
  { accent: GREEN, tag: "사업 가치", title: "라이선스와 별도 유료,\n갱신 근거까지 쌓인다", body: "고객사 월 정액(시트 구간별)으로 반복 매출.\n담당자 문의 50% 감소, 자체 해결률 70%를 목표 지표로.\n부서별 활용·절감 지표가 갱신 영업의 근거가 된다. 파트너(사이오닉)와 일본 시장 접점." },
], 1.95, 3.95);
point(s, "핵심 원칙 세 가지: 출처 없는 답변 금지 · 승인은 사람만 · 숫자는 실측/추정/미완을 구분해 표기 (실전 사례집 P2·P5 차용)");
src(s, "근거: docs/PRD.md §1~§3, §8 · docs/GOALS.md · docs/STORM_DIRECTION.md §0 · 사례집 「Claude Code로 만든 8개 프로젝트」 공통 패턴");

/* ═══════ 03 포지셔닝 ═══════ */
s = slide("02 — 포지셔닝", "운영 효율 + 가시성: 도입 후 운영을 가볍게, 사용을 보이게", "Claude Enterprise 도입 후의 운영 효율화와 가시화를 받치는 층입니다. 관리 콘솔을 대체하지 않습니다.");
cards(s, [
  { accent: CYAN, tag: "운영 효율화", title: "담당자의 손을\n제품으로", body: "● 현재 설계\n· 확정 FAQ가 먼저 답하고, 담당자에게는 미해결 질문만 도달\n· 관리자가 답하면 사내 FAQ가 되어 다음부터 재사용\n· 직반환·캐시로 AI 비용 절감 (→ 13장)\n○ 추가 案\n· 점검 주기(상시·주간·월간·분기) 리마인더", fs: 10.5 },
  { accent: GREEN, tag: "가시화", title: "사용 현황을\n숫자로 본다", body: "● 현재 설계\n· 사용량 대시보드: 시트 사용률·미사용 시트·부서별 비용\n· 일별 활성·비용 추이 (잠정치는 구분 표시)\n· 관리자 화면에 읽기 전용 요약\n○ 추가 案\n· 감사 로그 정기 보관 (180일 한계 대응)", fs: 10.5 },
  { accent: GOLD, tag: "설명 책임", title: "사내에 설명할 수 있는\n근거", body: "● 현재 설계\n· 모든 답변에 출처, 확정은 사람이 승인 (DB 트리거)\n· 공식 문서 변경을 매일 감지, 인용 FAQ를 재확인으로\n· 답변 등급 A/B/C·기준일·플랜 안내 표시\n○ 추가 案\n· 문서 간 표기가 다른 항목을 「확인 필요」로 관리", fs: 10.5 },
], 1.95, 3.3);
box(s, MX, 5.4, (W - 2 * MX - 0.3) / 2, 0.66, "위치", "관리 콘솔의 정보를 모아 한국어 해설을 붙여 남기는 층. 설정 변경은 콘솔에서.", LINE, { fill: CARD2, fs: 11, bfs: 9.5, align: "left" });
box(s, MX + (W - 2 * MX - 0.3) / 2 + 0.3, 5.4, (W - 2 * MX - 0.3) / 2, 0.66, "보는 범위", "사용량·비용·변경 이력까지. 대화 내용은 보지 않는다. OTel 등은 고객사 규정에 따라 선택.", LINE, { fill: CARD2, fs: 11, bfs: 9.5, align: "left" });
point(s, "사용 현황이 보이면 활용률을 높이는 제안이 가능하고 갱신·확대의 근거가 된다. 미사용 시트 절감보다 활용률 제고를 앞에 둔다(라이선스 매출과의 충돌 방지).");
src(s, "근거: 고객용 가이드 「감사 로그·보안 관리 운영 매뉴얼」(Ver. 2026.10.01) · 「협업 기능 베스트 프랙티스」(Ver. 2026.09.30) · 추가 案은 검토 단계");

/* ═══════ 03b 타겟·역할·도입 시나리오 (v0.4) ═══════ */
s = slide("03 — 타겟 · 역할 · 도입 시나리오", "제안 시나리오 3단계를 따라가며, 반복 AI 호출을 앱으로", "일반 잠재고객(민간)용 유료 옵션. 타겟은 AWS Marketplace 구독 Claude Enterprise 고객사. 효과는 보장이 아니라 활용 방법에 따른 기대 효과로 말합니다.");
{
  // 상단: 타겟 띠
  const Y = 1.88;
  s.addShape("rect", { x: MX, y: Y, w: W - 2 * MX, h: 0.62, fill: { color: "13223A" }, line: { color: GOLD, width: 1 }, rectRadius: 0.08 });
  s.addText("타겟", { x: MX + 0.2, y: Y + 0.14, w: 0.8, h: 0.34, fontFace: F, fontSize: 11, bold: true, color: GOLD });
  s.addText(NB("① AWS Marketplace 구독 Claude Enterprise 고객(주 타겟 · 사용량은 Analytics API)   ② Bedrock 패키지 고객(2순위 · AWS 비용/로그, v2)   — 같은 앱 · 같은 역할 3종"), { x: MX + 1.0, y: Y + 0.08, w: W - 2 * MX - 1.2, h: 0.46, fontFace: F, fontSize: 10.5, color: TXT, valign: "middle" });
  // 3단계 카드
  const Y2 = Y + 0.78, CH = 3.32, G = 0.25, CW = (W - 2 * MX - G * 2) / 3;
  const steps3 = [
    ["STEP 1  업무 발굴 · 체험", "고객사: 부서별 반복업무 선정 · 워크숍 · Skills/Projects 시연 · PoC", "네비게이터: 문의창구(F1)·확정 FAQ(F5)가 \"이거 되나요?\"를 담당자 대신 답함 · 교육 카드(F2) · 승인 패키지(F9)", "담당자 사내 FAQ 게시 · 임직원 질문 · 운영자 공용 FAQ 검수", "직반환 · 24시간 캐시 — 같은 질문에 AI를 다시 부르지 않음", CYAN],
    ["STEP 2  실무 자동화", "고객사: 보고서·집계·문서 검토 자동화 · 반복 정형업무 미니 앱화 · 품질·비용 측정", "네비게이터: 자동화 카탈로그(F7) 템플릿·설치 안내·구축 의뢰 · 비용 처방(F8) \"매번 AI에 묻던 일 → 프로그램\" 후보 제안", "담당자 템플릿 선택·의뢰 · 임직원 Skill 라이브러리(F4) · 운영자 처방·구축", "AI API를 호출하지 않는 앱으로 전환 — 실행 시 토큰 0. 전후 비교는 F3", GREEN],
    ["STEP 3  전사 AI 확산", "고객사: AWS 기반 조직용 AI 환경 · 보안·사용자·모델 관리 · 업무시스템 연계 · 운영·교육", "네비게이터: 사용량·시트 대시보드(F3) · 공식 문서 감시·재확인 · 팀 지식 자산화·승격(F4) · 테넌트 상한·알림", "담당자 키 등록·대시보드·승격 승인 · 운영자 갱신 미팅(ROI) · 임직원 사례 작성", "월·일 상한 · 호출 계량 · 반복 질문의 Gold 전환으로 호출 비율 하락", ORANGE],
  ];
  steps3.forEach((it, i) => {
    const x = MX + i * (CW + G);
    s.addShape("rect", { x, y: Y2, w: CW, h: CH, fill: { color: CARD }, line: { color: it[5], width: 1 }, rectRadius: 0.08 });
    s.addShape("rect", { x, y: Y2, w: CW, h: 0.055, fill: { color: it[5] } });
    s.addText(it[0], { x: x + 0.2, y: Y2 + 0.12, w: CW - 0.4, h: 0.34, fontFace: F, fontSize: 12.5, bold: true, color: it[5] });
    const rows = [["고객사가 하는 일", it[1]], ["네비게이터가 맡는 것", it[2]], ["역할", it[3]], ["토큰 절약 장치", it[4]]];
    let y = Y2 + 0.5;
    rows.forEach((r, k) => {
      const h = [0.62, 0.78, 0.6, 0.6][k];
      s.addText(r[0], { x: x + 0.2, y, w: CW - 0.4, h: 0.2, fontFace: F, fontSize: 8.5, bold: true, color: k === 3 ? GOLD : DIM });
      s.addText(NB(r[1]), { x: x + 0.2, y: y + 0.19, w: CW - 0.4, h: h - 0.2, fontFace: F, fontSize: 9, color: k === 3 ? WHITE : TXT, valign: "top", lineSpacingMultiple: 1.15 });
      y += h;
    });
    if (i < 2) hline(s, x + CW, x + CW + G, Y2 + CH / 2, DIM, false, true);
  });
  // 하단: 원칙 pill
  const Y3 = Y2 + CH + 0.18, pills = [["① 캐시 · 직반환 → 질문당 비용 ↓", GREEN], ["② 앱 · Skill 전환 → 실행 토큰 0 (F7)", GREEN], ["③ 상한 · 계량 → 예측 가능", ORANGE], ["기대 효과는 활용 방법에 따라 다름 · 파일럿 실측", GOLD]];
  const pw = (W - 2 * MX - 0.2 * 3) / 4;
  pills.forEach((p, i) => pill(s, MX + i * (pw + 0.2), Y3, pw, p[0], p[1]));
}
src(s, "출처: 영업 제안 자료(2026.10.15 세미나 기반) 「반복적인 AI 호출 대신 앱으로 전환」·3단계 시나리오 · 대응: docs/PRD.md §2-1 타겟·§2-2 활용 방법별 기대 효과(보장 아님)·§5 비용 원칙");

/* ═══════ 04 전체 구조도 ═══════ */
s = slide("04 — 전체 구조", "정보 소스 → 확정 지식층 → 사람: 세 층으로 본 전체 그림", "Cortex의 「情報ソース → Context Layer(Gold) → 人間」 구조를 도입지원 도메인으로 옮긴 것입니다.");
{
  const srcs = [
    ["Anthropic 공식 문서", "support · docs · trust\n일 1회 수집·diff", BLUE],
    ["당사 답변서·덱", "01_고객사 · 00_마스터\n24건 시드 (읽기 전용)", BLUE],
    ["관리콘솔 데이터", "Analytics API (v1)\nCSV 업로드 (폴백)", GREEN],
    ["임직원 등록", "프롬프트 · 프로젝트 · Skill\n유즈케이스 사례 (v1)", ORANGE],
    ["고객사 관리자", "사내 FAQ 게시 (구현)\n승격 승인 (v1)", ORANGE],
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
  const Y1 = Y0 + H0 + 0.5, H1 = 2.25;
  s.addShape("rect", { x: MX, y: Y1, w: W - 2 * MX, h: H1, fill: { color: "0C1A2E" }, line: { color: CYAN, width: 1.25 }, rectRadius: 0.1 });
  s.addText("Claude 도입 네비게이터", { x: MX + 0.3, y: Y1 + 0.08, w: 6, h: 0.34, fontFace: F, fontSize: 14, bold: true, color: WHITE });
  s.addText("고객사별 테넌트(RLS). 원본을 읽어 정제하고, 확정된 것만 아래 층에 올린다", { x: MX + 4.2, y: Y1 + 0.1, w: 7.5, h: 0.3, fontFace: F, fontSize: 10, color: DIM });
  const GY = Y1 + 0.5, GH = H1 - 0.62, GX = MX + 0.3, GW = W - 2 * MX - 0.6;
  s.addShape("rect", { x: GX, y: GY, w: GW, h: GH, fill: { color: "13223A" }, line: { color: GOLD, width: 1 }, rectRadius: 0.08 });
  s.addText("확정 지식층 (Gold)  —  사람이 승인한 것만 놓인다", { x: GX + 0.2, y: GY + 0.06, w: 8, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: GOLD });
  const gold = [["FAQ", "공용 + 사내(테넌트)\n시효 태그 · 등급"], ["가이드 · 교육", "관리자 · 임직원\n카드형 콘텐츠 (v1)"], ["라이브러리", "프롬프트 · 프로젝트\nSkill (v1)"], ["사례집", "만든 것·활용·규모\n상태·사고와 대응 (v1)"], ["사용량 지표", "실측 / 잠정\n라벨 필수"], ["운영 규칙", "시효 · 마스킹 사전\n보존 기간"]];
  const gn = gold.length, gg = 0.16, gw = (GW - 0.4 - gg * (gn - 1)) / gn, gy = GY + 0.42, gh = GH - 0.54;
  gold.forEach((g, i) => box(s, GX + 0.2 + i * (gw + gg), gy, gw, gh, g[0], g[1], GOLD, { fill: CARD2, fs: 11, bfs: 9, tc: WHITE }));
  const Y2 = Y1 + H1 + 0.42, roles = [["CM 운영자 — 운영자 콘솔", "테넌트 개설 · 자산화 검수 · 공식 문서 감시 · 에스컬레이션 응답", CYAN], ["고객사 관리자 — /app/admin", "확인 대기 질문 → 사내 FAQ 게시 · 사용량 요약 · (v1) 키 등록·승격", GREEN], ["고객사 임직원 — /app", "질문(문의창구) · FAQ 검색 · (v1) 교육 · 라이브러리 · 사례", ORANGE]];
  const rw = 3.75, rg = 0.3, rx0 = (W - (rw * 3 + rg * 2)) / 2;
  roles.forEach((r, i) => {
    const x = rx0 + i * (rw + rg);
    vline(s, x + rw / 2, Y1 + H1, Y2, r[2], true, true);
    box(s, x, Y2, rw, 0.62, r[0], r[1], r[2], { fs: 11, bfs: 8.5 });
  });
  s.addText("점선: 출처를 거쳐 접근", { x: W / 2 + 0.15, y: Y1 + H1 + 0.08, w: 2.4, h: 0.26, fontFace: F, fontSize: 8.5, color: DIM, align: "left" });
}
src(s, "벤치마크: Cortex 전체 구조도(情報ソース→Context Layer(Gold)→人間) · 대응: docs/PRD.md §3, docs/ARCHITECTURE.md §1·§5-3");

/* ═══════ 05 정제 3층 ═══════ */
s = slide("05 — 지식 정제 계층", "원본 → 정제 → 확정: 정제도에 따라 세 층으로 나눈다", "Cortex의 「精製度で 3 層」을 그대로 따릅니다. 전사에 보이는 것은 확정(Gold)뿐입니다.");
{
  const layers = [
    ["Bronze · 원본", "들어온 그대로 보관", "답변서 PDF · 덱 PPTX · DOCX · 관리콘솔 CSV · Analytics API 응답 · (v2) 대화 로그\n임직원이 올린 프롬프트·Skill 원문 (v1)\nObjectStore(S3) + asset_pages. 수정하지 않는다", DIM],
    ["Silver · 정제", "AI가 분해·요약·분류", "페이지 → Q&A 후보 1~3개 (출처 페이지 번호 보존) — 작업 큐 ai.decompose\n마스킹 사전(고객사명)·이메일·전화·「○○님」 후보 표시, 단가·한도·모델명 감지 → 시효 태그 요청\nqa_candidates 큐 (status: pending) → 검수 화면", BLUE],
    ["Gold · 확정", "사람이 승인한 것만", "검수자가 수정·폐기·승격. 승인자·일시 기록(audit_events)\n공용(tenant_id NULL, 운영자) + 사내 FAQ(테넌트, 관리자) — 둘 다 contents(status: published)\nDB 트리거 guard_publish()가 임직원·시스템 역할의 published 전환을 막는다", GOLD],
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
point(s, "승인 상태 전환은 사람만 한다(P2). 앱 규칙이 아니라 DB 함수·역할 정책으로 막고, 누가 승인했는지 남긴다. 사내 FAQ도 같은 트리거를 지난다(DB 통합 테스트로 고정).", H - 1.32);
src(s, "벤치마크: Cortex 「データを精製度で 3 層に分けて捉えている」 · 대응: docs/DB.md, prisma/sql/rls.sql guard_publish(), src/lib/tenant/faq.ts");

/* ═══════ 06 파이프라인 4단계 ═══════ */
s = slide("06 — 자산화 파이프라인", "연결 → 동기화 → 증류 → 적재: 매일 도는 네 단계", "Cortex의 「繋ぐ · 同期 · 蒸留 · 追記」 파이프라인을 도입지원 소스에 맞춘 것입니다. 무거운 단계는 모두 작업 큐(jobs)가 돌립니다.");
{
  const st = [
    ["연결", "소스를 등록한다", "공식 문서 허용 도메인 목록 (25건 기준선)\n고객사 Analytics API 키 (SecretStore)\n당사 영업 폴더 시드 24건\n임직원 등록 폼 (v1)", CYAN],
    ["동기화", "매일 차분을 들여온다", "공식 문서: content_hash로 변경분만 — docs.check\nAnalytics: 전일 활동·비용 — analytics.collect\n업로드: 즉시 저장 → 파싱 큐 — ingest.parse", BLUE],
    ["증류", "확정 후보만 뽑는다", "페이지 → Q&A 분해 (Haiku급) — ai.decompose\n마스킹 후보 · 시효 감지 (게이트)\n공식 문서 요약 + 링크 (원문 복제 금지)\n바뀐 문서 인용 FAQ에 재확인 표시", ORANGE],
    ["적재", "Gold 6칸에 쌓는다", "검수 통과 → FAQ · 가이드 · 라이브러리 · 사례집 · 사용량 지표 · 운영 규칙\n승격 기록 (promotions) · 감사 (audit_events)\n(STORM 테넌트) storm.sync로 사본 동기화", GOLD],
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
  const Y2 = Y + CH + 0.35, srcs = ["공식 문서", "답변서·덱", "Analytics API", "CSV 업로드", "임직원 등록 (v1)", "관리자 사내 FAQ"];
  const sn = srcs.length, sg = 0.22, sw = (W - 2 * MX - sg * (sn - 1)) / sn;
  srcs.forEach((t, i) => {
    const x = MX + i * (sw + sg);
    box(s, x, Y2, sw, 0.42, t, null, LINE, { fs: 10, fill: CARD2 });
    vline(s, x + sw / 2, Y2 + 0.42, Y2 + 0.62, DIM, true);
    hline(s, x + sw / 2, W / 2, Y2 + 0.62, DIM, true);
  });
  vline(s, W / 2, Y2 + 0.62, Y2 + 0.82, GOLD, false, true);
  box(s, W / 2 - 2.4, Y2 + 0.82, 4.8, 0.44, "테넌트별 Gold 저장소 (RDS Postgres + pg_trgm·pgvector · S3)", null, GOLD, { fs: 10.5, fill: "13223A" });
}
src(s, "벤치마크: Cortex 「繋ぐ·同期·蒸留·追記 / 毎晩 22 時に確定だけを抽出」 · 대응: docs/AI_SYSTEMS.md F6, docs/ARCHITECTURE.md §5 비동기 작업");

/* ═══════ 07 출처 규칙 ═══════ */
s = slide("07 — 출처 규칙", "확정 지식에서 언제든 근거로 내려갈 수 있어야 한다", "Cortex의 「決定·用語·ルール·メンバー → 議事録·課題·資料へ」와 같은 구조. 문의창구의 모든 문장이 아래 셋 중 하나에 닿습니다.");
{
  const Y = 1.95, GH = 1.55;
  s.addShape("rect", { x: MX, y: Y, w: W - 2 * MX, h: GH, fill: { color: "13223A" }, line: { color: GOLD, width: 1.25 }, rectRadius: 0.1 });
  s.addText("확정 지식층 (Gold)", { x: MX + 0.25, y: Y + 0.08, w: 5, h: 0.32, fontFace: F, fontSize: 12.5, bold: true, color: GOLD });
  s.addText("등급  A 공식 근거 · B 당사 검수 · C 사내 FAQ/운영자 답변 · 재확인 대기면 한 단계 낮춤", { x: MX + 4.0, y: Y + 0.1, w: W - 2 * MX - 4.25, h: 0.3, fontFace: F, fontSize: 9.5, color: DIM, align: "right" });
  const g = [["FAQ", "Q · A · 시효 · 출처 n개 · 등급"], ["가이드 · 교육", "카드 · 원본 페이지"], ["라이브러리", "프롬프트 · 작성자 · 승격 이력"], ["사례집", "숫자마다 실측/추정 라벨"]];
  const gn = 4, gg = 0.3, gw = (W - 2 * MX - 0.5 - gg * 3) / gn, gy = Y + 0.48;
  const gx = i => MX + 0.25 + i * (gw + gg);
  g.forEach((it, i) => box(s, gx(i), gy, gw, 0.9, it[0], it[1], GOLD, { fill: CARD2, fs: 12, bfs: 9.5 }));
  const Y2 = Y + GH + 1.1, ev = [["공식 문서", "support.claude.com · docs · trust\nURL + 수집일 + content_hash\n요약·diff만 보여주고 원문은 링크", BLUE], ["답변서 · 덱 페이지 · 사내 답변", "asset_pages (파일 · 페이지 번호)\n고객사명 마스킹 사본 · 검수자 · 검수일\n사내 FAQ: 작성 관리자 · 게시일", CYAN], ["사용량 데이터", "Analytics API 응답 · CSV 행\ndata_refreshed_at 이전 = 실측\n이후 구간 = 잠정", GREEN]];
  const ew = 3.5, eg = 0.6, ex0 = (W - (ew * 3 + eg * 2)) / 2;
  ev.forEach((e, i) => {
    const x = ex0 + i * (ew + eg);
    box(s, x, Y2, ew, 1.25, e[0], e[1], e[2], { fs: 12, bfs: 9.5 });
    [0, 1, 2, 3].forEach(k => { const sx = gx(k) + gw / 2; s.addShape("line", { x: Math.min(sx, x + ew / 2), y: gy + 0.9, w: Math.abs(x + ew / 2 - sx), h: Y2 - (gy + 0.9), flipH: sx > x + ew / 2, line: { color: "3A4E68", width: 0.75, dashType: "dash" } }); });
  });
  s.addText("근거에 닿는다 (reaches the evidence)", { x: W / 2 - 2, y: Y + GH + 0.42, w: 4, h: 0.26, fontFace: F, fontSize: 9, color: DIM, align: "center" });
}
point(s, "출처를 댈 수 없으면 「확인 필요」로 남기고 관리자 → CM 운영자 순으로 에스컬레이션한다. 인용과 출처가 맞지 않는 문장은 자동 폐기 — 어느 답변 엔진이든 같은 검증기를 지난다.");
src(s, "벤치마크: Cortex Context Layer → Minutes·Issues·Documents · 대응: docs/AI_SYSTEMS.md F1 4단계 후처리, src/lib/trust.ts, CLAUDE.md Domain Rules");

/* ═══════ 08 문의창구 전체 흐름 (NEW) ═══════ */
s = slide("08 — 문의창구 전체 흐름", "질문 하나가 답이 되고, 답이 못 되면 사내 FAQ가 되어 돌아온다", "임직원 질문 → 캐시·확정 FAQ·AI 생성·인용 검증 → 등급 붙은 답변. 근거가 없으면 관리자 인박스로 가고, 관리자의 답이 다음 질문의 Gold가 됩니다.");
{
  const Y = 1.95, BH = 1.22;
  const chain = [
    ["질문", "임직원이 /app에\n입력 (원문은 로그 미기록)", ORANGE],
    ["① 캐시", "정규화 키로 24시간\n재사용. 출처 상태가\n바뀌면 무효", DIM],
    ["② 후보 검색", "Gold만. 전문검색 +\ntrigram 후보 20 →\n점수화 8", BLUE],
    ["③ 직반환", "최상위 유사도 ≥ 0.6\n→ AI 없이 FAQ 그대로", GREEN],
    ["④ AI 생성", "직반환 불가 때만.\n후보 8건 재료로\nSonnet 1회 호출", CYAN],
    ["⑤ 인용 검증", "문장마다 [n] → Gold id.\n미매핑 문장 폐기.\n전부 폐기면 ⑦", GOLD],
    ["⑥ 답변", "등급 A/B/C · 기준일 ·\n플랜 안내 · 출처 목록", WHITE],
  ];
  const n = chain.length, G = 0.22, CW = (W - 2 * MX - G * (n - 1)) / n;
  chain.forEach((c, i) => {
    const x = MX + i * (CW + G);
    box(s, x, Y, CW, BH, c[0], c[1], c[2], { fs: 11, bfs: 8.5, tc: c[2] === WHITE ? WHITE : c[2], fill: i === 6 ? "13223A" : CARD });
    if (i < n - 1) hline(s, x + CW, x + CW + G, Y + BH / 2, DIM, false, true);
  });
  // 비용 pill
  const px = i => MX + i * (CW + G) + 0.12;
  pill(s, px(1), Y + BH + 0.1, CW - 0.24, "AI 비용 없음", GREEN);
  pill(s, px(3), Y + BH + 0.1, CW - 0.24, "AI 비용 없음", GREEN);
  pill(s, px(4), Y + BH + 0.1, CW - 0.24, "AI 비용 · 계량·상한", ORANGE);
  pill(s, px(5), Y + BH + 0.1, CW - 0.24, "오답 방지", GOLD);
  // 하단: 확인 필요 루프
  const Y2 = Y + BH + 0.7, LH = 1.1;
  s.addShape("rect", { x: MX, y: Y2, w: W - 2 * MX, h: LH + 0.95, fill: { color: "0C1A2E" }, line: { color: RED, width: 1 }, rectRadius: 0.1 });
  s.addText("⑦ 근거 없음 → 「확인이 필요합니다. 담당자에게 전달했습니다」 — 닫힌 고리", { x: MX + 0.25, y: Y2 + 0.08, w: 9, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: RED });
  const loop = [
    ["inquiries", "needs_review로 저장\n(질문·단계·후보 id)", RED],
    ["관리자 인박스 /app/admin", "확인 대기 질문 목록.\n답 작성 또는 폐기(사유)", GREEN],
    ["사내 FAQ 게시", "게이트(길이·문구·이메일/전화)\n→ 테넌트 Gold (등급 C)\n+ 질문은 '답변됨'", GOLD],
    ["다음 질문", "같은 질문은 ②③에서\n직반환 — AI 비용 없음", BLUE],
    ["CM 에스컬레이션", "관리자도 못 답하면 운영자\n미해결 탭 → 공용 FAQ(등급 B)", CYAN],
  ];
  const ln = loop.length, lg = 0.3, lw = (W - 2 * MX - 0.5 - lg * (ln - 1)) / ln, ly = Y2 + 0.48;
  loop.forEach((c, i) => {
    const x = MX + 0.25 + i * (lw + lg);
    box(s, x, ly, lw, LH, c[0], c[1], c[2], { fs: 10.5, bfs: 8.5, fill: CARD });
    if (i < ln - 2) hline(s, x + lw, x + lw + lg, ly + LH / 2, DIM, false, true);
    if (i === ln - 2) hline(s, x + lw, x + lw + lg, ly + LH / 2, DIM, true, true);
  });
  // 되돌아가는 화살표: 다음 질문 → ② 후보 검색
  const bx = MX + 0.25 + 3 * (lw + lg) + lw / 2;
  vline(s, bx, ly, Y + BH + 0.5, BLUE, true, false);
  hline(s, bx, MX + 2 * (CW + G) + CW / 2, Y + BH + 0.5, BLUE, true, false);
  vline(s, MX + 2 * (CW + G) + CW / 2, Y + BH + 0.5, Y + BH, BLUE, true, true);
  s.addText("사람이 한 번 답하면 제품이 다음부터 답한다", { x: MX + 0.25, y: ly + LH + 0.08, w: 8, h: 0.26, fontFace: F, fontSize: 9, color: DIM });
}
point(s, "질문 원문은 로그에 남기지 않고 DB(inquiries)에만 보존 기간 안에서 남는다. 임직원·시스템은 게시할 수 없고(트리거), 다른 테넌트의 질문은 RLS로 보이지 않는다 — DB 통합 테스트 5건으로 고정.", H - 1.32);
src(s, "대응: docs/PRD.md F1-20~37 · F5, src/lib/ask/*, src/lib/tenant/faq.ts, tests/tenant-faq.db.test.ts, docs/STORM_DIRECTION.md Q100(PoC에서 가져온 패턴)");

/* ═══════ 09 답변 엔진 2트랙 (NEW) ═══════ */
s = slide("09 — 답변 엔진 2트랙 (ADR-013)", "검색·생성만 인터페이스 뒤로: 자체 엔진과 STORM을 테넌트별로","사이오닉 STORM 파트너 PoC(2026.10)를 보고 채택한 구조(Q99 C안). 당사 고유 가치(승인·감시·대시보드·과금)는 그대로, 범용 RAG 부분만 교체 가능하게 합니다.");
{
  const X = MX, Y = 1.95, DW = 7.9;
  box(s, X, Y, DW, 0.62, "Gold — contents(status: published) · 주인은 claude-nav DB", null, GOLD, { fs: 11.5, fill: "13223A" });
  vline(s, X + DW / 2, Y + 0.62, Y + 0.9, CYAN, false, true);
  const IY = Y + 0.9, IH = 2.25;
  s.addShape("rect", { x: X, y: IY, w: DW, h: IH, fill: { color: "0C1A2E" }, line: { color: CYAN, width: 1.25 }, rectRadius: 0.1 });
  s.addText("AnswerEngine 인터페이스 — 메서드 3개만", { x: X + 0.2, y: IY + 0.08, w: 5, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: CYAN });
  s.addText("sync(Gold 변경분) · ask(question, tenant) · purge(tenant)", { x: X + 0.2, y: IY + 0.38, w: DW - 0.4, h: 0.28, fontFace: F, fontSize: 10, color: TXT });
  const aw = (DW - 0.6) / 2;
  box(s, X + 0.2, IY + 0.78, aw, IH - 0.95, "own — 자체 엔진 (현재 구현, 기본)", "pg_trgm 후보 → 직반환 ≥0.6 → Bedrock/Anthropic 생성\n임베딩은 골든 세트 측정 뒤 결정 · 폴백·외부 의존 없음", GREEN, { fs: 11, bfs: 9.5, align: "left" });
  box(s, X + 0.4 + aw, IY + 0.78, aw, IH - 0.95, "storm — STORM 어댑터 (S2, 미팅 뒤)", "storm.sync: 게시·폐기·개정 → 지식 사본 (멱등)\n에이전트 질의 → 출처 → content id 되매핑\n테넌트 1 = 에이전트 1 · 키는 secrets storm/<tenant>", PURPLE, { fs: 11, bfs: 9.5, align: "left" });
  vline(s, X + DW / 2, IY + IH, IY + IH + 0.28, CYAN, false, true);
  box(s, X, IY + IH + 0.28, DW, 0.72, "공통 후처리 (엔진과 무관)", "캐시 · 인용 검증기 · 시효/플랜 문구 · 신뢰 등급 · 계량(ai_usage_daily, source=own|storm) · 한도 · 「확인 필요」 루프", CYAN, { fs: 11, bfs: 9.5, fill: CARD2 });
  // 우측: 불변 조건 + 선택 규칙
  const RX = X + DW + 0.35, RW = W - MX - RX;
  s.addText("지켜야 할 불변 조건", { x: RX, y: Y, w: RW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: GOLD });
  para(s, RX, Y + 0.32, RW, 2.0, "1. Gold의 주인은 claude-nav DB. STORM 지식은 사본이며 피드백 학습이 Gold 본문을 바꾸지 않는다.\n2. 인용 검증은 당사가 한다. 되매핑 안 되는 문장은 버리고, 전부 버려지면 「확인 필요」.\n3. 폴백 없음. STORM 장애·한도면 그 테넌트는 캐시·직반환만 동작.\n4. 질문 원문을 당사 로그에 남기지 않는다. STORM 측 로그 보관은 계약·처리방침에.\n5. 데이터 위치: 하위처리자 고지·DPA 반영 뒤에만 테넌트별로 켠다.", { fs: 9, ls: 1.25 });
  s.addText("테넌트별 선택과 켜는 기준", { x: RX, y: Y + 2.35, w: RW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: CYAN });
  para(s, RX, Y + 2.67, RW, 1.45, "· tenant_entitlements · answer.engine = own | storm (기본 own)\n· 고객 경로 답변 모델은 Claude(Bedrock) 필수, 불가하면 own (Q102)\n· 켜는 기준(Q105): 골든 세트 출처 누락 0건 · 오답 ≤ own · 지연·비용 기록\n· 범위(Q101): 1단계 검색·생성만. 파싱은 품질 비교 뒤\n· 사업 모델(Q103): 가격 확인 뒤. 기본 가설은 OEM", { fs: 9, ls: 1.25 });
}
point(s, "차별점은 RAG 기술이 아니라 도메인이다 — 26개 고객사 자산, 사람 승인 게이트, 공식 문서 재확인, Analytics 대시보드, 시효·플랜 규칙은 STORM에 없다. 순서: S3 고객 화면(완료) → S1 추상화 → 미팅(10/26·27) → S2.", H - 1.32);
src(s, "대응: docs/STORM_DIRECTION.md §2~§4·§6(Q99~Q107), docs/adr/013(채택 2026-10-23), docs/SECURITY_REGION.md 5층 표에 「답변 엔진」 층 추가 예정");

/* ═══════ 10 고객 화면 S3 (NEW) ═══════ */
s = slide("10 — 고객 화면 (S3, 구현)", "임직원은 묻고 찾는다, 관리자는 답을 확정한다", "한 앱을 역할로 나눈 화면. 2026-10-23 구현. 모든 문자열은 i18n 사전(ko, ja 자리)에서 읽습니다. 시연용 가상 데이터이며 실고객 데이터가 아닙니다.");
{
  const Y = 1.9, LW = 6.3, LH = LW * 1548 / 2336;
  s.addImage({ path: path.join(IMG, "app_ask.png"), x: MX, y: Y, w: LW, h: LH, rounding: false });
  s.addShape("rect", { x: MX, y: Y, w: LW, h: LH, fill: { type: "none" }, line: { color: LINE, width: 0.75 } });
  s.addText("/app — 문의창구 (임직원 홈)", { x: MX, y: Y + LH + 0.06, w: LW, h: 0.26, fontFace: F, fontSize: 9.5, color: DIM });
  const RX = MX + LW + 0.3, RW = W - MX - RX, RH = RW * 916 / 2336;
  s.addImage({ path: path.join(IMG, "app_faq.png"), x: RX, y: Y, w: RW, h: RH });
  s.addShape("rect", { x: RX, y: Y, w: RW, h: RH, fill: { type: "none" }, line: { color: LINE, width: 0.75 } });
  s.addText("/app/faq — 확정 FAQ 검색 (공용 + 사내)", { x: RX, y: Y + RH + 0.06, w: RW, h: 0.26, fontFace: F, fontSize: 9.5, color: DIM });
  const TY = Y + RH + 0.4;
  s.addText("PoC에서 가져온 패턴 (Q100) · 당사 코드로 다시 구현", { x: RX, y: TY, w: RW, h: 0.28, fontFace: F, fontSize: 11, bold: true, color: CYAN });
  para(s, RX, TY + 0.3, RW, 1.0, "① 답변이 만들어지는 기준 3단계(확정 FAQ → 검색 → 담당자 전달)를 옆에 상시 표시\n② 확정 FAQ 제목을 「바로 시작」 칩으로\n③ 상단 지표 3개: 확정 FAQ 건수 · 확인 대기 · AI 작업/월 상한\n가져오지 않은 것: 사이드바 전체 구성 · 브랜드 색(당사 것 미정)", { fs: 9, ls: 1.25 });
  const BY = TY + 1.38;
  s.addText("역할별 진입 (로그인 뒤 역할로 분기)", { x: RX, y: BY, w: RW, h: 0.28, fontFace: F, fontSize: 11, bold: true, color: GREEN });
  para(s, RX, BY + 0.3, RW, 0.8, "임직원: /app · /app/faq\n관리자: + /app/admin (인박스 · 사내 FAQ · 사용량 요약)\n운영자: 운영자 콘솔 (/) · 403 화면에는 /app 링크", { fs: 9, ls: 1.25 });
}
src(s, "대응: src/app/app/* (layout·page·faq·admin·ui), src/lib/i18n, docs/ARCHITECTURE.md §5-3, docs/DESIGN.md, 캡처 npm run demo:capture (docs/demo/img/app_ask·app_faq)");

/* ═══════ 11 화면 지도·권한 (NEW) ═══════ */
s = slide("11 — 화면 지도와 권한", "운영자 콘솔 10 + 고객 화면 3 + 공개 엔드포인트, 모두 게이트 뒤","페이지는 definePage, Server Action은 defineAction으로만 선언합니다(테스트가 역할 표를 고정). 세션 없으면 로그인, 역할이 모자라면 403.");
{
  const CW = (W - 2 * MX - 0.3) / 2;
  s.addText("운영자 콘솔 (cm_operator)", { x: MX, y: 1.9, w: CW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: CYAN });
  tbl(s, [
    ["경로", "화면", "하는 일", "상태"],
    ["/", "자산·검수", "자료 등록 → 페이지 → Q&A 후보 → 승인·폐기, 마스킹 게이트", stCell("demo")],
    ["/review", "검수함", "후보 수정·시효 태그·승격", stCell("demo")],
    ["/contents", "확정 FAQ", "공용 Gold 목록·개정·폐기", stCell("demo")],
    ["/ask", "문의 테스트", "답+출처+디버그(후보·유사도·단계·토큰·비용)", stCell("demo")],
    ["/unresolved", "미해결 질문", "에스컬레이션 응답 → 공용 FAQ·연결·폐기", stCell("demo")],
    ["/insights", "지식 자산 현황", "커버리지·등급·미해결 (FAQ가 쌓일수록 채워짐)", stCell("demo")],
    ["/usage", "사용량 대시보드", "시트·부서·모델·추이 (가상 데이터, 실키 전)", stCell("demo")],
    ["/assets", "자료·작업", "업로드 원본·최근 작업(jobs) 상태", stCell("demo")],
    ["/masking", "마스킹 사전", "고객사명 등 마스킹 대상 관리", stCell("demo")],
    ["/offboarding", "오프보딩", "내보내기 → 승인 → 삭제 (증빙)", stCell("demo")],
  ], { x: MX, y: 2.22, w: CW, fontSize: 9, rowH: 0.3, colW: [1.15, 1.3, 2.9, 0.94] });
  const X2 = MX + CW + 0.3;
  s.addText("고객 화면 (tenant_admin · member)", { x: X2, y: 1.9, w: CW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: GREEN });
  tbl(s, [
    ["경로", "화면", "역할", "상태"],
    ["/app", "문의창구 · 지표 · 바로 시작", "임직원 · 관리자", stCell("demo")],
    ["/app/faq", "확정 FAQ 검색(공용+사내)", "임직원 · 관리자", stCell("demo")],
    ["/app/admin", "인박스 → 사내 FAQ · 사용량 요약", "관리자", stCell("demo")],
    ["/login", "로그인 (dev 공급자 · Cognito 어댑터)", "공개", stCell("part")],
  ], { x: X2, y: 2.22, w: CW, fontSize: 9, rowH: 0.3, colW: [1.15, 2.6, 1.6, 0.94] });
  s.addText("공개 엔드포인트 · 게이트 규칙", { x: X2, y: 3.95, w: CW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: GOLD });
  tbl(s, [
    ["항목", "규칙"],
    ["/healthz · /readyz", "GET만, 세션 밖. 프로세스+DB / 설정 유효성(검사 이름·통과 여부만)"],
    ["Server Action 30종", "운영자 27 · 관리자 2(사내 FAQ 게시·폐기) · 모두 1(질문). 역할 표는 테스트가 고정"],
    ["운영 빌드", "로컬 경로 입력·dev 로그인은 플래그와 무관하게 거부 (G2)"],
    ["다음(v1)", "F2 교육 · F4 라이브러리·사례집 · 키 등록 · 초대 화면"],
  ], { x: X2, y: 4.27, w: CW, fontSize: 9, rowH: 0.36, colW: [1.7, 4.59] });
}
src(s, "대응: docs/AUTH.md 역할 표, src/lib/auth/guard.tsx, tests/auth.test.ts(페이지 ≥14·액션 역할 표), docs/demo/status.json");

/* ═══════ 12 운영자 콘솔 실제 화면 ═══════ */
s = slide("12 — 운영자 콘솔 실제 화면", "답변의 신뢰 등급·근거 상태, 원문 변경 diff, 사용량을 한 화면씩", "운영자 콘솔 실제 화면입니다. 공식 문서가 바뀌면 답변 표시에 반영됩니다. (시연용 가상 데이터)");
{
  const Y = 1.9, LW = 5.0, LH = LW * 798 / 1640;
  s.addImage({ path: path.join(IMG, "ask_pending.png"), x: MX, y: Y, w: LW, h: LH });
  s.addShape("rect", { x: MX, y: Y, w: LW, h: LH, fill: { type: "none" }, line: { color: LINE, width: 0.75 } });
  s.addText("/ask — 인용 FAQ가 재확인 대기면 등급을 낮추고 배지로 알린다", { x: MX, y: Y + LH + 0.05, w: LW, h: 0.26, fontFace: F, fontSize: 9.5, color: DIM });
  const Y2 = Y + LH + 0.4, BH = LW * 644 / 2336;
  s.addImage({ path: path.join(IMG, "reconfirm.png"), x: MX, y: Y2, w: LW, h: BH });
  s.addShape("rect", { x: MX, y: Y2, w: LW, h: BH, fill: { type: "none" }, line: { color: LINE, width: 0.75 } });
  s.addText("/review — 공식 문서 변경을 diff로 보고, 인용 FAQ를 재확인 해소", { x: MX, y: Y2 + BH + 0.05, w: LW, h: 0.26, fontFace: F, fontSize: 9.5, color: DIM });
  const RX = MX + LW + 0.3, RW = W - MX - RX, RH = RW * 1182 / 2336;
  s.addImage({ path: path.join(IMG, "usage_top.png"), x: RX, y: Y, w: RW, h: RH });
  s.addShape("rect", { x: RX, y: Y, w: RW, h: RH, fill: { type: "none" }, line: { color: LINE, width: 0.75 } });
  s.addText("/usage — 시트 사용률 · 미사용 시트 · 부서별 비용 (실측/잠정 라벨)", { x: RX, y: Y + RH + 0.05, w: RW, h: 0.26, fontFace: F, fontSize: 9.5, color: DIM });
  const TY = Y + RH + 0.42;
  s.addText("화면이 말하는 것", { x: RX, y: TY, w: RW, h: 0.28, fontFace: F, fontSize: 11, bold: true, color: CYAN });
  para(s, RX, TY + 0.3, RW, 0.95, "· 등급 A/B/C는 공식 근거·당사 검수·운영자 답변으로 정해지고, 재확인 대기면 한 단계 내려간다\n· 공식 문서 25건을 매일 수집해 content_hash가 바뀐 것만 diff — 원문은 비교용 내부 저장, 화면엔 diff·요약·링크만\n· 사용량은 Analytics API 응답을 코드로 집계. 잠정치는 구분 표시", { fs: 9, ls: 1.25 });
}
src(s, "대응: docs/DEMO.md, docs/demo/SCRIPT.md, 캡처 npm run demo:capture (ask_pending · reconfirm · usage_top)");

/* ═══════ 13 비용 절감 설계 ═══════ */
s = slide("13 — 비용 절감 설계", "같은 질문에 AI를 반복해서 쓰지 않는다", "확정된 답을 먼저 쓰고, AI는 필요할 때만. 호출은 모두 기록하고 상한에서 멈춥니다.");
{
  const st = [["질문", "임직원이 문의창구에 입력", TXT, null], ["① 캐시", "같은 질문의 답을 24시간 재사용", DIM, ["AI 비용 없음", GREEN]], ["② 확정 FAQ 검색", "후보 20건 중 점수 0.6 이상이면 그대로 반환", BLUE, ["AI 비용 없음", GREEN]], ["③ AI 생성", "직반환 불가일 때만. 확정 지식을 재료로 Sonnet이 답변", CYAN, ["AI 비용 발생", ORANGE]], ["④ 인용 검증", "근거를 댈 수 없으면 「확인 필요」로 답한다", GOLD, ["오답 방지", GOLD]]];
  const n = st.length, G = 0.5, CW = (W - 2 * MX - G * (n - 1)) / n, Y = 1.95;
  st.forEach((it, i) => {
    const x = MX + i * (CW + G);
    box(s, x, Y, CW, 1.05, it[0], it[1], it[2] === TXT ? LINE : it[2], { fs: 11.5, bfs: 9.5 });
    if (it[3]) pill(s, x + 0.1, Y + 1.15, CW - 0.2, it[3][0], it[3][1]);
    if (i < n - 1) hline(s, x + CW, x + CW + G, Y + 0.52, DIM, false, true);
  });
  s.addText("①②에서 끝나는 질문이 많을수록 AI 비용이 줄어든다", { x: MX + 2.44, y: Y + 1.6, w: 5.5, h: 0.3, fontFace: F, fontSize: 10, color: DIM });
  const Y2 = Y + 2.15, cw = (W - 2 * MX - 0.4) / 3;
  [["재사용 — 같은 질문은 답을 재사용한다", "2회차부터 ①②에서 끝난다. 출처 상태가 바뀌면 캐시를 쓰지 않는다 (재확인 해소 뒤 옛 답을 돌려주던 문제를 수정, DB 테스트 추가). 관리자의 사내 FAQ도 다음부터 직반환 대상.", GREEN], ["프로그램화 — 정형 작업은 AI가 아니라 코드로", "사용량 집계(시트 사용률·부서별 비용)는 Analytics API·CSV를 코드로 계산한다. 반복 업무는 자동화 템플릿으로 옮겨 매번 AI에 읽히지 않게 한다 (로드맵 F7).", BLUE], ["계량·상한 — 기록하고, 상한에서 멈춘다", "모든 호출은 callStructured 한 입구를 지나 ai_usage_daily에 모델·용도·토큰·비용을 일 단위로 누적. 테넌트 월 상한에 닿으면 FAQ 직반환만 동작, 전체 일 상한 80%는 P1 알림. 단가는 시효가 있는 model_prices에서.", ORANGE]].forEach((c, i) => {
    const x = MX + i * (cw + 0.2);
    box(s, x, Y2, cw, 1.75, null, null, c[2], { fill: CARD });
    s.addText(c[0], { x: x + 0.2, y: Y2 + 0.1, w: cw - 0.4, h: 0.34, fontFace: F, fontSize: 11, bold: true, color: c[2] });
    para(s, x + 0.2, Y2 + 0.48, cw - 0.4, 1.2, c[1], { fs: 9.5 });
  });
}
point(s, "분해는 경량 모델(Haiku급), 생성은 Sonnet. 절감률은 아직 측정 전 — 파일럿에서 직반환율과 AI 비용을 실측해 제시한다(P5).");
src(s, "대응: docs/AI_SYSTEMS.md F1 4단계 후처리, src/lib/ai/(provider·meter·pricing), docs/BILLING.md AI 계량·상한 (T8·O3)");

/* ═══════ 14 도입 담당자의 부담 ═══════ */
s = slide("14 — 도입 담당자의 부담", "전사 확산 중의 문의를 담당자의 손에서 제품으로", "AI추진팀(가칭)·AX부서 담당자에게 도달하는 질문을 줄이고, 비용의 예측 가능성도 확보합니다.");
tbl(s, [
  ["업무", "현재", "도입 후"],
  [B("질문 대응"), "부서·이용자별로 같은 질문이 담당자에게 도달", "확정 FAQ가 먼저 답변. 담당자에게는 미해결 질문만 인박스로 도달"],
  [B("답변 작성"), "매번 자료를 찾아 작성", "한 번 쓴 답이 사내 FAQ가 되어 다음부터 재사용 (AI 비용도 없음)"],
  [B("사용 현황 파악"), "콘솔 CSV를 수작업으로 집계", "대시보드가 자동 집계 (미사용 시트·부서별 비용). 관리자 화면에 요약"],
  [B("정보의 정확성"), "공식 문서 변경을 사람이 추적", "매일 변경 감지, 인용 FAQ를 자동으로 「재확인 중」으로"],
], { y: 1.95, fontSize: 11, rowH: 0.52, colW: [2.2, 4.4, 5.28] });
box(s, MX, 4.86, (W - 2 * MX - 0.3) / 2, 0.98, "도입 담당자의 니즈", "문의 대응 부담을 줄이고 전사 확산을 진행한다. 답변에 출처가 있어 사내에 설명할 수 있다.", GREEN, { fill: CARD2, fs: 11.5, bfs: 10, align: "left" });
box(s, MX + (W - 2 * MX - 0.3) / 2 + 0.3, 4.86, (W - 2 * MX - 0.3) / 2, 0.98, "비용 측면의 니즈", "AI 비용의 예측과 상한이 있다. 사용 현황이 숫자로 보여 갱신 판단의 근거가 된다.", ORANGE, { fill: CARD2, fs: 11.5, bfs: 10, align: "left" });
point(s, "목표: 담당자 문의 50% 감소, 자체 해결률 70% — 설계상의 목표이며 실적이 아니다. 파일럿에서 실측한다.");
src(s, "대응: docs/GOALS.md 목표 지표, docs/PRD.md F1 · F3 · F5 · F6");

/* ═══════ 15 사용자 흐름 ═══════ */
s = slide("15 — 사용자 흐름", "세 역할이 같은 Gold 층을 다른 방향에서 쓴다", "관리자용·임직원용 앱을 따로 만들지 않고 한 앱에서 역할로 나눕니다. 콘텐츠·FAQ·자산이 한 데이터에서 두 화면으로 흐르기 때문입니다.");
{
  const lanes = [
    ["CM 운영자", CYAN, ["테넌트 개설\n관리자 초대", "시드 24건 업로드\n→ Q&A 분해", "검수 · 마스킹\n시효 태깅", "공용 Gold 승격\n공식 문서 재확인", "에스컬레이션 응답\n→ 공용 FAQ 추가"]],
    ["고객사 관리자", GREEN, ["Analytics 키 등록\n(또는 CSV) · v1", "임직원 초대\n부서 매핑 · v1", "사용량 요약 확인\n(/app/admin)", "확인 대기 질문에 답\n→ 사내 FAQ 게시", "갱신 미팅\nROI 뷰 공유 · v2"]],
    ["고객사 임직원", ORANGE, ["질문 → 문의창구\n(/app, 출처 답변)", "확정 FAQ 검색\n(/app/faq)", "교육 카드\n프롬프트 예시 · v1", "잘 쓴 프롬프트\n라이브러리 등록 · v1", "사례 작성\n(실측/추정 라벨) · v1"]],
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
      box(s, x, y + 0.22, SW, LH - 0.44, t, null, l[1], { fs: 9.5, fill: CARD2 });
      if (i < n - 1) hline(s, x + SW, x + SW + G, y + LH / 2, DIM, false, true);
    });
  });
  s.addText("승격 흐름: 임직원(개인) → 관리자(부서·전사) → CM 운영자(공용)  ·  에스컬레이션: 임직원 → 관리자(인박스) → CM 운영자(미해결 탭)  ·  v1 표시가 없는 칸은 구현됨", { x: MX, y: Y + 3 * (LH + LG) - 0.05, w: W - 2 * MX, h: 0.3, fontFace: F, fontSize: 10, color: DIM });
}
src(s, "대응: docs/PRD.md §2 사용자, docs/AUTH.md Roles & Permissions, docs/ARCHITECTURE.md §5-3");

/* ═══════ 16 기능 명세 F1~F10 ═══════ */
s = slide("16 — 기능 명세 (F1~F10)", "기능 열 개의 소스·Gold 칸·사용자 대응과 현재 상태","PRD F1~F10을 세 층 구조 위에 놓고 현재 상태를 붙인 표입니다. 상태의 단일 원천은 docs/demo/status.json.");
tbl(s, [
  ["기능", "무엇을 하나", "입력 (Bronze)", "쓰는 Gold 칸", "주 사용자", "상태", "버전"],
  [B("F1 문의창구"), "출처 기반 답변 · 등급 · 시효 · 확인 필요 루프", "공용 자산 · 사내 FAQ · 공식 문서", "FAQ · 가이드", "임직원", stCell("demo"), "v0"],
  [B("F2 교육 콘텐츠"), "관리자·임직원용 카드형 가이드", "당사 덱 24건 · 일본 원본 5건", "가이드 · 교육", "임직원 · 관리자", stCell("roadmap"), "v1"],
  [B("F3 대시보드"), "시트 사용률 · 부서별 비용 · 모델 비중 · 추이", "Analytics API · CSV 폴백", "사용량 지표", "관리자", stCell("demo"), "v1"],
  [B("F4 지식 자산화"), "라이브러리 · 사례집 · 승격 워크플로우", "임직원 등록 · (v2) 대화 로그", "라이브러리 · 사례집", "임직원 → 관리자", stCell("roadmap"), "v1 / v2"],
  [B("F5 운영 FAQ"), "공용 FAQ + 사내 FAQ(관리자 게시) · 미해결 질문", "관리자 답변 · 미해결 질문", "FAQ(공용·테넌트)", "관리자 · 임직원", stCell("demo"), "v0"],
  [B("F6 자산화 파이프라인"), "업로드 → 페이지 → Q&A 후보 → 검수·마스킹·승인", "답변서 PDF · DOCX · PPTX · MD", "FAQ · 가이드(공용)", "CM 운영자", stCell("demo"), "v0"],
  [B("F7 자동화 카탈로그"), "템플릿 표준 형식 + 설치 안내 · 구축 의뢰", "당사 템플릿", "운영 규칙", "관리자", stCell("roadmap"), "v1 (V2)"],
  [B("F8 비용 처방"), "8원칙 점검표 + 모델 배정표 · 운영자 처방", "사용량 지표", "운영 규칙", "관리자 · 운영자", stCell("roadmap"), "v1 / v2"],
  [B("F9 승인 패키지"), "보안 Q&A 킷 → 고객사 관리자 화면", "보안 Q&A 킷(내부)", "가이드", "관리자", stCell("roadmap"), "v0 내부 / v1"],
  [B("F10 익명 벤치마크"), "고객사 N≥5 익명 집계 (수익 ③)", "전 테넌트 집계", "전 고객사 문맥층", "당사 영업", stCell("roadmap"), "v2"],
], { y: 1.9, fontSize: 9, rowH: 0.385, colW: [1.75, 3.05, 2.2, 1.55, 1.3, 0.95, 1.08] });
src(s, "F1·F6의 AI 호출(생성·분해)은 인용 검증·게이트까지 구현, 실제 모델 호출은 크레딧 충전 후 검증 · F3은 가상 데이터, 실키 검증 전 · 대응: docs/PRD.md §3, docs/demo/status.json");

/* ═══════ 17 사용량 연동 ═══════ */
s = slide("17 — 사용량 연동", "Analytics API가 기본, CSV는 폴백", "2026-10-16 공식 문서로 확인. Analytics API 키는 Primary owner가 claude.ai 조직 설정에서 발급합니다. 수집은 작업 큐 analytics.collect가 일 1회.");
{
  const CW = (W - 2 * MX - 0.3) / 2, Y = 1.95, CH = 2.6;
  box(s, MX, Y, CW, CH, null, null, GREEN, { fill: CARD });
  s.addText("기본 — Claude Enterprise Analytics API", { x: MX + 0.25, y: Y + 0.12, w: CW - 0.5, h: 0.34, fontFace: F, fontSize: 13, bold: true, color: GREEN });
  para(s, MX + 0.25, Y + 0.5, CW - 0.5, CH - 0.6, "키: Primary owner가 발급, 스코프 read:analytics. 테넌트별 SecretStore(Secrets Manager) 보관, DB엔 끝 4자리·상태만\n엔드포인트: /v1/organizations/analytics/ (x-api-key + anthropic-version)\n데이터: 사용자별 일간 활동(채팅·Claude Code·Cowork) · DAU/WAU/MAU · 좌석 수 · 프로젝트/Skill/커넥터 채택 · 토큰·비용\n신선도: 활동 1일 지연 · 비용 4h~24h. 400(날짜 미도달)은 실패로 세지 않고 범위를 줄여 재시도\n저장: 원본 응답(테넌트·엔드포인트·날짜)과 집계 두 층. 모의 서버 테스트, 실키 검증은 첫 온보딩 때", { fs: 9.5, ls: 1.3 });
  const X2 = MX + CW + 0.3;
  box(s, X2, Y, CW, CH, null, null, ORANGE, { fill: CARD });
  s.addText("폴백 — 관리콘솔 CSV 업로드", { x: X2 + 0.25, y: Y + 0.12, w: CW - 0.5, h: 0.34, fontFace: F, fontSize: 13, bold: true, color: ORANGE });
  para(s, X2 + 0.25, Y + 0.5, CW - 0.5, CH - 0.6, "쓰는 때: 키 발급을 꺼리는 고객사 · API 장애 · 2026-01-01 이전 구간\n입력: Settings › Analytics 내보내기 CSV를 업로드\n처리: 스키마 버전 감지 → 파싱. 모르는 열은 raw_json에 보존\n한계: 수동 · 기간 제한 · 부서 매핑은 관리자가 따로 올림\n라벨: CSV 기반 숫자는 「업로드 기준일」을 함께 표시\n상태: 익명화 샘플 CSV 수령 뒤 구현 (로드맵)", { fs: 9.5, ls: 1.3 });
  tbl(s, [
    ["대시보드 지표", "출처 필드", "라벨 규칙"],
    ["시트 사용률 · 미사용 시트", "activity summaries (monthly_adoption_rate · assigned_seat_count)", "실측"],
    ["부서별 토큰 · 비용", "cost & usage (per user) + RBAC 그룹(group_by rbac_group_id)", "data_refreshed_at 이전 실측 / 이후 잠정"],
    ["Skill · 커넥터 · 프로젝트 채택률", "project / skill / connector usage", "실측"],
    ["월별 추이 · 한도 소진율", "cost & usage (org) · 한도 소진율은 Spend Limits API라 v1 범위 밖", "월 마감+7일 전은 잠정"],
  ], { y: Y + CH + 0.25, fontSize: 9.5, rowH: 0.34, colW: [3.2, 5.9, 2.78] });
}
src(s, "출처: platform.claude.com/docs/en/manage-claude/analytics-api (2026-10-16 확인) · 대응: docs/API.md, docs/PRD.md F3-65~81, src/lib/analytics/*");

/* ═══════ 18 데이터 모델·격리 (NEW) ═══════ */
s = slide("18 — 데이터 모델과 격리", "테이블 33개 · 정책 132개: 모든 행이 테넌트 분류를 가진다", "Prisma 스키마 + RLS(FORCE). 앱 DB 역할은 RLS를 우회할 수 없고, 자동 교차 테넌트 테스트가 정보 스키마에서 테이블 목록을 읽어 분류·정책 누락을 잡습니다.");
{
  const groups = [
    ["테넌트·계정", ["tenants", "users", "tenant_entitlements", "subscriptions"], CYAN],
    ["지식 (Gold·Silver)", ["contents", "content_embeddings", "promotions", "content_reconfirm"], GOLD],
    ["자산화 (Bronze)", ["assets", "asset_pages", "qa_candidates", "mask_entities"], BLUE],
    ["공식 문서 감시", ["official_docs", "official_doc_snapshots", "official_doc_changes", "official_doc_candidates", "official_doc_embeddings"], BLUE],
    ["문의", ["inquiries"], ORANGE],
    ["사용량", ["analytics_keys", "analytics_raw", "analytics_daily_summary", "analytics_user_spend", "analytics_adoption", "analytics_group_names", "usage_uploads", "usage_rows", "insight_snapshots"], GREEN],
    ["운영·장부", ["jobs", "ai_usage_daily", "model_prices", "alerts", "audit_events", "data_exports"], PURPLE],
  ];
  const Y = 1.9, GW = 7.9, cols = 2, cw = (GW - 0.2) / cols;
  let yL = Y, yR = Y;
  groups.forEach((g, i) => {
    const left = i % 2 === 0; const x = MX + (left ? 0 : cw + 0.2);
    const names = g[1].join("  ·  "), lines = Math.ceil(names.length / 54), h = 0.38 + lines * 0.2 + 0.1;
    const y = left ? yL : yR;
    s.addShape("rect", { x, y, w: cw, h, fill: { color: CARD }, line: { color: g[2], width: 0.75 }, rectRadius: 0.08 });
    s.addText(`${g[0]} (${g[1].length})`, { x: x + 0.12, y: y + 0.05, w: cw - 0.24, h: 0.3, fontFace: F, fontSize: 10.5, bold: true, color: g[2] });
    s.addText(names, { x: x + 0.12, y: y + 0.36, w: cw - 0.24, h: lines * 0.2 + 0.06, fontFace: "Consolas", fontSize: 8.5, color: TXT, valign: "top", lineSpacingMultiple: 1.15 });
    if (left) yL += h + 0.12; else yR += h + 0.12;
  });
  const RX = MX + GW + 0.3, RW = W - MX - RX;
  s.addText("RLS 분류 (테이블은 넷 중 하나)", { x: RX, y: Y, w: RW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: GOLD });
  tbl(s, [
    ["분류", "정책"],
    [B("A 테넌트 소유+공용"), "읽기: 내 테넌트 OR NULL. 공용 행 쓰기는 운영자만 (contents·assets…)"],
    [B("B 테넌트 전용"), "내 테넌트만. 운영자는 검증된 역할로 전체 (inquiries·jobs·audit…)"],
    [B("C 전역 참조"), "읽기 모두, 쓰기 운영자 (official_docs·model_prices·mask_entities)"],
    [B("D 테넌트 메타"), "자기 행만 읽기, 쓰기 운영자 (tenants·analytics_keys)"],
    [B("E 발신함"), "alerts — 테넌트 FK 없이 참조만"],
  ], { x: RX, y: Y + 0.34, w: RW, fontSize: 8.5, rowH: 0.36, colW: [1.35, RW - 1.35] });
  s.addText("DB가 직접 막는 것 (앱 규칙이 아니라 장치, P4)", { x: RX, y: Y + 2.72, w: RW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: RED });
  para(s, RX, Y + 3.04, RW, 1.5, "· guard_publish(): 사람 역할(tenant_admin·cm_operator)만 published 전환\n· guard_delete_approval(): 오프보딩 삭제는 승인된 요청만\n· 세션 변수 app.tenant_id · app.role은 runAs(SET LOCAL)로만 설정, 컨텍스트 없는 접근은 오류\n· 보존: 개인정보 13개월 · 계약 종료 후 30일 · retention.purge 주 1회", { fs: 9.5, ls: 1.3 });
}
src(s, "대응: prisma/schema.prisma(33 모델), prisma/sql/rls.sql, docs/DB.md RLS 분류, tests/tenancy.db.test.ts(교차 테넌트 17건), docs/adr/001·005·011");

/* ═══════ 19 기반 공사 B0~B8 (NEW) ═══════ */
s = slide("19 — 기반 공사 B0~B8", "유료 배포 전에 넘어야 할 여덟 단계와 게이트 열두 개", "2026-10-23 기준. B0~B6은 AWS 없이 끝냈고 B7은 AWS 계정·리전(DN-3) 없이 되는 부분까지. 게이트가 모두 녹색이기 전에는 고객 데이터를 올리지 않습니다.");
tbl(s, [
  ["단계", "내용", "핵심 산출물", "게이트", "상태"],
  [B("B0 검증 파이프라인"), "lint · 타입 · 단위 · DB 통합 · 빌드 · 운영 의존성 audit", "npm run verify · 로컬 pre-commit 게이트", "G8 일부", stCell("done")],
  [B("B1 테넌트 컨텍스트"), "DB 역할 분리 · runAs · 모든 테이블 tenant_id·정책", "src/lib/tenancy · 교차 테넌트 테스트 17", "G3", stCell("done")],
  [B("B2 인증 계층"), "requireSession · defineAction/definePage · 공급자 어댑터", "역할 표 테스트 · dev/Cognito 어댑터", "G1·G2", stCell("done")],
  [B("B3 작업 큐"), "jobs(SKIP LOCKED) · 작업자 · 일 1회 스케줄", "src/lib/jobs · 핸들러 9종", "G4 일부", stCell("done")],
  [B("B4 AI 제공자·계량"), "callStructured 단일 입구 · ai_usage_daily · 테넌트 상한", "anthropic/bedrock/fake · model_prices", "G9", stCell("done")],
  [B("B5 저장소·비밀·마스킹"), "ObjectStore · SecretStore · 마스킹 사전 DB화", "local/s3/memory · file/aws/memory · /masking", "G4·G5", stCell("done")],
  [B("B6 관측성·보존"), "허용 필드 로거 · /healthz /readyz · 알림 발신함 · 보존 소거 · 오프보딩", "src/lib/log·alerts·retention·offboarding", "G6", stCell("done")],
  [B("B7 IaC·이미지·파이프라인"), "Dockerfile 3종 · compose 운영 모드 검증 · 마이그레이션 드라이런 · CI", "deploy:verify 29 검사 · db:dryrun · ci.yml(11/1 이후 실행)", "G7·G8", stCell("part")],
  [B("B8 운영 준비"), "런북 10종 검증 · 복구 훈련 · 법무 문서 · 부 담당", "RUNBOOK · DPA · 담당표", "G7·G11·G12", stCell("wait")],
], { y: 1.9, fontSize: 9, rowH: 0.345, colW: [2.0, 4.1, 3.3, 1.2, 1.28] });
{
  const Y = 5.45, items = [["G1 인증", "code"], ["G2 임의 경로", "done"], ["G3 격리", "done"], ["G4 상태 없음", "code"], ["G5 비밀", "code"], ["G6 관측성", "code"], ["G7 백업", "wait"], ["G8 마이그레이션", "part"], ["G9 AI 경로", "wait"], ["G10 품질", "wait"], ["G11 법무", "wait"], ["G12 운영", "wait"]];
  const n = items.length, G = 0.1, CW = (W - 2 * MX - G * (n - 1)) / n;
  items.forEach((it, i) => {
    const x = MX + i * (CW + G), c = ST[it[1]][1];
    s.addShape("rect", { x, y: Y, w: CW, h: 0.62, fill: { color: it[1] === "wait" ? CARD : "13223A" }, line: { color: c, width: 1 }, rectRadius: 0.06 });
    s.addText(it[0], { x, y: Y + 0.04, w: CW, h: 0.3, fontFace: F, fontSize: 8.5, bold: true, color: WHITE, align: "center" });
    s.addText(ST[it[1]][0], { x, y: Y + 0.32, w: CW, h: 0.26, fontFace: F, fontSize: 8, color: c, align: "center" });
  });
  s.addText("배포 게이트 G1~G12 — 「코드 측 충족」은 AWS 어댑터 실검증(S3·Secrets Manager·SES·Cognito 로그인)이 남은 것", { x: MX, y: Y + 0.68, w: W - 2 * MX, h: 0.26, fontFace: F, fontSize: 9, color: DIM });
}
src(s, "대응: docs/ARCHITECTURE.md §8, docs/PRODUCTION_READINESS.md §5 게이트 · §6-1 DN-1~4, docs/ROADMAP.md 기반 공사, PROGRESS.md 2026-10-18");

/* ═══════ 20 기술 구조 ═══════ */
s = slide("20 — 기술 구조 (v1 목표)", "1인 운영 최소 구성: 컨테이너 2종 + AWS 관리형 서비스","Q87·Q88 채택. 배포 리전은 계약 시 지정하며 계정 발급 경로와는 별개입니다. 보안 질의서에는 앱 리전과 Claude 서비스 측 위치(저장: 미국)를 나누어 답합니다.");
{
  const Y = 1.95, BH = 0.86;
  box(s, MX, Y, 1.7, BH, "브라우저", "임직원 · 관리자\nCM 운영자", LINE, { fill: CARD2, fs: 11, bfs: 8.5 });
  hline(s, MX + 1.7, MX + 2.1, Y + BH / 2, CYAN, false, true);
  box(s, MX + 2.1, Y, 2.3, BH, "CloudFront + WAF → ALB", "HTTPS · 허용 경로만", CYAN, { fs: 10.5, bfs: 8.5 });
  hline(s, MX + 4.4, MX + 4.8, Y + BH / 2, CYAN, false, true);
  box(s, MX + 4.8, Y, 3.3, BH, "웹 서비스 (ECS Fargate)", "Next.js standalone 이미지 520MB · 비루트\nrequireSession → runAs(테넌트) → RLS", CYAN, { fs: 11, bfs: 8.5 });
  box(s, MX + 8.5, Y, 3.38, BH, "작업자 (ECS Fargate)", "같은 코드, 다른 진입점 · 이미지 1.0GB\njobs 폴링(SKIP LOCKED) · Node + Python 파서", ORANGE, { fs: 11, bfs: 8.5 });
  hline(s, MX + 8.1, MX + 8.5, Y + 0.25, DIM, true, true);
  s.addText("jobs 등록", { x: MX + 7.95, y: Y - 0.26, w: 1.0, h: 0.24, fontFace: F, fontSize: 8, color: DIM, align: "center" });
  box(s, MX + 8.5, Y + BH + 0.18, 3.38, 0.5, "EventBridge Scheduler — 일 1회 작업자 기동\nmigrate 이미지(580MB)는 배포 전 1회 실행", null, DIM, { fs: 8.5, fill: CARD2 });
  const svc = [["Cognito", "로그인 · 초대 · MFA\n역할 클레임 → 서버 검증", BLUE], ["RDS Postgres\npg_trgm · pgvector", "모든 영속 데이터 · RLS 강제\nPITR 14일 · 월 스냅샷", GOLD], ["S3", "업로드 원본 · 내보내기\npresigned URL · KMS", DIM], ["Secrets Manager", "DB 자격 · AI 키\nAnalytics · STORM 키", RED], ["Bedrock", "Claude 답변 · 분해\n지역 엔드포인트 (v1 기본)", GREEN], ["SES · CloudWatch", "알림 메일 · 구조화 로그\n알람", DIM]];
  const n = svc.length, G = 0.2, CW = (W - 2 * MX - G * (n - 1)) / n, Y2 = Y + BH + 0.85, HX = MX + 6.45;
  svc.forEach((v, i) => {
    const x = MX + i * (CW + G), tx = x + CW / 2;
    s.addShape("line", { x: Math.min(HX, tx), y: Y + BH, w: Math.abs(tx - HX), h: Y2 - Y - BH, flipH: tx < HX, line: { color: "3A4E68", width: 0.75 } });
    box(s, x, Y2, CW, 0.95, v[0], v[1], v[2], { fs: 10.5, bfs: 8.5 });
  });
  const Y3 = Y2 + 1.1, hw = (W - 2 * MX - 0.3) / 2;
  box(s, MX, Y3, hw, 0.84, "외부 호출 — 모두 제공자 인터페이스 뒤, 허용 호스트만", "Anthropic 공식 문서 수집 · Claude Enterprise Analytics API(테넌트 키)\n(S2) STORM API · (v2) Compliance API", BLUE, { fs: 10, bfs: 8.5, fill: CARD2 });
  box(s, MX + hw + 0.3, Y3, hw, 0.84, "지금 로컬에서 같은 코드가 도는 방식", "Docker Postgres(pgvector) · local/file 어댑터(운영 빌드는 거부)\ncompose.verify로 운영 모드 기동 검증 · CDK 스택은 DN-3 이후", GREEN, { fs: 10, bfs: 8.5, fill: CARD2 });
  tbl(s, [
    ["격리 규칙", "구현"],
    [B("모든 테이블에 tenant_id"), "Postgres RLS(FORCE): app.tenant_id와 같은 행 + 공용(NULL) 행만. 공용 행 쓰기는 cm_operator만. 앱 역할은 비우회·비소유자"],
    [B("published 전환은 사람만"), "DB 트리거 guard_publish(): app.role이 tenant_admin · cm_operator가 아니면 예외"],
  ], { y: Y3 + 0.98, fontSize: 9.5, rowH: 0.32, colW: [2.8, 9.08] });
}
src(s, "대응: docs/ARCHITECTURE.md §1·§2, docs/DEPLOY.md, Dockerfile(web·worker·migrate), deploy/compose.verify.yml, docs/adr/002·004·006");

/* ═══════ 21 비동기 작업·운영 흐름 (NEW) ═══════ */
s = slide("21 — 비동기 작업과 운영 흐름", "무거운 일은 작업 큐로, 운영 신호는 헬스·알림·보존으로","요청 경로는 작업을 등록만 하고 끝납니다. 작업자가 집어 실행하고, 실패는 상태와 알림으로 남습니다. 질문 원문·이메일·키는 어떤 로그에도 남지 않습니다.");
{
  const Y = 1.95, LW = 3.3;
  box(s, MX, Y, LW, 3.75, null, null, ORANGE, { fill: CARD });
  s.addText("큐의 규칙 (jobs)", { x: MX + 0.2, y: Y + 0.1, w: LW - 0.4, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: ORANGE });
  para(s, MX + 0.2, Y + 0.45, LW - 0.4, 3.2, "· 집기: UPDATE … FOR UPDATE SKIP LOCKED 한 문장. 잠금 120초, 30초마다 하트비트\n· 재시도: 예외는 3회(30초·2분·8분). ok:false·NonRetryableError는 즉시 failed\n· 중복 방지: 같은 job_key의 진행 중 작업은 하나(부분 유일 인덱스)\n· 멱등: upsert·해시·트랜잭션. 이미 분해한 파일은 건너뜀\n· 컨텍스트: 핸들러는 작업의 테넌트로 한정한 시스템 컨텍스트. RLS 분류 B\n· 오류 문구는 키 모양을 지우고 500자로", { fs: 9.5, ls: 1.3 });
  const JX = MX + LW + 0.3, JW = 5.6;
  s.addText("작업 종류 9종 (JOB_TYPES)", { x: JX, y: Y, w: JW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: CYAN });
  const jobs = [["docs.check", "공식 문서 25건 수집·diff → 재확인", "일 1회", BLUE], ["analytics.collect", "Analytics API 수집 (테넌트 키)", "일 1회", GREEN], ["ai.decompose", "페이지 → Q&A 후보 (계량)", "수동·업로드", ORANGE], ["ingest.parse", "PDF·PPTX·DOCX → 페이지 텍스트", "업로드", ORANGE], ["alerts.dispatch", "발신함 → log/ses 어댑터", "알림 생성 시", RED], ["alerts.daily", "일일 요약 메일", "일 1회", RED], ["retention.purge", "보존 기간 지난 개인정보·행 소거", "주 1회(일)", PURPLE], ["tenant.export", "오프보딩 내보내기 묶음 → S3", "요청 시", PURPLE], ["tenant.delete", "승인된 삭제 (증빙 건수)", "승인 뒤", PURPLE]];
  const jc = 3, jw = (JW - 0.2) / jc, jh = 1.05;
  jobs.forEach((j, i) => {
    const x = JX + (i % jc) * (jw + 0.1), y = Y + 0.36 + Math.floor(i / jc) * (jh + 0.1);
    s.addShape("rect", { x, y, w: jw, h: jh, fill: { color: CARD }, line: { color: j[3], width: 0.75 }, rectRadius: 0.06 });
    s.addText(j[0], { x: x + 0.1, y: y + 0.06, w: jw - 0.2, h: 0.26, fontFace: "Consolas", fontSize: 9.5, bold: true, color: j[3] });
    s.addText(NB(j[1]), { x: x + 0.1, y: y + 0.34, w: jw - 0.2, h: 0.46, fontFace: F, fontSize: 8.5, color: TXT, valign: "top", lineSpacingMultiple: 1.2 });
    s.addText(j[2], { x: x + 0.1, y: y + jh - 0.28, w: jw - 0.2, h: 0.24, fontFace: F, fontSize: 8, color: DIM });
  });
  const OX = JX + JW + 0.3, OW = W - MX - OX;
  s.addText("운영 신호", { x: OX, y: Y, w: OW, h: 0.3, fontFace: F, fontSize: 12, bold: true, color: GREEN });
  const ops = [["/healthz · /readyz", "프로세스+DB / 설정 유효성.\n10분 넘게 대기한 작업은 알림", GREEN], ["알림 (ADR-007)", "P1: 전면 장애·격리 의심·AI 상한 80%\n그 외 일일 요약 · 수신자 주·부(DN-2)", RED], ["로그 (log.ts)", "허용 필드만 JSON 한 줄. console 금지.\n요청·작업 id 자동, 키·이메일 모양 가림", BLUE], ["보존·오프보딩", "개인정보 13개월 · 종료 후 30일.\n내보내기 → 승인 → 삭제 (트리거)", PURPLE]];
  ops.forEach((o, i) => { const y = Y + 0.36 + i * 0.95; box(s, OX, y, OW, 0.88, o[0], o[1], o[2], { fs: 10, bfs: 8, align: "left", fill: CARD }); });
}
point(s, "화면의 「지금 확인 / 수집 / AI 분해」 버튼은 작업을 등록만 하고, 자산·사용량 화면의 「최근 작업」이 진행 상황을 3초마다 새로 읽어 보여 준다. 스케줄러 등록(QUICK_REF)은 운영자 몫.", H - 1.32);
src(s, "대응: docs/ARCHITECTURE.md §5·§5-2, src/lib/jobs/*, src/lib/alerts/*, src/lib/retention/purge.ts, src/lib/offboarding/*, docs/RUNBOOK.md, docs/adr/006·007·011");

/* ═══════ 22 수익 구조 ═══════ */
s = slide("22 — 수익 구조", "수익은 세 층으로 쌓는다", "Enterprise 라이선스 재판매·유상 온보딩(50만 원/부가세 별도)과는 별도 수익입니다. 금액은 미정입니다. STORM을 쓰는 테넌트의 원가·과금(Q103)은 미팅 뒤 결정.");
tbl(s, [
  ["층", "무엇을 파나", "과금", "비고"],
  [B("① 구독 (앱)"), "문의창구·FAQ·사용량 대시보드·고객 화면의 운영", "고객사 월 정액, 시트 구간별", "라이선스와 별도. Bedrock 패키지의 월간 리포트와 묶어 판매 가능. STORM 테넌트는 OEM(원가 포함) 가설"],
  [B("② 구축 프로그래밍"), "고객별 자산화·초기 설정·자동화 납품", "건당 견적", "사람 공수가 들어가므로 구독과 분리"],
  [B("③ 데이터 자산"), "익명 집계 벤치마크, 공용 콘텐츠 갱신", "v2 · 고객사 N≥5 이후", "테넌트 데이터는 섞지 않고 집계만"],
], { y: 1.95, fontSize: 10.5, rowH: 0.52, colW: [2.0, 3.6, 2.4, 3.88] });
tbl(s, [
  ["구독 구간 (권장안)", "Enterprise 시트", "포함"],
  ["Starter", "~50", "전 기능, 관리자 3명, 보존 13개월"],
  ["Growth", "51~200", "+ 알림, 부서 10개"],
  ["Scale", "201+", "+ SSO, 대화 로그 분석(opt-in), 전담 에스컬레이션, (옵션) STORM 엔진"],
], { y: 4.4, fontSize: 10.5, rowH: 0.4, colW: [3.0, 2.2, 6.68] });
point(s, "구간·금액은 권장안이며 미확정. 파일럿 원가를 실측한 뒤 확정한다. 원가는 AI 비용(ai_usage_daily) + 인프라 배분 → 월 마진·손익분기 고객 수로 관리한다.");
src(s, "대응: docs/BILLING.md 구독 모델·원가, docs/GOALS.md §4 수익 모델, PRD §9-2, docs/STORM_DIRECTION.md Q103");

/* ═══════ 23 확장 구상 v2 ═══════ */
s = slide("23 — 확장 구상 (v2)", "고객사 Gold 위에 「전 고객사 문맥층」을 하나 더 둔다", "Cortex의 「Gold のもう一段上に、全案件の文脈を持つ層(Company Brain)」 구상에 대응합니다. 단, 테넌트 데이터는 섞지 않습니다.");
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
  const EX = 9.1, EW = W - MX - EX;
  s.addText("올라가는 것 (익명 집계)", { x: EX, y: 1.95, w: EW, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: PURPLE });
  para(s, EX, 2.28, EW, 1.5, "· 자주 묻는 질문 빈도 · 미해결 질문 유형\n· Skill · 커넥터 채택률 벤치마크 (업종별)\n· 공용 FAQ의 시효 만료 알림\n· 당사 영업이 보는 「다음 고객이 물을 것」", { fs: 10, ls: 1.3 });
  s.addText("올라가지 않는 것", { x: EX, y: 3.85, w: EW, h: 0.3, fontFace: F, fontSize: 11.5, bold: true, color: RED });
  para(s, EX, 4.18, EW, 1.6, "· 고객사 FAQ 본문 · 프롬프트 · 사례 원문\n· 사용자 · 부서 단위 데이터\n· 대화 로그 (Compliance API, opt-in이어도 테넌트 밖으로 나가지 않음)\n· RLS: tenant_id가 다른 행은 DB 수준에서 보이지 않는다", { fs: 10, ls: 1.3 });
  s.addText("순회 에이전트: 일 1회 공식 문서 변경 → 영향받는 모든 테넌트 FAQ에 「재확인」 표시 (docs.check로 구현됨)", { x: MX, y: 5.75, w: 8.2, h: 0.3, fontFace: F, fontSize: 9.5, color: DIM });
}
point(s, "갱신 영업의 근거(권장안 C ROI 뷰)는 이 층이 아니라 각 테넌트 안에서 만든다. 위층은 당사가 다음 고객을 더 잘 돕기 위한 집계뿐이다. 일본 고객에게는 Cortex와 같은 그림으로 설명한다.");
src(s, "벤치마크: Cortex 「Company Brain · 巡回エージェント」 · 대응: docs/PRD.md F4 권장안 C · F10, docs/ARCHITECTURE.md 멀티테넌트 원칙");

/* ═══════ 24 현재 위치 ═══════ */
s = slide("24 — 현재 위치", "운영자 콘솔·고객 화면 시연 가능, 서버 배포 전 기반 정비","2026-10-23 기준. 시연 화면은 가상 데이터이며 실고객 데이터가 아닙니다. 커밋 ~50회, 테이블 33개, 단위 테스트 250여 건 + DB 통합 테스트.");
cards(s, [
  { accent: GREEN, tag: "시연 가능 (로컬)", title: "운영자 콘솔 10 화면\n+ 고객 화면 3", body: "· 자산화 파이프라인 (등록·검수·승인·마스킹)\n· 출처·등급·기준일이 붙은 문의창구\n· 공식 문서 감시 25건 → 재확인\n· 사용량 대시보드 (가상 데이터)\n· 임직원 /app·/app/faq, 관리자 /app/admin 사내 FAQ 게시", fs: 10, tfs: 14 },
  { accent: CYAN, tag: "기반 공사", title: "B0~B6 완료,\nB7은 AWS 없이 되는 부분", body: "· RLS 격리 · 인증 게이트 · 작업 큐 · AI 계량·상한 · 저장소/비밀 추상화 · 로거/헬스/알림/보존/오프보딩\n· 컨테이너 이미지 3종 · 운영 모드 기동 검증 29항목 · 마이그레이션 드라이런 · CI 파일\n· 남은 것: CDK 스택·배포 파이프라인 (DN-3)", fs: 10, tfs: 14 },
  { accent: PURPLE, tag: "파트너 (사이오닉 STORM)", title: "PoC 분석 → 방향 확정\n미팅 10/26·27", body: "· STORM_DIRECTION: 주는 것/고유/겹치는 것 대조, C안 채택\n· ADR-013 채택, Q99~Q107 결정\n· 고객 화면(S3) 구현 완료 — PoC 패턴 3개 차용\n· 미팅 질문지 10항목 · PoC 직접 테스트 기록 양식(S0-2)", fs: 10, tfs: 14 },
  { accent: ORANGE, tag: "이제부터", title: "S1 엔진 추상화 →\n미팅 → S2 · AWS", body: "· S1: src/lib/answer · own 어댑터 · entitlement answer.engine · fake 계약 테스트 · 골든 세트 비교 하네스\n· 미팅 사실 확인(API·모델·위치·가격) 뒤 S2 어댑터\n· AWS 배포(DN-3) · Analytics 실키 · AI 실호출(크레딧) · 76문항 승인", fs: 10, tfs: 14 },
], 1.95, 3.95);
point(s, "다음 관문은 사람이 정할 것: 법무 검토 경로(DN-1) · 부 담당자(DN-2) · 스테이징 AWS 계정·리전(DN-3) · Bedrock 접근 권한(DN-4). CI는 2026-11-01까지 멈춰 있어 로컬 게이트가 유일한 자동 차단 장치.");
src(s, "대응: PROGRESS.md (2026-10-16~23), docs/ROADMAP.md 기반 공사·STORM, docs/STORM_DIRECTION.md §7, docs/demo/status.json");

/* ═══════ 25 로드맵·보류 ═══════ */
s = slide("25 — 로드맵과 보류 항목", "v0 PoC → v1 파일럿 유료 → v2 확장 + STORM 트랙 S0~S4","GitHub Actions는 2026-11-01까지 한도로 멈춰 있어 그때까지 로컬 커밋 게이트가 유일한 자동 차단 장치입니다.");
steps(s, [
  ["v0 내부 PoC · 2026-11", "F6 분해 → F5 FAQ → F1 문의창구 (완료) · 고객 화면 S3 (완료)\n남은 것: 76문항 승인 → Gold 54건 · 골든 세트 평가 · 영업 2명 3일 사용\n판단: 출처 누락 0건 · 오답 10% 미만"],
  ["v1 파일럿 유료 · 2027-01", "Cognito 초대 · F2 교육 · F3 실키 + CSV · F4 ①② · F7 · F8 · F9\nS1 엔진 추상화 · (조건 충족 시) S2 STORM 테넌트\nAWS 배포 (B7 CDK · B8 운영 준비) · 파일럿 계약·과금 확정"],
  ["v2 확장 · 2027 상반기", "SSO · Compliance API(③ 대화 로그 opt-in)\nROI 뷰 · 고객사 자체 문서 · 알림 4종 · F10 벤치마크\n전 고객사 문맥층 · 2~5개 고객사 · 일본어 화면(일본 파일럿 확정 뒤)"],
], 1.95, 1.8, CYAN);
tbl(s, [
  ["#", "항목", "상태 · 누가 · 시점"],
  [B("S0"), "미팅 전: PoC 직접 테스트 기록(S0-2, 골든 질문 10) · 미팅 질문지 10항목", "사용자 · 10/26·27 전"],
  [B("S1"), "엔진 추상화: src/lib/answer · own 어댑터 · answer.engine · fake 계약 테스트 · 비교 하네스", "다음 구현 (엔진과 무관하게 진행)"],
  [B("S2"), "STORM 어댑터: API 클라이언트 · storm.sync/purge · 되매핑 검증 · 계량 · 보안 문서", "미팅 사실 확인(Q102·Q104) 뒤"],
  [B("S4"), "사업·법무: 가격·OEM(Q103) · DPA 하위처리자 · 공동 파일럿 · PoC 화면 코드 소유권", "본사 · 법무(DN-1) · 사이오닉"],
  [B("보류 2·6·7"), "과금 구간·금액 (시트 ~50 / 51~200 / 201+) · 사업 주체·수익 배분 · 파일럿 고객 1곳", "본사 협의 · 영업"],
  [B("보류 4·5·8"), "공식 문서 인용 범위 · DPA(대화 로그 opt-in·STORM 하위처리자 포함) · Analytics 키 등록 동의", "법무 · 영업"],
], { y: 3.98, fontSize: 9.5, rowH: 0.33, colW: [1.1, 7.6, 3.18] });
src(s, "대응: docs/ROADMAP.md, docs/STORM_DIRECTION.md §7 작업 목록, docs/PRD.md §9 (§9-1 API 가용 범위는 2026-10-16 해소)");

/* ═══════ 26 벤치마크·출처 ═══════ */
s = slide("26 — 벤치마크와 차용 출처", "무엇을 어디서 가져왔는가", "도식 문법은 본사 세미나 자료에서, 운영 규칙은 사내 사례집에서, 명세 절차는 공개 스킬에서, 고객 화면 패턴은 파트너 PoC에서 가져왔습니다.");
tbl(s, [
  ["출처", "가져온 것", "이 설계안에서의 위치"],
  [B("Cortex — AI Ready なコンテキスト基盤 (高垣 龍平, 2026.09.16)"), "정보 소스 → Gold 층 → 사람 구조 · 정제도 3층 · 繋ぐ/同期/蒸留/追記 · 근거로 내려가기 · Company Brain", "04 · 05 · 06 · 07 · 23"],
  [B("Claude Code 실전 사례집 (사내, 2026.10.16)"), "P1 규칙에 날짜와 사고 · P2 승인은 사람만 · P3 자기검토 불신 · P4 장치로 차단 · P5 실측/추정 구분 · P6 상시 문맥 축소", "01 · 05 · 18 · 21 · CLAUDE.md"],
  [B("사이오닉 STORM 파트너 PoC · 플랫폼 소개 덱 (2026.09~10)"), "답변 기준 3단계 상시 표시 · 바로 시작 칩 · 지표 3개 · 에이전틱 RAG/파싱/채널 연동의 범위 → 엔진 추상화 결정", "03 · 08 · 09 · 10 · 25"],
  [B("mattpocock/skills — grilling"), "구현 전 질문 라운드(프런티어 · 권장 답 · 사실은 AI가, 결정은 사람이)", "grill-spec 스킬 · Q99~Q107"],
  [B("A2B2A 실험 (田中 孝明, 2026.09.16)"), "「읽기·계획은 자유, 쓰기만 사람 개입」 거버넌스", "05 정제 계층의 승인 규칙"],
  [B("Anthropic 공식 문서 (2026.10.16 확인)"), "Claude Enterprise Analytics API 범위 · 키 발급 주체 · 신선도 · 제약", "17 사용량 연동"],
], { y: 1.95, fontSize: 10, rowH: 0.56, colW: [3.9, 5.6, 2.38] });
point(s, "이 설계안은 v0.4입니다. 미팅(10/26·27) 결과와 보류 항목이 정해지면 09·22·25장을 갱신하고 Ver.를 올립니다. 버전별 빌드 스크립트는 docs/deck/에 남깁니다.", 6.0);
src(s, "원본 파일 위치: docs/CONTENT_INVENTORY.md D1~D6 · 설계 결정의 단일 출처: docs/PRD.md · ADR: docs/adr/README.md");

if (pageNo + 1 !== TOTAL) console.warn(`[warn] TOTAL=${TOTAL} but slides=${pageNo + 1}`);
const OUT = path.join(__dirname, `claude-nav_전체흐름_설계안_${VER}.pptx`);
pptx.writeFile({ fileName: OUT }).then(f => console.log("written:", f));
