// claude-nav — 고객 소개 덱 (16:9 · 10장 · 시연 버전). 구현 상태는 status.json이 단일 원천이며, 슬라이드의 상태 표시와 표가 거기서 만들어진다.
// 빌드: node docs/demo/make_customer_deck.js   → docs/demo/Claude_도입네비게이터_소개_YYYY.MM.DD.pptx
// 화면 이미지는 `npm run demo:capture`가 docs/demo/img에 만든다. 이미지가 없으면 "화면 캡처 예정" 상자로 대신한다.
const path = require("path");
const fs = require("fs");
const DECKBUILDER = "C:/Users/shin.buheon/Desktop/10_Claude영업/02_템플릿·스킬에셋/문서생성기/덱빌더/node_modules/pptxgenjs";
const pptxgen = fs.existsSync(DECKBUILDER) ? require(DECKBUILDER) : require("pptxgenjs");
const STATUS = JSON.parse(fs.readFileSync(path.join(__dirname, "status.json"), "utf8"));
const IMG = path.join(__dirname, "img");
const pptx = new pptxgen();
pptx.defineLayout({ name: "W", width: 13.32, height: 7.5 });
pptx.layout = "W";

const BG = "0A1220", CARD = "111E33", CYAN = "2BC4E8", DEEP = "0D3547";
const GREEN = "45C98A", ORANGE = "F2A45C", GOLD = "E8C25A", PURPLE = "A58BE8", GRAY = "8FA3B8";
const WHITE = "FFFFFF", TXT = "D6DEE8", DIM = "8FA3B8", LINE = "24354F";
const F = "Noto Sans KR";
const W = 13.32, H = 7.5, MX = 0.72;
const LOGO = "C:/Users/shin.buheon/Desktop/10_Claude영업/02_템플릿·스킬에셋/브랜드/logo_white.png";
const TOTAL = 11;
const FOOT = "Claude 도입 네비게이터 · 고객 소개 자료(시연 버전) · Classmethod Korea · 구현 상태는 슬라이드마다 표시합니다";
const NB = (t) => (typeof t === "string" ? t.replace(/(\d)(?=\d)/g, "$1⁠").replace(/(\d)(시트|개월|명|원|일|회|종|건|%)/g, "$1⁠$2") : t);
const STATE = {
  demo: { label: "시연 가능", color: GREEN },
  building: { label: "구축 중", color: ORANGE },
  roadmap: { label: "로드맵", color: GRAY },
  synthetic: { label: "가상 데이터 시연", color: GOLD },
};
let pageNo = 0;

