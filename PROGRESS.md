# PROGRESS — claude-nav
Last updated: 2026-10-25
> 태스크 추적 전용. 컨텍스트·결정은 MEMORY.md에 기록.

## 완료
- [x] Phase -1: 스킬 등록
- [x] Phase 0: 컨텍스트 수집 (.claude/ctx.json 저장) — 사용자 지시로 권장안 자동 선택
- [x] Phase 1: Harness 구축 (CLAUDE.md · settings.local.json · memory · session.log)
- [x] Phase 3: 문서 구조화 (docs/PRD.md 포함)
- [x] 시드 콘텐츠 인벤토리 (docs/CONTENT_INVENTORY.md)
- [x] Phase 2: GitHub 저장소 — https://github.com/shinbuheon-prog/claude-nav (private), main 푸시 완료
- [x] Phase 4: 최종 검증 — 하네스 파일 gitignore 확인, 추적 파일 21개

- [x] 2026-10-16 차용: 사례집 P1~P6 → CLAUDE.md, grilling → `.claude/skills/grill-spec`, 일본어 원본 5건 → CONTENT_INVENTORY D
- [x] 2026-10-16 PRD §9-1 해소: Claude Enterprise Analytics API 공식 제공 확인 → F3 v1 API 연동 + CSV 폴백
- [x] 2026-10-16 로컬 게이트 `.githooks/pre-commit` (고객사명·CSV·시크릿 차단, 동작 검증 완료)
- [x] 2026-10-16 Next.js 16 스캐폴딩, Prisma 스키마 초안(`prisma/schema.prisma`), RLS 초안(`prisma/sql/rls.sql`), `.env.example`

- [x] 2026-10-16 전체 흐름 설계안 덱 14장 (`docs/deck/`, Cortex 도식 4종 벤치마크). Prisma 6.19 고정, 스키마 검증 통과, lint 통과

- [x] 2026-10-16 자산 전수 조사(영업 폴더 248+159+68 · GitHub 9 · 다운로드 60여 건 · LilysAI 36건) → docs/GOALS.md(Goal·목적·목표 9·가치 4축·수익 3층·역산 표), PRD F7~F10 추가, CONTENT_INVENTORY E~G

- [x] 2026-10-16 v0 착수: grill-spec 라운드 1·2(결정 19건 → PRD F6), Docker pgvector(포트 15432 — 55432는 Hyper-V 예약 범위라 실패), 마이그레이션·RLS·published 가드 트리거 적용(양방향 검증), F6 파이프라인 구현(파서·분해·마스킹·시효·검수 큐·Gold FAQ), 76문항 46행 들여오기 → 1건 승인까지 브라우저로 확인

- [x] 2026-10-16 F1 문의창구 v0: grill-spec 라운드 1·2(F1-20~37 → PRD), 공식 근거 인덱스 25건 등록, 캐시→후보 20→직반환(≥0.6)→Sonnet 생성→인용 검증 흐름, 문의 테스트 화면(출처·시효·디버그·사람 판정), 미해결 질문 탭(답 작성→Silver·기존 FAQ 연결·폐기), Vitest 11건 통과. 브라우저 검증: 직반환·판정 저장·미해결→검수 큐 이동 확인. Sonnet 생성 경로는 크레딧 충전 후 미검증

- [x] 2026-10-17 pipeline.ts를 역할별 3모듈(ingest·review·inquiry)과 순수 게이트(review/gates.ts)로 분리. 게이트 단위 테스트 20건, DB 통합 테스트 7건(`npm run test:db`), 게이트 5곳 변이 테스트로 검출력 확인. 부수 수정: 빌드가 DB 페이지를 정적으로 굳히던 문제(force-dynamic 복원), 마스킹 사전 캐시 키, 승인 게이트에 날짜 형식·빈 질문/답 검사 추가

