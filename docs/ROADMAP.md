# ROADMAP — claude-nav

## Purpose
세 단계로 나눠 간다. v0는 당사 내부에서 쓰며 자산화 파이프라인을 검증하고, v1에서 파일럿 고객 1곳에 유료로 열고, v2에서 API 연동과 SSO로 확장한다.

## Current State
- 2026-10-17: v0 기능(F6·F1·문서 감시·지식 자산 현황·F3 사용량)이 로컬 내부 콘솔로 구현됨. **서버 배포 불가 상태**(무인증·격리 꺼짐·로컬 파일 의존). 유료 배포 사전 점검과 아키텍처 결정은 [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md)·[adr/](adr/README.md).
- **v1의 선행 조건 = "기반 공사 B0~B8"**(아래). 기능 개발(F2·F4·F7~F10)은 B1~B3 이후에 착수한다.

## 기반 공사 (v1 전 필수, 순서 고정) — [ARCHITECTURE.md](ARCHITECTURE.md) §8
각 단계는 grill-spec 없이 ADR 결정대로 구현하고, 단계마다 테스트와 `PROGRESS.md` 갱신. AWS 없이 끝나는 단계는 B0~B6.
- [x] B0 `npm run verify`(lint·타입·단위·DB 통합·빌드·운영 의존성 audit) + 문서 정합성 (G8 일부) — 2026-10-18
- [x] **B1 테넌트 컨텍스트**(2026-10-18 완료): DB 역할 분리, `withTenant`, 전 호출부 이전, 린트 금지 규칙, 모든 테이블 `tenant_id`·정책 마이그레이션, 자동 교차 테넌트 테스트 (**G3, 최우선**)
- [x] **B2 인증 계층**(2026-10-18 완료, 코드 측): `requireSession`·`defineAction`/`definePage`, 공급자 어댑터(dev 동작·Cognito 토큰 검증), 모든 action·page 게이트와 소스 스캔·역할 표 테스트, 로컬 경로 입력 개발 전용화 (G1·G2). **Cognito 로그인 흐름·MFA·초대는 B7(DN-3) 이후**
- [x] **B3 작업 큐**(2026-10-18 완료): `jobs` 테이블·큐·작업자·일 1회 스케줄 진입점, 문서 확인·Analytics 수집·AI 분해를 작업으로 이전, 화면의 "최근 작업". 파싱(`ingest.parse`)은 B5로 이월 (G4 일부)
- [x] **B4 AI 제공자 인터페이스 + 계량**(2026-10-18 완료): `callStructured` 단일 진입점, 어댑터(anthropic·bedrock·fake), `ai_usage_daily`·`model_prices`·`tenant_entitlements`, 전체·테넌트 월 한도와 80%·100% 이벤트, 전역 파일 장부 폐기. **Bedrock 어댑터는 접근 권한 확보 후 실검증(DN-4)** (G9)
- [x] **B5 저장소·비밀·마스킹 사전 추상화**(2026-10-18 완료): `ObjectStore`(local·s3·memory)·`SecretStore`(file·aws·memory)·`mask_entities`(DB, `/masking`), `ingest.parse` 작업, 운영에서 로컬 어댑터 거부, 로컬 디스크 상태 금지 스캔 테스트. **S3·Secrets Manager 어댑터는 AWS 계정 확보 후 실검증** (G4·G5 코드 측)
- [x] **B6 관측성·보존**(2026-10-18 완료): 허용 필드 로거·요청 id, `/healthz`·`/readyz`, 알림 발신함·P1·일일 요약, `retention.purge`, 오프보딩(내보내기·사람 승인 삭제·증빙), `OFFICIAL_DOC_ALLOWLIST` 강제 (G6 코드 측). **SES 어댑터·로그 수집·알람은 AWS 계정 후(B7)**
- [~] **B7 IaC·이미지·파이프라인**(AWS 없이 되는 부분 2026-10-18 완료): Dockerfile 3종(web·worker·migrate), `npm run deploy:verify`(빈 DB·운영 모드 기동 29항목), `npm run db:dryrun`, 마이그레이션 호환 규칙 검사, CI 파일 갱신(Actions 2026-11-01 이후 첫 실행). **남은 것: CDK 스택(staging)·배포 파이프라인 연결 — DN-3 이후** (G7·G8)
- [ ] B8 운영 준비: 런북 검증·복구 훈련·법무 문서 검토·부 담당 지정 (G7·G11·G12, DN-1·DN-2)
- 사람이 정해야 하는 항목: DN-1 법무 검토 경로, DN-2 부 담당자, DN-3 스테이징 AWS 계정·리전, DN-4 Bedrock 접근 권한