function logo(s) { s.addImage({ path: LOGO, x: W - MX - 1.68 * 0.838, y: 0.93 - 0.581 * 0.493, w: 1.68, h: 0.581 }); }
function badge(s, kind, x, y, w) {
  const st = STATE[kind];
  s.addShape("roundRect", { x, y, w: w || 1.55, h: 0.3, fill: { color: BG }, line: { color: st.color, width: 1.25 }, rectRadius: 0.15 });
  s.addText(st.label, { x, y, w: w || 1.55, h: 0.3, fontFace: F, fontSize: 10, bold: true, color: st.color, align: "center", valign: "middle" });
}
function slide(section, title, sub, states) {
  const s = pptx.addSlide(); pageNo++;
  s.background = { color: BG };
  s.addShape("rect", { x: 0, y: 0, w: W, h: 0.055, fill: { color: CYAN } });
  s.addShape("rect", { x: 0, y: 0.055, w: 0.09, h: 0.42, fill: { color: CYAN } });
  s.addText(section, { x: MX - 0.35, y: 0.09, w: 6, h: 0.32, fontFace: F, fontSize: 10, color: DIM, bold: true });
  logo(s);
  s.addText(title, { x: MX, y: 0.62, w: W - 2 * MX - 1.75, h: 0.62, fontFace: F, fontSize: 26, bold: true, color: WHITE });
  s.addShape("rect", { x: MX, y: 1.28, w: 0.62, h: 0.05, fill: { color: CYAN } });
  if (sub) s.addText(NB(sub), { x: MX, y: 1.4, w: W - 2 * MX - 3.6, h: 0.34, fontFace: F, fontSize: 12, color: TXT });
  // 구현 상태 표시: 슬라이드 오른쪽 위 (로고 아래)
  (states || []).forEach((k, i) => badge(s, k, W - MX - 1.55 - i * 1.7, 1.42, 1.55));
  s.addText(FOOT, { x: MX, y: H - 0.4, w: 10, h: 0.28, fontFace: F, fontSize: 8.5, color: "5A6E85" });
  s.addText(String(pageNo).padStart(2, "0") + " / " + TOTAL, { x: W - MX - 1.2, y: H - 0.4, w: 1.2, h: 0.28, fontFace: F, fontSize: 8.5, color: "5A6E85", align: "right" });
  return s;
}
function point(s, text, y) {
  const yy = y || H - 1.2;
  s.addShape("rect", { x: MX, y: yy, w: W - 2 * MX, h: 0.62, fill: { color: DEEP } });
  s.addShape("rect", { x: MX, y: yy, w: 0.075, h: 0.62, fill: { color: CYAN } });
  s.addText("POINT", { x: MX + 0.28, y: yy + 0.14, w: 0.9, h: 0.34, fontFace: F, fontSize: 9.5, bold: true, color: CYAN });
  s.addText(NB(text), { x: MX + 1.25, y: yy + 0.05, w: W - 2 * MX - 1.55, h: 0.52, fontFace: F, fontSize: 11.5, color: WHITE, valign: "middle" });
}
function note(s, text, y) { s.addText(NB(text), { x: MX, y: y || H - 0.66, w: W - 2 * MX, h: 0.24, fontFace: F, fontSize: 8.5, color: "6C8199" }); }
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
/** PNG 헤더에서 크기를 읽는다 (추가 모듈 없이). */
function pngSize(p) { const b = fs.readFileSync(p); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }
/** 화면 이미지를 흰 틀 안에 비율대로 넣는다. 파일이 없으면 자리 표시 상자. */
function shot(s, file, x, y, maxW, maxH, caption) {
  const p = path.join(IMG, file);
  if (!fs.existsSync(p)) {
    s.addShape("rect", { x, y, w: maxW, h: maxH, fill: { color: CARD }, line: { color: LINE, width: 1, dashType: "dash" } });
    s.addText("화면 캡처 예정", { x, y, w: maxW, h: maxH, fontFace: F, fontSize: 14, color: DIM, align: "center", valign: "middle" });
    return { w: maxW, h: maxH };
  }
  const { w: pw, h: ph } = pngSize(p);
  const r = Math.min(maxW / pw, maxH / ph);
  const w = pw * r, h = ph * r;
  s.addShape("rect", { x: x - 0.05, y: y - 0.05, w: w + 0.1, h: h + 0.1, fill: { color: "FFFFFF" }, line: { color: LINE, width: 0.75 } });
  s.addImage({ path: p, x, y, w, h });
  if (caption) s.addText(caption, { x, y: y + h + 0.08, w: Math.max(w, 4), h: 0.24, fontFace: F, fontSize: 8.5, color: DIM });
  return { w, h };
}
const item = (id) => STATE_ITEM[id];
const STATE_ITEM = Object.fromEntries(STATUS.items.map((i) => [i.id, i]));