- [x] 2026-10-17 76문항 승인 준비: 원본 판정 복원(meta.verdict 누락 발견), 일괄 승인 규칙 보강(🏢·📐·메모·미확정 문구·낮은 신뢰도 제외; 기존 규칙이면 8건이 잘못 게시될 뻔함), 내부 작업 문서 표기 정제 27건(원문 보존), 검수 큐 묶음 탭(일괄 26 · 개별 10 · 보류 10), 자산 화면 일괄 승인 건수 표시. 단위 54건·DB 7건 통과. **승인 클릭은 사람 몫이라 하지 않음**

- [x] 2026-10-17 설계 공백 점검(docs/DESIGN_REVIEW_2026-10-17.md): 보강 후보 12건, 빌려 쓸 형식, 인접 솔루션. 제안 단계이며 PRD 미반영. 다음: A 묶음(#1~#4) grill-spec 라운드, #9 사실 확인 2건

- [x] 2026-10-17 A 묶음(#1~#4) 구현: grill-spec 라운드 1·2 결정 26건(RV-38~63) PRD 반영. 마이그레이션 1회(열 9·테이블 6), **#2** 문서 유형·대상·적용 플랜(제안→승인 화면 확정, 미지정은 일괄 승인 제외, 질문자 플랜은 정렬·안내에만 반영), **#1** 공식 문서 감시(25건 기준선 수집 완료·R-19 현행 약관 추가·R-18 고정, 재확인 탭·해소·개정 후보, llms.txt 신규 후보 84건), **#3** 등급 A/B/C·신선도 3단계·충돌 처리·답변 안내(두 날짜·재확인·플랜·C 단독), **#4** `/insights` 지표 8종·일별 스냅샷. 단위 114건·DB 16건 통과. 부수 변경: 일괄 승인 대상이 26 → 8건으로 줄어듦(적용 플랜 미지정 34건이 개별 확인으로 이동, 자산 화면 "지정" 버튼으로 플랜을 정하면 복귀)

- [x] 2026-10-17 F3 사용량 대시보드 구현(실키 없이): grill-spec 라운드 1·2 결정 17건(F3-65~81) PRD 반영. 마이그레이션(테이블 6·열 8), Analytics 클라이언트(페이지네이션·429/5xx 재시도·분당 30회·금액 BigInt 파싱), 수집기 4섹션(활동·비용/토큰·사용자별 월 합산·채택)과 CLI, 키 등록(검증 후 저장, DB엔 끝 4자리), 모의 서버, 시연 시드, `/usage` 화면(시트·월별·부서·모델·상위 지출자·채택, 잠정 표시). 단위 134건·DB 26건 통과, 브라우저로 시연 데이터 렌더링·그룹 이름 저장 확인 후 시드 삭제. **실키 미검증**(CSV 폴백은 샘플 파일 수령 후)

- [x] 2026-10-17 고객 데모 자료(DM-80~86, `docs/DEMO.md`): 고객 소개 덱 10장(pptx+pdf, 슬라이드마다 시연 가능·구축 중·로드맵 표시, 상태는 `docs/demo/status.json`이 단일 원천), 15분 시연 스크립트와 예상 질문, 화면 자동 캡처(`npm run demo:capture`: 가상 데이터·샘플 시나리오를 넣고 찍은 뒤 지움, 고객 정보가 섞일 수 있는 화면 제외·내부 결정 번호 제거), 샘플 시나리오 시드(`npm run seed:docs-demo`). 시연 준비 중 **버그 1건 발견·수정**: 재확인을 해소해도 24시간 캐시가 옛 등급·안내를 돌려주던 문제(출처 상태가 바뀌면 캐시를 쓰지 않도록, DB 테스트 추가). 단위 134·DB 27건 통과

- [x] 2026-10-17 유료 배포·운영 사전 점검과 아키텍처 확정: `docs/PRODUCTION_READINESS.md`(구현 난점 17·운영 위험 13·사업/법무 위험 8, 게이트 G1~G12), grill-spec 라운드 Q87~Q98 채택, ADR 12건(`docs/adr/`), `ARCHITECTURE`·`DEPLOY`·`DB`·`AUTH`·`API`·`TEST`·`BILLING` 재작성, `RUNBOOK`(10종 뼈대)·`SECURITY`(초안) 신설, `ROADMAP`에 기반 공사 B0~B8 삽입, PRD §5·§7·§9 정합, `CLAUDE.md`에 운영 규칙 5개 추가. **핵심 발견**: 현재 코드는 무인증·격리 꺼짐(`cm_operator` 고정 연결)·로컬 파일/Python 의존·로그 0건이라 서버 배포 불가. 다음 구현 작업 = **B1 테넌트 컨텍스트**(G3). 열린 항목: DN-1 법무 검토 경로, DN-2 부 담당자, DN-3 스테이징 AWS 계정·리전, DN-4 Bedrock 접근 권한

- [x] 2026-10-18 **B1 테넌트 컨텍스트 완료(게이트 G3)**: `src/lib/tenancy`(`db`·`runAs`·`defineAction`·`definePage`, 컨텍스트 없으면 오류), 마이그레이션 `b1_tenancy`(26개 테이블 전부 RLS FORCE·정책 104개·판정 함수·`guard_publish`, `usage_rows`·`qa_candidates`·`content_reconfirm`에 `tenant_id`, 세션 테넌트를 기본값으로), 앱 DB 역할 `claude_nav_app`(RLS 비우회·비소유자, `prisma/sql/roles.sql`)과 `npm run db:migrate`(소유자 역할), 호출부 전체 이전(액션 22개·페이지 8개·라이브러리·스크립트), 원시 클라이언트 import ESLint 금지, **자동 교차 테넌트 테스트 17건**(변이 테스트로 검출력 확인), 빈 DB 마이그레이션 드라이런 통과. 부수 변경: `npm run verify` 한 줄 게이트(운영 의존성 audit 0건 — `shadcn`을 devDependencies로 이동, 개발 의존성 high 12건은 보고만), 개발 스크립트 4개를 tsx로 전환, 린트가 `.claude/**` 복사본을 훑던 문제 제외, 재확인 해소 후 캐시 수정. **단위 138·DB 44건 통과.** 남은 갭: `requestContext()`가 아직 세션 없이 운영자를 반환(B2에서 교체, G1) — 그 전에는 서버 배포 금지. 다음: **B2 인증 계층**

- [x] 2026-10-23 사이오닉 STORM 파트너 PoC 분석 → 고도화 방향성 설계(`docs/STORM_DIRECTION.md`): STORM이 주는 것/당사 고유/겹치는 것 대조, 선택지 A·B·C 중 C(답변 엔진 추상화 + 2트랙) 권장, 불변 조건(Gold 주인은 당사 DB·인용 검증은 당사·폴백 없음·DPA 뒤 테넌트별 허용), 미팅 확인 10항목, 결정 질문 Q99~Q107, 작업 S0~S4. ADR-013 제안 작성. 코드 변경 없음, PoC 로그인 안 함

- [x] 2026-10-25 F11 고객사 운영 컨텍스트 v1(용어·규칙, ADR-015 · Q132~Q145): 마이그레이션 `f11_tenant_context`(분류 B), `src/lib/tenant/context.ts`(게이트·CRUD·선정·블록·용어 토큰), `ask`/own 엔진에 `contextBlock`·`extraTokens` 배선, `/app/admin` 카드·답변 "사내 규칙·용어" 카드, 단위 29·DB 4건, 브라우저 확인(골든 테넌트에서 규칙 저장 → SSO 질문에 카드). 미커밋. 남은 것: 결정·담당자 UI, 골든 용어 픽스처, F12 내보내기·MCP

## 메모
- **GitHub Actions는 2026-11-01까지 한도 초과로 실행 불가.** 그때까지 CI 대신 로컬 훅 + `npm run lint && npm run build`를 커밋 전에 직접 돌린다. 11월 1일 이후 ci.yml 첫 실행 결과를 확인할 것.

- [x] 2026-10-16 grill-me·grilling 설치(mattpocock/skills, skills-lock.json 기록). grill-with-docs·domain-modeling은 보류 — F2 착수 전에 용어집·ADR 세션용으로 재논의 (PRD의 "승격"·"자산" 용어 충돌이 근거)

## 대기 중
- [x] 2026-10-18 B2 인증 계층: `src/lib/auth/`(dev·Cognito 어댑터, requireSession, defineAction·definePage), Server Action 24개·페이지 9개 게이트와 역할 표, 로그인·로그아웃·헤더 사용자 표시·403 화면, 로컬 경로 입력 개발 전용화, 테스트 28건(소스 스캔·변이 확인), 브라우저로 로그인→403→로그아웃 확인, 캡처 스크립트 로그인 적용. 부수: 빈 `AUTH_PROVIDER=`를 미설정으로 처리, vitest `@` 별칭
- [x] 2026-10-18 B3 작업 큐: `jobs` 테이블(RLS 분류 B, 마이그레이션 b3_jobs)·`src/lib/jobs/`(큐·작업자·핸들러 3종)·`npm run worker`·`jobs:schedule`, 문서 확인·사용량 수집·AI 분해를 작업으로 이전(화면은 등록 + "최근 작업" 자동 갱신), `docs:check`·`analytics:collect` CLI는 등록+즉시 처리로 유지, 테스트 단위 6·DB 12(SKIP LOCKED 변이 확인), DB 테스트는 파일 병렬 실행 금지(교착). 브라우저로 등록→대기→작업자 처리→완료 확인. 발견: 페이지 아래 서버 컴포넌트는 runAs 밖 → 읽기는 페이지 함수에서
- [x] 2026-10-18 B4 AI 제공자·계량: `src/lib/ai/`(types·provider·run·meter·pricing, providers 3종), 모든 호출이 `callStructured` 경유, `ai_usage_daily`·`model_prices`·`tenant_entitlements`(마이그레이션 b4_ai_metering), 전체 하루·테넌트 월 한도(소프트)와 80%·100% 이벤트, 한도 도달은 "확인 필요"로 처리, 전역 파일 장부 제거, 홈 AI 카드 개편. Bedrock 어댑터는 계약 테스트만(DN-4). 테스트 단위 15·DB 9(변이 확인). 부수: `@types/node`를 24로(vitest 피어 충돌), `overrides`로 deepmerge-ts 8(신규 high 권고 — prisma CLI 경유, 프로덕션 audit 0 유지)
- [x] 2026-10-18 B5 저장소·비밀·마스킹 사전: `src/lib/storage`(local·s3·memory)·`src/lib/secrets`(file·aws·memory)·`src/lib/mask`(DB 사전, `/masking` 화면, 마이그레이션 b5_mask_entities), 업로드→저장소→`ingest.parse` 작업(`registerUpload`·`parseAsset`), Analytics 키를 비밀 저장소로, 파이썬 임시 파일은 os.tmpdir, 운영에서 local·file 어댑터 거부, 검수 화면의 빈 사전 경고. 개발 DB에 예전 사전 파일 40건을 옮김(이름 미출력). 테스트 단위 15·DB 16(키 소유 영역 변이 확인). 브라우저로 사전 추가·퇴역, 업로드→대기→작업자 파싱→완료 확인
- [x] 2026-10-18 B6 관측성·보존: `src/lib/log.ts`(허용 필드 로거, 요청·작업 id, console 금지), `/healthz`·`/readyz`, `src/lib/alerts`(발신함·log/ses 어댑터·P1 AI 일 상한·일일 요약), `src/lib/retention`(주 1회 소거), `src/lib/offboarding` + `/offboarding`(내보내기·수령 확인·유예·사람 승인 삭제·증빙, DB 트리거 `guard_delete_approval`), 공식 문서 허용 도메인·리다이렉트 강제, 저장소 `list`·`deletePrefix`. 마이그레이션 b6_alerts_offboarding(33개 테이블). 테스트 단위 26·DB 11(변이 확인). 브라우저로 healthz·readyz·오프보딩 화면·구조화 로그 확인
- [x] 2026-10-18 B7(AWS 없이 되는 부분): `Dockerfile`(web 520MB·worker 1.0GB·migrate 580MB, 모두 비루트), `.dockerignore`, `next.config`(standalone·poweredByHeader 끔), tsx를 운영 의존성으로, `deploy/compose.verify.yml` + `npm run deploy:verify`(빈 DB 마이그레이션·역할 프로비저닝·운영 설정 기동, 29항목 통과 — 개발용 설정은 /readyz 503으로 거부), `npm run db:dryrun`(임시 DB 전체 적용·RLS 33테이블 132정책·드리프트 없음, 분류 표 변이 확인), `scripts/deploy/lib/migration-rules.mjs`(파괴적 변경 금지·`contract-approved` 예외), CI 파일 갱신(verify·images·scan, **Actions 정지로 미실행**). 테스트 단위 18. 부수: 문서·검증 스크립트의 정규식 이스케이프 오류(`\\b`가 백스페이스로 저장) 수정
- [x] 2026-10-23 S3 고객 화면: `/app`(문의창구·지표·바로 시작 칩·답변 기준 안내), `/app/faq`, `/app/admin`(확인 대기 질문 → 사내 FAQ 게시/폐기, 사내 FAQ 작성, 사용량 읽기), `src/lib/tenant/faq.ts`(게이트 + 트랜잭션, 트리거가 사람만 허용), `src/lib/i18n`(ko·ja 자리·t·포맷), 역할별 진입(로그인 → `/` 또는 `/app`, 403에 고객 화면 링크), 운영자 메뉴 "고객 화면", 사용량 위젯 공용화. 테스트: i18n 4, 사내 FAQ DB 5, 게이트 역할 표 갱신. 캡처 스크립트에 고객 화면 2장
- [x] 2026-10-23 전체 흐름 설계안 덱 v0.3 26장(`docs/deck/claude-nav_전체흐름_설계안_2026.10.23.pptx/.pdf`, 빌드 `make_design_deck_v03.js`): v0.2 21장에 문의창구 전체 흐름(확인 필요 → 사내 FAQ 닫힌 고리)·답변 엔진 2트랙(ADR-013)·고객 화면 S3 캡처·화면 지도와 권한·기능 명세 F1~F10 상태표·데이터 모델(33 테이블·RLS 분류)·기반 공사 B0~B8와 게이트 G1~G12·ECS 기술 구조·비동기 작업 9종과 운영 신호 추가, 현재 위치·로드맵을 10-23 기준으로 갱신. 덱 빌더 스킬 절차(소스 우선·batch 수정·PDF 렌더 QA 3회)로 검수
- [x] 2026-10-24 **S1 답변 엔진 추상화(ADR-013)**: grill-spec 라운드 1(Q108~Q118 권장안 채택, PRODUCTION_READINESS §4·PRD F1-38). `src/lib/answer/`(types·own·fake·registry·validate), `ask.ts`를 공통 파사드로(엔진 선택 → 캐시(키에 엔진) → search → 수화 `retrieveByIds` → 직반환 → generate → `groundSentences` → 저장), 마이그레이션 `s1_answer_engine`(`tenant_entitlements.value_text`, `inquiries.engine`), 운영자 `/tenants`(엔진·AI 월 상한, 감사), 일일 요약에 `engine_unavailable` 건수. 테스트: 단위 10건 + 계약 DB 12건(own·fake 동일 시나리오, storm 미구현 → engine_unavailable, 캐시 엔진별). 골든 하네스 `npm run golden`(가짜 FAQ 10문항, `docs/golden/`): 리팩터 전후 잠금 비교 **10/10 문항 단계·인용 동일**(p50 24→20ms). 다음: S2 STORM 어댑터는 미팅(10/26·27) 사실 확인 뒤
- [x] 2026-10-24 사이오닉 미팅(10/26·27) 준비: STORM_DIRECTION §5 질문지 10항목을 S1 인터페이스 기준(출처 문서 id·문장 단위 인용·지식 API·테넌트별 키·계량 메타)으로 재편 + 미팅 결과 기입표, 한 장 브리프 `docs/ref/storm_meeting_2026-10-26_brief.md`, PoC 테스트 기록 양식(`docs/ref/storm_poc_test_2026-10.md`)을 기입용으로 정리(§0 한눈에·골든 10문항 사전 기입·경계 사례·S2 관점 요약). S0-1·3·4 완료, **S0-2 PoC 직접 테스트는 사용자 몫**
- [x] 2026-10-25 **공식 문서 코퍼스 grill-spec 라운드 1(Q119~Q131 권장안 채택)** → PRD F1-39·§9-10, PRODUCTION_READINESS §4, ADR-014. **① 채택 흐름 구현**: `src/lib/docs/adopt.ts`(분류 제안 `classifyCandidate`, 코드 `S-###`, `adoptCandidates` 멱등·감사·`docs.check(only)` 작업), 자산 화면 후보 목록을 체크박스 일괄 채택으로(제안 72/84건 미리 선택, 더 보기), `adoptDocCandidatesAction`, 핸들러 `payload.only` 지원. 테스트 단위 5·DB 4. 브라우저 확인(84건·제안 72건 표시). **실제 채택은 사용자가 화면에서**(네트워크 수집 72건은 작업자 필요). 다음 ②
- [x] 2026-10-25 **ADR-014 ② 청크·인덱싱**: 마이그레이션 `c2_official_doc_chunks`(분류 C, tsv 생성 열·trigram GIN, `official_docs.indexed_hash/indexed_at/chunk_count`), `src/lib/docs/chunk.ts`(헤딩 경로·앵커·문단 분할·코드 블록/표 보존·짧은 꼬리 병합), `src/lib/docs/index.ts`(`indexPending` 멱등: content_hash≠indexed_hash만, 트랜잭션 교체), 작업 `docs.index`(docs.check가 기준선·변경 뒤 등록 + 일 1회 10분 뒤 안전망), 자산 화면 문서 표에 청크 수·인덱싱 대기 표시. 테스트 단위 9(chunk)·DB 4(index). 개발 DB 실문서 25건 전부 인덱싱: 청크 523개(문서당 2~60), 실패 0. 다음 ③ own 엔진 official Hit·등급 D
- [x] 2026-10-25 **ADR-014 ③ own 엔진 두 번째 소스·등급 D**: `Hit.kind`, `retrieveOfficial`/`retrieveOfficialByIds`(heading trigram·토큰·tsv rank, Candidate kind official·tier D·excerpt·url#anchor), own `search`가 Gold+공식 함께 반환, `ask.ts` kind별 수화·직반환 Gold만·컨텍스트 Gold 8+공식 4·D 캐시 무효(청크 교체), `trust.ts` 등급 D(C 아래)·`answerTier.onlyD`·안내 문구, 생성 프롬프트에 공식 발췌 형식, 운영자·고객 화면 출처에 발췌·원문 링크, i18n `result.tier.D`, insights 집계 D 포함, `.env.example`(OFFICIAL_EXCERPT_CHARS·OFFICIAL_CONTEXT_N). 테스트 단위 275 통과, DB `official.db.test` 4(검색·own D·fake official Hit·캐시 무효). 골든 잠금 10/10 동일(after3). 한계: 한국어 질문↔영문 청크는 어휘 검색이 약함 → ⑤ 골든 20문항 측정 뒤 임베딩(Q121). 다음 ④ Silver 자동 등록
- [x] 2026-10-25 **ADR-014 ④ Silver 자동 등록**: `src/lib/answer/autocandidate.ts`(decideRegister 순수 판정: 출처 없음·같은 정규화 질문 하루 1회·하루 상한 `AUTO_CANDIDATE_DAILY_CAP`=20; `registerOfficialCandidate`는 전역 시스템 컨텍스트로 공용 `qa_candidates`에 가상 자산 "공식 문서 자동 후보(문의창구)"·draftBy claude·meta.auto{inquiryId·cacheKey·tenantId·refs}·마스킹/시효 감지·감사 `inquiry.auto_candidate`), `ask.ts` 생성 경로에서 인용이 전부 official일 때 호출(실패해도 답변 유지), `resolveOfficialRefs`가 meta.auto.refs 코드를 승인 시 공식 근거 기본값으로, 검수 카드에 배지·근거 링크. 테스트 단위 3·DB 2(등록·중복·상한). 다음 ⑤ 골든 20문항
- [x] 2026-10-25 **ADR-014 ⑤ 골든 20문항 측정**: 하네스에 공식 문서 픽스처 3건(`official_fixtures.jsonl`, G-01~03, failCount 99로 수집 제외)·질문 10문항(공식 전용 한·영 짝 8 + Gold·공식 중복 2) 추가, 같은 종류 안의 검색 순위(recallRank)·재현율 @1/@5/@8·언어별 집계, 요약에 등급 분포. 실측: Gold @1 10/11 @5 11/11 · 공식(영어) @1 4/4 · **공식(한국어) @1 1/4, 미검출 3**(영문 약어가 있는 질문만 닿음) · Gold·공식 중복은 Gold 직반환. 잠금 G01~G10 10/10 동일. 판단 자료 `docs/golden/EMBEDDING_DECISION_2026-10-25.md` — 권장: A 한→영 검색어 사전 먼저, B 임베딩(Cohere multilingual, DN-4 뒤), C 번역은 안 함. **A 착수 여부는 사용자 결정**
- [x] 2026-10-25 **ADR-014 ⑤ A안 한→영 검색어 사전**: `src/lib/ask/glossary.ts`(60여 키, 공백 무시·긴 키 우선·조사 허용, `expandQueryTerms`/`expandQuestion`), `retrieveOfficial`·`retrieveOfficialByIds`가 사전 영문 검색어와 조사 붙은 약어의 라틴 부분을 토큰에 더하고, 전문검색 질의를 라틴 단어 OR(`websearch_to_tsquery`)로 전환(`latinOrQuery`). 단위 7(glossary)·DB official 6 통과. 재측정 step5a: 공식(한국어) @1 1→3, @5 1→4, 미검출 3→0 · 공식(영어) @5 4/4 · Gold 변화 없음 · 20/20 동일. 판단 자료 §6에 기록 — 합격 기준 충족, 임베딩(B)은 54문항 확장 뒤 DN-4와 함께 재측정
- [x] 2026-10-25 **타겟·역할·도입 시나리오 반영**: 공공기관 제안 자료(2026.10.15 세미나 기반)의 3단계 시나리오(업무 발굴·체험 → 실무 자동화 → 전사 AI 확산)와 「반복적인 AI 호출 대신 앱으로 전환」 원칙, 타겟 = AWS Marketplace 구독 Claude Enterprise 고객 중심(Bedrock 패키지는 2순위, 고객 구매 경로와 네비게이터 AI 호출 경로는 별개)을 PRD §2-1(단계 × 네비게이터 기능 × 역할 × 토큰 절약 장치 표)·§5 비용 원칙, GOALS V3, ARCHITECTURE §6에 기록. 설계안 덱 v0.4(27장, `make_design_deck_v04.js`)에 03장 「타겟·역할·도입 시나리오」 추가, 이후 장 번호 +1. 검토 중: 테넌트별 "AI 생성 끄기" 스위치(AI 호출 0 운영 모드)
- [x] 2026-10-25 **방향 정정 — 일반 잠재고객용 유료 옵션, 보장 대신 기대 효과**: PRD §2-1 판매 형태(민간 잠재고객 영업 덱의 유료 옵션, 라이선스와 별도 구독)·§2-2 활용 방법별 기대 효과 표(기대 효과·측정 지표·수치의 성격, 금지/허용 표현)·§5(AI 호출 0 보장 문구 제거), DEMO.md DM-87(보장 금지), SCRIPT.md 8장 안내. 고객 소개 덱 11장(`Claude_도입네비게이터_소개_2026.10.25`, 08장 「기대 효과」 추가, status asOf 10-25), 설계안 덱 v0.4 03장 문구를 "기대 효과·파일럿 실측"으로. "AI 생성 끄기" 스위치는 보류(불필요)
- [x] 2026-10-25 **일본 Cortex 사례 종합**(`docs/JP_CASES_SYNTHESIS.md`): 세미나 PDF·아키텍처 강연 녹취·한국어 영업 자료·공공기관 강연을 읽고 ① 이미 같은 구조인 것(3층·Gold 우선·lineage·supersede·Company Brain) ② 없는 것 → F11 고객사 운영 컨텍스트(결정·용어·담당자·규칙), F12 Gold 내보내기(Markdown+frontmatter)·MCP 연결(고객의 Claude 안에서 읽게 → 토큰 최소·AI 비용은 고객 시트), v2 채널 수집·근거 경로 뷰, 영업 덱 검토 질문·절차 ③ 유료 버전 정의 "Claude 도입·운영의 컨텍스트 층"(Cortex=개발 프로젝트와 병립). 결정 Q132~Q136은 PRD §9-11~13·ROADMAP에 등록, grill-spec 대기
- [ ] **기반 공사 B0~B8**(`docs/ROADMAP.md`, `docs/ARCHITECTURE.md` §8): ~~B0~B6 완료, B7 일부(이미지·CI·드라이런) 완료(2026-10-18)~~ (B2: Cognito 로그인 흐름은 DN-3 이후, B4~B6: Bedrock·S3·Secrets Manager·SES 어댑터 미검증, B7: CDK 스택·배포 파이프라인은 DN-3 이후) → B4 AI 제공자·계량 → B5 저장소·비밀 추상화 → B6 관측성·보존 → B7 IaC·파이프라인 → B8 운영 준비
- [ ] 사람이 정할 것: DN-1 법무 검토 경로, DN-2 부 담당자, DN-3 스테이징 AWS 계정·리전, DN-4 Bedrock 접근 권한
- [ ] **STORM 연동 고도화**(`docs/STORM_DIRECTION.md`, Q99~Q107 채택 2026-10-23): S3 고객 화면 → S1 엔진 추상화 → S2 어댑터(미팅 뒤). 미팅 10/26·27 전 PoC 직접 테스트 기록(`docs/ref/storm_poc_test_2026-10.md`)과 질문지 §5
- [ ] 작업 스케줄러 등록(QUICK_REF의 명령, 사용자 몫) — 등록 전에는 `npm run docs:check`를 수동 실행
- [ ] F3: 첫 실키 수집 때 검증할 것 — 400 오류 문구(최신 가능일 추출), `amount`·`list_amount` 의미, 사용자 응답에 활동 0 시트 보유자 포함 여부(미사용자 명단), 응답 필드 누락·형식 차이. 파일럿 고객사 Primary owner의 키 발급 필요
- [ ] F3: CSV 폴백(익명화 샘플 CSV 수령 후), 지출 한도 소진율(Spend Limits API), 기준선 대비 알림, 분석 수집 스케줄러 등록(QUICK_REF, 사용자 몫)
- [ ] 데모: 76문항 승인 후 실제 FAQ로 문의창구·지식 자산 현황 화면 교체(`demo:capture`에 `/insights` 복원), 크레딧 충전 후 AI 문장 생성 검증 → `status.json` 갱신, 고객 화면(로그인) 생긴 뒤 도입 실무자용 시연 시나리오(DM-80 ②)
- [ ] AI diff 요약(재확인 카드): 크레딧 충전 후
- [ ] 신규 공식 문서 후보(84건)의 "채택" 흐름 — 현재는 목록·무시만. 채택하려면 코드 부여·FAQ 연결 규칙이 필요(별도 라운드)
- [ ] PRD §9 보류 항목 7개 (2·3·4·5·6·7·8)
- [ ] 로컬 Postgres(pgvector) 띄우고 `prisma migrate dev` + rls.sql 적용
- [ ] v0 PoC: 시드 자산(CONTENT_INVENTORY A5 + 마스터 FAQ)으로 F6 분해 → F5 FAQ → F1 문의창구 최소형. 각 기능 착수 전 `grill-spec` 라운드
- [ ] F3 Analytics API 클라이언트 (엔드포인트 레퍼런스 확인 후)