## 공식 문서 코퍼스 (ADR-014, 2026-10-25 결정 Q119~Q131) — [adr/014](adr/014-공식-문서-코퍼스.md)
- [x] ① 채택 흐름: 후보 → `official_docs`(S-###·listed·watch) + 분류 제안 + 즉시 기준선 수집 — 2026-10-25
- [x] ② 헤딩 청크 `official_doc_chunks`(분류 C, tsvector+trigram) + `docs.index` 작업(변경 문서만, 일 1회 안전망) — 2026-10-25
- [x] ③ own `search`의 official Hit(kind) + 수화 + 컨텍스트 Gold 8·공식 4 + 등급 D "공식 문서 발췌·당사 검수 전" + 발췌 300자 + D 캐시 무효 — 2026-10-25
- [x] ④ D 등급 답 → `qa_candidates` 자동 등록(공용·하루 20건·정규화 질문 1회, meta.auto.refs → 승인 시 공식 근거 기본값) — 2026-10-25
- [x] ⑤ 골든 20문항(공식 픽스처 3건·질문 10) 측정 — 2026-10-25: Gold @1 10/11, 공식(영어) @1 4/4, 공식(한국어) @1 1/4·미검출 3 → 판단 자료 `docs/golden/EMBEDDING_DECISION_2026-10-25.md`(권장: 어휘 사전 먼저, 임베딩은 DN-4 뒤 Cohere multilingual) → **A안 적용 후 공식(한국어) @5 4/4·미검출 0, 20/20 동일**. 임베딩은 54문항 확장 뒤 재측정
- [ ] 2단계(§9-4·§9-10 뒤): 임베딩(`AiProvider.embed`, DN-4), claude.com 가격·마케팅, trust center·academy·PDF

## 일본 사례(Cortex) 종합 반영 (2026-10-25, Q132~Q145 채택 → ADR-015) — [JP_CASES_SYNTHESIS.md](JP_CASES_SYNTHESIS.md)
- [x] F11 v1 용어·규칙 (2026-10-25): `tenant_context_records`·`tenant/context.ts`, `/app/admin` 작성·개정·폐기, 생성 프롬프트 "사내 컨텍스트" 블록 + 답변 카드, 용어 동의어·영문 → 테넌트별 검색 토큰. 단위 29·DB 4건
- [ ] F11 v1 후반: 결정·담당자 종류 UI 노출 검토(저장 계층·게이트는 이미 지원), 골든 하네스 테넌트 용어 픽스처(Q140), unanswerable 결과에도 규칙 카드 표시 여부
- [ ] F12 ① Gold Markdown+frontmatter 내보내기(v1) ② 읽기 전용 MCP 서버로 Claude Enterprise·Claude Code 연결(v2)
- [ ] 영업 덱: 도입 검토 질문 5·절차 5단계(Cortex KR 자료 틀), PRD §2-2에 연속성(인수인계) 행
- [ ] v2: 채널 질문 수집(Slack/Teams), /insights 근거 경로 뷰

## STORM 연동 고도화 (2026-10-23 제안, 결정 대기 Q99~Q107) — [STORM_DIRECTION.md](STORM_DIRECTION.md)
사이오닉AI가 당사 설계안으로 STORM 위에 파트너 PoC를 만들었다. 권장 방향은 **답변 엔진 추상화 + 2트랙(own·storm, 테넌트별 선택)**이며, 당사 고유 영역(사람 승인·공식 문서 감시·Analytics·과금)은 그대로 둔다.
- [ ] S0 미팅 전(10/26·27): 결정 Q99~Q107, PoC 직접 테스트 기록, 미팅 질문지 10항목
- [x] S1 엔진 추상화 — 2026-10-24 완료: `src/lib/answer/`(types·own·fake·registry·validate), `ask.ts` 공통 파사드(캐시 키에 엔진, 수화, 공통 검증기), `inquiries.engine`·`tenant_entitlements.value_text`, 운영자 `/tenants`, 계약 테스트 12건, 골든 하네스 `npm run golden`(잠금 비교 10/10 동일). storm 어댑터는 S2
- [ ] S2 STORM 어댑터: API 클라이언트·`storm.sync`/`storm.purge`·되매핑 검증·계량·보안 문서 (Q102·Q104 사실 확인 뒤)
- [x] S3 고객 화면(임직원·관리자) + i18n 기반 — 2026-10-23 완료(`/app`·`/app/faq`·`/app/admin`, 사내 FAQ 게시, 역할별 진입, ko 사전·ja 자리). 덱 반영은 다음 덱 갱신 때
- [ ] S4 사업·법무: 가격·OEM, DPA 하위처리자, 공동 파일럿, PoC 화면 코드 소유권

## v0 마무리 (기반 공사와 병행)
- 76문항 후보 승인(사람) → Gold ≥54 → 골든 세트 평가, AI 크레딧 충전 후 AI 분해·생성 실호출 검증, 고객 데모 자료의 "시연 가능" 표시 갱신(`docs/demo/status.json`).

## v0 — 내부 PoC (목표 2026-11)
목적: 리가켐바이오 자산 7건 + 마스터 덱 10종을 들여와 "출처 있는 답변"이 실제로 나오는지 확인.
- [x] Next.js 스캐폴딩, Prisma, 로컬 Postgres(pgvector) — 2026-10-16
- [x] F6 파이프라인 최소형: 업로드 → 페이지 텍스트 → Q&A 분해 → 검수 화면 — 2026-10-16 (AI 분해 실호출은 크레딧 충전 후)
- [ ] F9 내부용: 보안 Q&A 킷(cac2-c-workspace/product/ce_security_qa_kit)을 CM 운영자 도구로 이식 (2026-10-16)
- [x] F1 문의창구 최소형: Gold만 검색, 직반환·생성·인용 검증, 출처·시효 표시 — 2026-10-16 (생성 경로 실호출은 크레딧 충전 후)
- [x] F5 공용 FAQ 목록 + 미해결 질문 탭 — 2026-10-16
- [ ] Gold 54건 이상 축적 (76문항 검수 진행) → 골든 세트 평가 (출처 누락 자동 · 정답 여부 사람 판정)
- [ ] ① 자동 평가 통과 → ② 영업 2명 3일 사용 (R1-8)
- 판단 기준: 출처 누락 0건, 틀린 답 10% 미만이면 v1 진입

## v1 — 파일럿 유료 MVP (목표 2027-01)
- [ ] 멀티테넌트(RLS), Cognito 이메일 초대, 역할 3종
- [ ] F2 교육 콘텐츠 허브 (24건 카드화)
- [ ] F3 대시보드: Analytics API 연동(테넌트별 키 등록) + CSV 업로드 폴백 (2026-10-16 API 가용 확인으로 v2→v1)
- [ ] F4 ① 라이브러리 ② 사례집, 승격 워크플로우(권장안 B), 정제 계층 구조(권장안 A)
- [ ] F5 고객사 FAQ + 미해결 질문 → 관리자 큐 → CM 에스컬레이션
- [ ] F7 자동화 카탈로그(템플릿 표준 형식 + 설치 안내) + F7-B 구축 의뢰 흐름 (2026-10-16 GOALS 역산)
- [ ] F8 비용 처방 v1: 8원칙 점검표 + 모델 배정표 + CM 운영자 수동 처방 (2026-10-16)
- [ ] F9 승인 패키지: 보안 Q&A 킷을 고객사 관리자 화면으로 (v0에서는 CM 내부 도구) (2026-10-16)
- [ ] 앱 감사 로그, 보존 기간 설정
- [ ] AWS 배포 (ECS Fargate 웹·작업자 + RDS + S3 + SES + Bedrock, 리전은 계약 시 지정) — 기반 공사 B0~B8 이후
- [ ] 파일럿 고객 계약 (PRD §9-7) 및 과금 확정 (§9-2)

## v2 — 확장 (2027 상반기)
- [ ] SAML/OIDC SSO
- [ ] Compliance API 연동: 감사 로그 뷰, ③ 대화 로그 분석 (opt-in)
- [ ] 권장안 C ROI 뷰 (F7 전환 전후 비용 비교)
- [ ] F8 v2: 반복 업무 후보 자동 탐지, Enterprise 시트 vs Bedrock 종량 분리 계산기
- [ ] F10 익명 벤치마크 (고객사 N≥5, 동의 문안 확정 후)
- [ ] 고객사 자체 문서를 문의창구 지식에 추가
- [ ] 이메일 알림 4종
- [ ] 2~5개 고객사 확대, CDK로 인프라 코드화

## Related Docs
- [PRD.md](PRD.md) · [ARCHITECTURE.md](ARCHITECTURE.md)