// ───────── 1. 표지 ─────────
{
  const s = pptx.addSlide(); pageNo++;
  s.background = { color: BG };
  s.addShape("rect", { x: 0, y: 0, w: W, h: 0.07, fill: { color: CYAN } });
  s.addImage({ path: LOGO, x: MX, y: 0.7, w: 2.2, h: 0.76 });
  s.addText("Claude 도입 네비게이터", { x: MX, y: 2.3, w: W - 2 * MX, h: 0.9, fontFace: F, fontSize: 44, bold: true, color: WHITE });
  s.addText("Claude Enterprise를 도입한 뒤, 고객사가 스스로 운영하는 데까지", { x: MX, y: 3.3, w: W - 2 * MX, h: 0.55, fontFace: F, fontSize: 20, color: CYAN });
  s.addShape("rect", { x: MX, y: 4.05, w: 0.9, h: 0.06, fill: { color: CYAN } });
  s.addText("출처가 붙은 답 · 지식 자산 · 사용량 대시보드를 한 곳에서", { x: MX, y: 4.3, w: W - 2 * MX, h: 0.4, fontFace: F, fontSize: 14, color: TXT });
  s.addText("Classmethod Korea · 고객 소개 자료(시연 버전) · " + STATUS.asOf.replace(/-/g, "."), { x: MX, y: 6.55, w: W - 2 * MX, h: 0.3, fontFace: F, fontSize: 11, color: DIM });
  s.addText("이 자료의 화면은 시연용 샘플·가상 데이터이며, 구현 상태(시연 가능 · 구축 중 · 로드맵)를 슬라이드마다 표시합니다.", { x: MX, y: 6.9, w: W - 2 * MX, h: 0.3, fontFace: F, fontSize: 9.5, color: "6C8199" });
}

// ───────── 2. 문제 ─────────
{
  const s = slide("01 · 도입 이후의 과제", "도입은 끝이 아니라 운영의 시작입니다", "라이선스를 사고 계정을 열고 나면, 다음 질문들이 반복됩니다");
  cards(s, [
    { accent: ORANGE, tag: "반복", title: "같은 질문이 계속 들어옵니다", body: "플랜 차이, 시트 배정, 보안·감사 로그, 청구 같은 문의가 도입 담당자에게 되풀이됩니다." },
    { accent: ORANGE, tag: "분산", title: "답이 여기저기 흩어져 있습니다", body: "덱, 메일, 공식 문서에 답이 나뉘어 있고, 어느 것이 최신인지 알기 어렵습니다." },
    { accent: ORANGE, tag: "변경", title: "공식 문서가 바뀌어도 모릅니다", body: "단가·한도·기능 정책은 바뀝니다. 바뀐 줄 모르고 옛 답을 계속 쓰게 됩니다." },
    { accent: ORANGE, tag: "비용", title: "사용량을 감으로 봅니다", body: "시트 사용률, 부서별 비용, 모델별 비중을 한눈에 볼 곳이 마땅치 않습니다." },
  ], 2.1, 2.85);
  point(s, "고객사 안에서 이 질문에 막힘없이 답하고, 근거를 대고, 비용을 설명할 수 있게 만드는 것이 도입 이후 90일의 일입니다.", 5.35);
}

// ───────── 3. 해법 ─────────
{
  const s = slide("02 · 해법", "Claude 도입 네비게이터가 하는 일", "도입 후 90일 안에 고객사가 스스로 운영하고, 반복 업무의 AI 비용을 줄이는 것이 목표입니다");
  cards(s, [
    { accent: CYAN, tag: "V1", title: "확정된 지식", body: "당사가 검수한 답과 공식 문서 링크를 한 곳에. 답마다 출처와 기준일이 붙습니다." },
    { accent: GREEN, tag: "V2", title: "구축 프로그래밍", body: "고객사 업무에 맞는 지식·도구를 함께 만들어 넘깁니다. 만든 것은 고객사 자산으로 남습니다." },
    { accent: GOLD, tag: "V3", title: "AI 비용 통제", body: "사용량·시트·부서별 비용을 보고, 반복 업무는 모델 호출 대신 도구로 바꿔 토큰 비용을 줄입니다." },
    { accent: PURPLE, tag: "V4", title: "자립 운영", body: "관리자와 임직원이 담당자 없이도 답을 찾고, 새 질문은 검수를 거쳐 지식으로 쌓입니다." },
  ], 2.1, 2.85);
  point(s, "AI가 답을 만들더라도 게시는 사람이 승인합니다. 확인된 지식 위에서만 답하고, 근거 없는 답은 하지 않습니다.", 5.35);
}

// ───────── 4. 전체 흐름 ─────────
{
  const s = slide("03 · 전체 흐름", "자료가 지식이 되고, 지식이 답과 숫자로 돌아옵니다", "원본은 그대로 두고, 사람이 승인한 것만 지식이 됩니다");
  const bx = (x, y, w, h, t, b, c) => {
    s.addShape("roundRect", { x, y, w, h, fill: { color: CARD }, line: { color: c, width: 1.25 }, rectRadius: 0.08 });
    s.addText(t, { x: x + 0.15, y: y + 0.1, w: w - 0.3, h: 0.36, fontFace: F, fontSize: 13, bold: true, color: c });
    s.addText(NB(b), { x: x + 0.15, y: y + 0.5, w: w - 0.3, h: h - 0.6, fontFace: F, fontSize: 10.5, color: TXT, valign: "top", lineSpacingMultiple: 1.25 });
  };
  const arrow = (x, y) => s.addText("→", { x, y, w: 0.5, h: 0.5, fontFace: F, fontSize: 24, color: CYAN, align: "center", valign: "middle" });
  bx(MX, 2.2, 2.5, 1.9, "자료", "당사 답변서·가이드\n공식 문서(Anthropic)\n고객사 질문", DIM);
  arrow(MX + 2.5, 2.9);
  bx(MX + 3.0, 2.2, 2.5, 1.9, "후보 정리", "질문·답으로 쪼개고\n고객·담당자 정보는 가림\n시효 정보는 표시", ORANGE);
  arrow(MX + 5.5, 2.9);
  bx(MX + 6.0, 2.2, 2.5, 1.9, "사람이 승인", "마스킹 확인·시효 확인\n통과해야 게시\n승인은 사람만", GREEN);
  arrow(MX + 8.5, 2.9);
  bx(MX + 9.0, 2.2, 2.4, 1.9, "확정된 지식", "출처·기준일·등급\n공식 문서 변경 감시", CYAN);
  s.addText("↓ 지식에서 나가는 것", { x: MX, y: 4.3, w: 4, h: 0.3, fontFace: F, fontSize: 11, bold: true, color: DIM });
  bx(MX, 4.7, 3.6, 1.35, "문의창구", "출처가 붙은 답", CYAN);
  bx(MX + 3.9, 4.7, 3.6, 1.35, "지식 자산 현황", "얼마나 쌓였고 어디가 비었는지", GREEN);
  bx(MX + 7.8, 4.7, 3.6, 1.35, "사용량·시트 대시보드", "사용량·비용·채택 현황", GOLD);
  note(s, "고객 데이터는 마스킹을 거친 뒤에만 지식이 되며, 원본 자료는 수정하지 않습니다.", H - 0.62);
}

// ───────── 5. 문의창구 ─────────
{
  const s = slide("04 · 문의창구", "답마다 출처와 기준일, 신뢰 등급이 붙습니다", null, ["demo"]);
  const sz = shot(s, "ask_cleared.png", MX, 1.95, 7.6, 4.3, "화면: 운영자 콘솔 · 시연용 샘플 데이터");
  const x = MX + 7.95;
  s.addText("무엇이 보이나요", { x, y: 1.95, w: 4.1, h: 0.32, fontFace: F, fontSize: 13, bold: true, color: CYAN });
  s.addText(NB([
    "• 답 아래에 출처 FAQ와 공식 문서 링크",
    "• 답변 등급: A 공식 근거 / B 당사 검수 / C 운영자 작성",
    "• \"2026-09-27 기준 정보, 공식 문서 확인 2026-10-17\"처럼 두 날짜를 함께 표시",
    "• 질문자의 플랜과 답의 적용 플랜이 다르면 안내",
    "• 근거가 없으면 지어내지 않고 담당자에게 넘김",
  ].join("\n")), { x, y: 2.35, w: 4.1, h: 2.9, fontFace: F, fontSize: 11.5, color: TXT, valign: "top", lineSpacingMultiple: 1.35 });
  badge(s, "building", x, 5.35, 1.55);
  s.addText(NB(item("ai-answer").name + ": " + item("ai-answer").note), { x: x + 1.65, y: 5.3, w: 2.5, h: 0.62, fontFace: F, fontSize: 9, color: DIM, valign: "middle" });
  note(s, "표시된 FAQ와 문구는 시연용 샘플입니다. 실제 서비스에서는 당사가 검수한 답변으로 채워집니다.");
}

// ───────── 6. 공식 문서 변경 감시 ─────────
{
  const s = slide("05 · 믿을 수 있는 이유 ①", "공식 문서가 바뀌면 인용한 답을 다시 확인합니다", "감시 대상: 현재 인용 중인 Anthropic 공식 문서 25건(기준선 수집 완료). 새로 생긴 관련 문서는 후보로 알려 줍니다", ["demo"]);
  const sz = shot(s, "reconfirm.png", MX + 0.9, 1.95, W - 2 * MX - 1.8, 3.1, "화면: 검수 큐 \"재확인\" 탭 · 시연용 샘플 문서");
  const steps = [
    ["인용 중인 공식 문서를 매일 확인", CYAN],
    ["본문이 바뀌면 변경된 줄과 숫자를 표시", CYAN],
    ["그 문서를 인용한 답에 \"재확인 필요\"", ORANGE],
    ["담당자가 \"영향 없음\" 또는 \"답 수정\"", GREEN],
  ];
  const n = steps.length, G = 0.2, CW = (W - 2 * MX - G * (n - 1)) / n, y = 5.4;
  steps.forEach(([t, c], i) => {
    const x = MX + i * (CW + G);
    s.addShape("rect", { x, y, w: CW, h: 0.78, fill: { color: CARD }, line: { color: LINE, width: 0.75 } });
    s.addShape("rect", { x, y, w: 0.06, h: 0.78, fill: { color: c } });
    s.addText(String(i + 1), { x: x + 0.15, y, w: 0.35, h: 0.78, fontFace: "Consolas", fontSize: 18, bold: true, color: c, valign: "middle" });
    s.addText(NB(t), { x: x + 0.55, y, w: CW - 0.65, h: 0.78, fontFace: F, fontSize: 11, color: WHITE, valign: "middle" });
  });
  point(s, "자동으로 고치지 않습니다. 확인 전에는 A 등급이 B로 낮아지고 답변에 \"재확인 중\"이 표시되며, 고친 답은 덮어쓰지 않고 새 판으로 이전 판과 연결합니다.", 6.3);
}

// ───────── 7. 사람이 승인 ─────────
{
  const s = slide("06 · 믿을 수 있는 이유 ②", "고객 정보는 가리고, 게시는 사람이 승인합니다", "AI는 후보를 만들 뿐, 지식으로 올리는 것은 사람의 몫입니다", ["demo"]);
  cards(s, [
    { accent: DIM, tag: "원본", title: "수정하지 않습니다", body: "등록한 자료는 읽기 전용으로 보관하고, 모든 지식에 원본 파일·페이지 출처를 남깁니다.", fs: 11 },
    { accent: ORANGE, tag: "후보", title: "가리고 표시합니다", body: "고객사명·담당자·이메일·전화 후보를 찾아 가립니다. 단가·한도 같은 시효 정보는 기준일을 요구합니다.", fs: 11 },
    { accent: GREEN, tag: "승인", title: "사람만 올립니다", body: "마스킹 확인과 시효 확인을 거쳐야 게시됩니다. 시스템 계정은 게시할 수 없도록 데이터베이스가 막습니다.", fs: 11 },
    { accent: CYAN, tag: "운영", title: "쌓이는 것을 봅니다", body: "커버리지·출처 등급·미해결 질문을 지표로 보고, 비어 있는 곳부터 채웁니다.", fs: 11 },
  ], 2.1, 2.7);
  point(s, "승인 조건은 문서의 약속이 아니라 코드로 막혀 있고, 조건마다 자동 테스트가 있습니다.", 5.2);
  note(s, "화면 시연은 운영자 콘솔에서 진행합니다. 고객 관리자·임직원용 화면은 로드맵 항목입니다.");
}

// ───────── 8. 사용량 대시보드 ─────────
{
  const s = slide("07 · 사용량·시트", "시트 사용률과 부서별 비용을 한 화면에서", null, ["synthetic", "building"]);
  shot(s, "usage_top.png", MX, 1.95, 7.35, 2.9, "화면: 사용량·시트 대시보드 · 가상 데이터 (실제 고객 데이터 아님)");
  shot(s, "usage_groups.png", MX, 5.0, 7.35, 1.35);
  const x = MX + 7.7;
  s.addText("보여 주는 것", { x, y: 1.95, w: 4.2, h: 0.32, fontFace: F, fontSize: 13, bold: true, color: CYAN });
  s.addText(NB([
    "• 시트 사용률과 미사용 시트",
    "• 일별 활성 사용자·비용 추이",
    "• 월별 비용·토큰, 부서(그룹)별·모델별 비중",
    "• 상위 지출자(이메일은 가려서 표시)",
    "• 프로젝트·Skill·커넥터 채택 현황",
  ].join("\n")), { x, y: 2.35, w: 4.2, h: 1.9, fontFace: F, fontSize: 11.5, color: TXT, valign: "top", lineSpacingMultiple: 1.35 });
  s.addShape("rect", { x, y: 4.35, w: 4.2, h: 2.0, fill: { color: CARD }, line: { color: ORANGE, width: 1 } });
  s.addText("정직하게 알려 드릴 것", { x: x + 0.2, y: 4.42, w: 3.8, h: 0.3, fontFace: F, fontSize: 11, bold: true, color: ORANGE });
  s.addText(NB([
    "• 이 화면은 가상 데이터입니다. 실제 조직 연동은 첫 온보딩에서 검증합니다.",
    "• 수정될 수 있는 값은 \"잠정\"으로 표시합니다(비용은 월 마감 후 약 7일까지 수정).",
    "• Bedrock 경유 Claude Code 사용은 이 데이터에 잡히지 않습니다.",
  ].join("\n")), { x: x + 0.2, y: 4.75, w: 3.85, h: 1.55, fontFace: F, fontSize: 9.5, color: TXT, valign: "top", lineSpacingMultiple: 1.25 });
  note(s, "연동 방식: 고객사 Primary owner가 발급한 읽기 전용(read:analytics) 키. 키는 화면에 다시 보이지 않고, 개인 이메일·이름은 보존 기간 뒤 삭제됩니다.");
}

// ───────── 9. 상태 표 ─────────
{
  // 08 · 활용 방법별 기대 효과 — 보장이 아니라 "어떻게 쓰느냐"에 따른 기대. 숫자는 목표·추정이며 파일럿에서 함께 측정 (PRD §2-2, P5)
  const s = slide("08 · 기대 효과", "어떻게 쓰느냐에 따라 달라지는 기대 효과", "유료 옵션으로 제공합니다(라이선스와 별도 구독). 효과를 보장하지 않고, 활용 방법별 기대 효과와 그것을 재는 지표를 함께 드립니다.", ["demo"]);
  const rows = [
    ["사내 질문을 확정 FAQ·문의창구가 먼저 답하게", "담당자에게 가는 반복 문의가 줄고, 임직원은 출처 있는 답을 바로 받습니다", "미해결 비율 · 답변 제공률 · 담당자 확인 대기 건수", "목표 담당자 문의 50% 감소 — 설계 목표", GREEN],
    ["같은 질문은 재사용(캐시·직반환)", "AI를 다시 부르지 않아 질문당 비용이 0에 가깝고 답이 일관됩니다", "직반환·캐시 비율 · 월 AI 비용", "비율은 파일럿 실측", GREEN],
    ["반복 정형 업무를 앱·Skill로 전환", "실행 때마다 AI를 부르지 않아 토큰이 쌓이지 않고 산출물이 표준화됩니다", "전환 전후 월 토큰·비용 비교", "전환 가능한 업무 비중에 따라 다름", GOLD],
    ["공식 문서 변경을 자동 추적", "단가·한도·기능 변경을 놓쳐 생기는 오안내가 줄고, 바뀐 것만 확인합니다", "재확인 처리 건수·소요일 · 시효 초과 0건", "변경 빈도에 비례", CYAN],
    ["사용량·시트를 대시보드로", "미사용 시트와 부서별 편차가 보여 갱신·재배분 판단이 빨라집니다", "시트 사용률 · 미사용 시트 · 부서별 비용", "실키 연동 전 가상 데이터 시연", CYAN],
  ];
  const Y = 1.95, RH = 0.72, cols = [3.2, 3.9, 3.0, 1.78];
  const X = [MX, MX + cols[0], MX + cols[0] + cols[1], MX + cols[0] + cols[1] + cols[2]];
  ["활용 방법", "기대 효과", "재는 지표 (제품이 자동 집계)", "수치의 성격"].forEach((h, i) => s.addText(h, { x: X[i] + 0.12, y: Y, w: cols[i] - 0.24, h: 0.3, fontFace: F, fontSize: 10, bold: true, color: CYAN }));
  s.addShape("rect", { x: MX, y: Y + 0.32, w: W - 2 * MX, h: 0.01, fill: { color: LINE } });
  rows.forEach((r, k) => {
    const y = Y + 0.4 + k * RH;
    s.addShape("rect", { x: MX, y, w: W - 2 * MX, h: RH - 0.08, fill: { color: k % 2 ? "0D1727" : CARD }, line: { color: LINE, width: 0.5 } });
    s.addShape("rect", { x: MX, y, w: 0.06, h: RH - 0.08, fill: { color: r[4] } });
    s.addText(NB(r[0]), { x: X[0] + 0.14, y, w: cols[0] - 0.26, h: RH - 0.08, fontFace: F, fontSize: 10.5, bold: true, color: WHITE, valign: "middle" });
    s.addText(NB(r[1]), { x: X[1] + 0.12, y, w: cols[1] - 0.24, h: RH - 0.08, fontFace: F, fontSize: 9.5, color: TXT, valign: "middle", lineSpacingMultiple: 1.15 });
    s.addText(NB(r[2]), { x: X[2] + 0.12, y, w: cols[2] - 0.24, h: RH - 0.08, fontFace: F, fontSize: 9.5, color: TXT, valign: "middle", lineSpacingMultiple: 1.15 });
    s.addText(NB(r[3]), { x: X[3] + 0.12, y, w: cols[3] - 0.24, h: RH - 0.08, fontFace: F, fontSize: 9, color: GOLD, valign: "middle", lineSpacingMultiple: 1.15 });
  });
  point(s, "숫자는 모두 목표 또는 추정입니다. 파일럿에서 제품이 같은 지표를 자동으로 재고, 실측값이 나온 뒤에만 실적으로 말씀드립니다.", 6.05);
}

{
  const s = slide("09 · 제공 범위", "지금 보여 드릴 수 있는 것과 앞으로 만들 것", "기준일 " + STATUS.asOf.replace(/-/g, ".") + " · 상태는 구현이 바뀔 때마다 갱신합니다");
  const order = ["demo", "building", "roadmap"];
  const rows = [[
    { text: "상태", options: { fontFace: F, fontSize: 10.5, bold: true, color: CYAN, fill: { color: DEEP } } },
    { text: "기능", options: { fontFace: F, fontSize: 10.5, bold: true, color: CYAN, fill: { color: DEEP } } },
    { text: "비고", options: { fontFace: F, fontSize: 10.5, bold: true, color: CYAN, fill: { color: DEEP } } },
  ]];
  const sorted = [...STATUS.items].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state));
  sorted.forEach((it, i) => {
    const st = STATE[it.synthetic ? "synthetic" : it.state];
    const fill = { color: i % 2 ? "0D1727" : CARD };
    rows.push([
      { text: st.label, options: { fontFace: F, fontSize: 10, bold: true, color: st.color, fill } },
      { text: NB(it.name), options: { fontFace: F, fontSize: 10, color: WHITE, fill } },
      { text: NB(it.note || ""), options: { fontFace: F, fontSize: 9, color: TXT, fill } },
    ]);
  });
  s.addTable(rows, { x: MX, y: 1.9, w: W - 2 * MX, colW: [1.7, 4.4, 5.78], rowH: 0.3, border: { type: "solid", color: LINE, pt: 0.75 }, valign: "middle" });
  note(s, "\"시연 가능\"은 운영자 콘솔 기준입니다. 고객 관리자·임직원 화면과 로그인은 로드맵 항목입니다.");
}

// ───────── 10. 다음 단계 ─────────
{
  const s = slide("10 · 다음 단계", "파일럿으로 시작하는 방법", "작게 시작해서, 고객사 질문으로 지식을 채워 갑니다");
  cards(s, [
    { accent: CYAN, tag: "1", title: "도입 현황 확인", body: "사용 중인 플랜·시트 규모, 자주 받는 질문, 이미 가진 자료를 함께 정리합니다.", fs: 11.5 },
    { accent: GREEN, tag: "2", title: "파일럿 범위 정하기", body: "먼저 채울 질문 영역과 대상(관리자·임직원)을 정하고, 마스킹 대상을 확정합니다.", fs: 11.5 },
    { accent: GOLD, tag: "3", title: "지식 채우고 연결", body: "질문을 검수해 지식으로 쌓고, 사용량 연동은 첫 온보딩에서 실제 키로 검증합니다.", fs: 11.5 },
  ], 2.1, 2.3);
  s.addShape("rect", { x: MX, y: 4.65, w: W - 2 * MX, h: 1.3, fill: { color: CARD }, line: { color: LINE, width: 0.75 } });
  s.addText(NB([
    "• 서비스는 Claude Enterprise 라이선스와 별도 구독이며, 도입 후 제공합니다. 금액은 별도 견적으로 안내드립니다.",
    "• 계정은 AWS Japan 본사를 통해 발급·운영하며, 서비스 배포 위치는 계약 시 지정합니다.",
    "• 고객 자료는 마스킹을 거쳐 지식이 되고, 승인 이력은 감사 기록으로 남습니다.",
  ].join("\n")), { x: MX + 0.25, y: 4.72, w: W - 2 * MX - 0.5, h: 1.18, fontFace: F, fontSize: 11, color: TXT, valign: "middle", lineSpacingMultiple: 1.3 });
  s.addText("문의: Classmethod Korea · Claude Enterprise 도입 담당", { x: MX, y: 6.2, w: W - 2 * MX, h: 0.3, fontFace: F, fontSize: 11.5, color: CYAN, bold: true });
}

const out = path.join(__dirname, `Claude_도입네비게이터_소개_${STATUS.asOf.replace(/-/g, ".")}.pptx`);
pptx.writeFile({ fileName: out }).then(() => console.log("saved", out));
