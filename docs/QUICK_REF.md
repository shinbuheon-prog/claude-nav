# QUICK_REF — claude-nav

## 경로
- 프로젝트: `C:\Users\shin.buheon\Desktop\claude-nav`
- 시드 원본(읽기 전용): `C:\Users\shin.buheon\Desktop\10_Claude영업\00_마스터자료`, `...\01_고객사\리가켐바이오`
- 메모리: `C:\Users\shin.buheon\.claude\projects\claude-nav\memory\MEMORY.md`
- 컨텍스트: `.claude/ctx.json`

## 명령
```bash
npm run dev                       # 처음 열면 /login — 개발용 로그인. 운영자는 /, 임직원·관리자(테넌트 선택)는 /app 고객 화면으로 간다. 로컬 경로 입력은 .env.local에 ENABLE_LOCAL_PATH_INGEST=1
npx prisma migrate dev
npm run verify                    # 릴리스 게이트 한 줄: lint · 타입 · 단위 · DB 통합(격리 포함) · 빌드 · 운영 의존성 audit (ADR-009)
npm run lint && npm test          # 단위 테스트. DB 테스트는 건너뜀
npm run db:migrate                # 마이그레이션 실행(MIGRATION_DATABASE_URL, 테이블 소유자 역할). -- status | diff 도 가능
npm run test:db                   # 개발 DB 통합 테스트(승인 게이트·DB 트리거·문서 변경 감시 흐름). docker의 claude-nav-db 필요, 만든 행은 직접 지움
npm run db:dryrun                 # 임시 DB에 마이그레이션을 처음부터 적용·검사 후 지움(RLS·정책·드리프트·호환 규칙). MIGRATION_DATABASE_URL이 DB를 만들 수 있는 역할이어야 함
npm run deploy:verify             # 컨테이너 이미지 3종 빌드 + 빈 DB·운영 모드 기동 검증(Docker 필요, 몇 분). -- --keep 으로 컨테이너 유지
npm run worker                    # 작업 큐 작업자(상시). 일일 요약·알림 전달·보존 소거·오프보딩 내보내기·삭제도 이 작업자가 처리한다. 로그는 JSON 한 줄씩(요청 id·작업 id). 파일 업로드 뒤 파싱도 이 작업자가 한다. 화면의 "지금 확인/수집/AI 분해"는 작업만 등록하므로 개발에서도 이 프로세스가 떠 있어야 처리된다. -- --once 는 대기 작업을 모두 처리하고 종료
npm run jobs:schedule             # (공식 문서 확인·수집·일일 요약, 일요일에는 보존 소거까지) 오늘(KST)의 공식 문서 확인·키 등록 테넌트별 수집 작업을 큐에 등록(이미 있으면 건너뜀). 운영은 EventBridge가 호출
npm run docs:check                # 공식 문서 변경 확인 + 일별 지표 스냅샷 (25건, 호스트당 1초 간격이라 30초쯤). -- --force면 건너뛰던 문서도 재시도
npm run insights:snapshot         # 일별 지표 스냅샷만 저장 (같은 날 docs:check가 남긴 공식 커버리지 값은 보존)
npm run analytics:collect         # 키가 등록된 테넌트의 Analytics 수집 (호출 사이 2초, 테넌트당 1분쯤). -- --force 재시도, -- --tenant <id> 한 곳만
npm run seed:usage-demo           # 시연용 가상 데이터를 전용 테넌트에 넣음(모의 응답을 실제 파이프라인에 통과). -- --clean으로 삭제
npm run seed:docs-demo            # "공식 문서 변경 → 재확인" 시연 샘플(FAQ 2건, 전부 "(시연용 샘플)"). -- --clean으로 삭제
npm run demo:capture              # 데모 화면 캡처(개발 서버 필요). 가상 데이터를 넣고 docs/demo/img에 찍은 뒤 지움. -- --keep이면 안 지움
npm run golden                    # 골든 세트 하네스(S1-5): 전용 테넌트에 가짜 FAQ 10건을 심고 엔진별 결과를 docs/golden/runs/에 저장. -- --engine storm · --score · --compare A B
node docs/demo/make_customer_deck.js   # 고객 소개 덱 빌드 (status.json 기준). 절차는 docs/DEMO.md
```

### Analytics 매일 자동 수집 (등록은 사용자 몫, 키 등록 후)
키는 `/usage`에서 검증 후 등록한다(개발은 `data/secrets/`에 파일로 저장·gitignore, 운영은 Secrets Manager — 비밀 저장소 어댑터). 개발에서는 환경 변수 `SECRET_ANALYTICS_<테넌트 ID 대문자, 하이픈은 _>`가 있으면 그것이 우선). 키를 DB·로그·화면에 남기지 않는다.
```powershell
schtasks /Create /SC DAILY /ST 23:30 /TN "claude-nav analytics" /TR "cmd /c cd /d C:\Users\shin.buheon\Desktop\claude-nav && npm run analytics:collect >> data\logs\analytics.log 2>&1"
```
시각을 23:30(KST)으로 잡은 이유: 공식 문서상 어떤 날(UTC)의 활동 지표는 다음 날 13:00–13:30 UTC(= 22:00–22:30 KST)쯤 올라오므로, 그 뒤에 돌려야 가장 최근 날까지 받는다. 더 일찍 돌려도 400(아직 없는 날짜)을 받으면 자동으로 최신 가능일로 줄여 재시도하고, 비용·활동은 최근 40일·7일을 매번 다시 받아 정정 값이 반영된다.

### 공식 문서 확인 매일 자동 실행 (Windows 작업 스케줄러, 등록은 사용자 몫)
PowerShell에서 한 번만 실행한다. 매일 오전 9시, 로그는 `data/logs/docs-check.log`에 쌓인다. 해제는 `schtasks /Delete /TN "claude-nav docs-check" /F`.
```powershell
$dir = "C:\Users\shin.buheon\Desktop\claude-nav"
New-Item -ItemType Directory -Force "$dir\data\logs" | Out-Null
schtasks /Create /SC DAILY /ST 09:00 /TN "claude-nav docs-check" /TR "cmd /c cd /d $dir && npm run docs:check >> data\logs\docs-check.log 2>&1"
```
수집 요청 헤더의 연락처는 환경 변수 `DOCS_CHECK_CONTACT`(기본 https://classmethod.jp). 같은 호스트 1초 간격, 한 문서가 3회 연속 실패하면 다음 실행부터 건너뛰고 자산 화면에 표시한다("지금 확인" 버튼이 재시도). 검토 주기 기본값은 환경 변수 `FRESHNESS_CYCLE_DAYS`(JSON, 예: `{"과금":45}`)로 바꾼다.

## 개발 스크립트 (scripts/dev, tsx — 앱 DB 역할은 RLS를 우회할 수 없어 운영자 컨텍스트 안에서 실행한다)
| 명령 | 하는 일 |
|---|---|
| `npx tsx scripts/dev/list-batches.mts` | 대기 후보를 일괄·개별·보류 묶음별로 문항 번호와 사유까지 나열 (읽기 전용) |
| `npx tsx scripts/dev/preview-clean.mts` | 내부 표기 정제 전/후 비교 (읽기 전용) |
| `npx tsx scripts/dev/backfill-clean.mts [--apply]` | 76문항 대기 후보에 정제 적용. 원문 보존, 여러 번 실행해도 안전 |
| `npx tsx scripts/dev/backfill-meta.mts [--apply]` | 대기 후보·Gold에 FAQ 메타(문서 유형·대상·적용 플랜) 제안값 채움. 미리보기가 기본, 사람이 확정한 값은 건드리지 않음 |
| `python scripts/dev/backfill_verdict.py <json> \| docker exec -i claude-nav-db psql ...` | 76문항 후보의 원본 판정(✅🏢📐) 복원 |

마스킹 사전은 DB(`mask_entities`)에 있고 운영자 화면 `/masking`에서 추가·퇴역한다(고객사 약칭이 본문에 나오면 거기에 추가). 예전 파일(`data/mask/entities.txt`)은 `npx tsx scripts/dev/import-mask-entities.mts`로 한 번 옮겼고, 옮긴 뒤 파일은 직접 지워도 된다(이름은 출력하지 않고 건수만 보인다).

## 모듈 지도 (src/lib)
| 모듈 | 역할 | 주 사용처 |
|---|---|---|
| `ingest/ingest.ts` | 파일 등록·파싱, AI 분해, 76문항 직접 들여오기 (Bronze → Silver) | 자산 화면 |
| `review/gates.ts` | 승인 게이트 순수 함수: 마스킹 확인·시효 필수·질문 복원·날짜 형식 | 승인, 단위 테스트 |
| `review/classify.ts` | 검수 묶음 분류(bulk·check·hold)와 일괄 승인 대상 판정. 의존성 없음 | 검수 큐 탭, 자산 화면, 일괄 승인 |
| `internalRefs.ts` | 답변 본문의 내부 작업 문서 표기 제거 (Silver 정제) | 76문항 들여오기, 백필 |
| `review/approval.ts` | 승인·반려·병합·일괄 승인 (Silver → Gold), 비슷한 Q&A 조회 | 검수 큐 |
| `inquiry/resolve.ts` | 미해결 질문 해소 3종, 사람 판정 | 미해결 질문, 문의 테스트 |
| `ask/*` | F1 문의창구: 정규화, 검색, 생성, 인용 검증, 공식 근거 연결 | 문의 테스트 |
| `ask/glossary.ts` | ADR-014 ⑤ A안: 한국어 질문 → 영문 공식 문서 검색어 사전(순수). 미검출이 생기면 단어를 더하고 `npm run golden`으로 전후 비교 | 공식 청크 검색 |
| `docs/chunk.ts` · `docs/index.ts` | ADR-014 ②: 헤딩 기준 청크 분할(순수)·`official_doc_chunks` 인덱싱(멱등, indexed_hash) | 작업 docs.index |
| `docs/adopt.ts` | 공식 문서 후보 채택(ADR-014 ①): 분류 제안·S-### 코드·docs.check(only) 등록 | 자산 |
| `answer/autocandidate.ts` | ADR-014 ④: 등급 D 답 → 공용 Silver 후보 자동 등록(하루 상한·정규화 질문 1회·감사) | 검수 큐 |
| `tenant/context.ts` | ADR-015 F11: 고객사 운영 컨텍스트 — 게이트(`checkContextInput`)·CRUD(supersede·retire·감사)·선정(`rankContext` 상위 5·≤1,500자)·블록 렌더·용어 토큰(`tenantGlossaryTokens`) | `ask`(contextBlock·extraTokens), `/app/admin` |
| `answer/*` | S1 답변 엔진: 인터페이스(types), own·fake 어댑터, 테넌트별 선택(registry, `answer.engine`), 공통 인용 검증·캐시 키(validate). storm은 S2 | 문의·테넌트 설정 |
| `tenant/settings.ts` | 운영자 테넌트 설정(엔진·AI 월 상한) 읽기·쓰기, 감사 기록 | /tenants |
| `review/meta.ts` | FAQ 메타(문서 유형·대상·적용 플랜) 제안 규칙·검증, 질문자 플랜 안내·가중. 의존성 없음 | 승인, 문의, 백필 |
| `trust.ts` | 권위 등급 A/B/C, 신선도 3단계·검토 기한, 직반환·충돌 판정. 순수 함수 | 문의, FAQ 화면, 대시보드 |
| `docs/diff.ts` · `docs/fetch.ts` · `docs/check.ts` | 공식 문서 수집(.md/HTML)·해시·줄 diff·숫자 변경 강조, 기준선·변경 이벤트·재확인 행 생성, llms.txt 신규 후보 | `npm run docs:check`, 자산 화면 |
| `docs/reconfirm.ts` | 재확인 조회·영향 없음 해소(verified_at 갱신)·개정 후보 생성 | 검수 큐 "재확인" 탭, 홈 카드 |
| `insights/metrics.ts` · `insights/snapshot.ts` | 지식 자산 현황 지표 집계, 일별 스냅샷(분자·분모 저장) | `/insights` |
| `analytics/calc.ts` | Analytics 순수 함수: 센트 문자열 → 달러(BigInt), 잠정 판정, 구간 분할, 이메일 마스킹, 보존 기간, 시트 지표 | 수집·대시보드·테스트 |
| `analytics/client.ts` | Analytics API 클라이언트: 대괄호 질의, 페이지네이션, 429 Retry-After·5xx 재시도, 분당 30회 상한, 401·403 AuthError | 수집, 키 등록 |
| `analytics/collect.ts` | 수집기: 활동 요약·비용·토큰·사용자별 월 합산·채택 현황 4섹션, 원본 저장(개인정보 제거), 정정 시 이전 해시 보존, 보존 기간 뒤 이메일 삭제 | `analytics:collect`, `/usage` |
| `analytics/keys.ts` | 키 검증 후 등록(파일/환경 변수, DB엔 끝 4자리·상태), 폐기 | `/usage` |
| `analytics/dashboard.ts` | `/usage` 조회(시트·월별·부서·모델·상위 지출자·채택) | `/usage` |
| `analytics/mock.ts` · `analytics/seed.ts` | 공식 스키마 모양의 모의 서버(테스트·시연). 시연 시드 | 테스트, `seed:usage-demo` |
| `tenancy/index.ts` · `tenancy/raw.ts` · `tenancy/classes.ts` | **모든 DB 접근의 단일 진입점**: `db`(컨텍스트 안에서만 동작)·`runAs`·`defineAction`·`definePage`, 역할 컨텍스트(`ctxOperator`·`ctxSystem`·`ctxTenant`). 원시 클라이언트(`raw.ts`)는 이 폴더 밖에서 import 금지(ESLint). `classes.ts`는 테이블별 RLS 분류 | 전부 |
| `ask/notice.ts` | 답변 안내 문구(시효 두 날짜·재확인·플랜 차이·C 단독)와 전체 등급 | 문의 |
| `masking.ts` · `validity.ts` | 마스킹 후보·시효 후보 탐지 | 들여오기, 승인 게이트 |
| `ai/*` | Anthropic 호출, 일일 비용 장부, 분해, 오류 번역 | 분해, 문의 |

승인 규칙을 바꿀 때는 `review/gates.ts`와 `tests/gates.test.ts`를 함께 고친다. DB 수준 규칙(사람만 게시)은 마이그레이션 `b1_tenancy`의 `guard_publish()`다.

## 규칙 한 줄씩
- 출처 없는 답변 금지
- 모든 쿼리에 tenant_id
- 시효 정보는 valid_from
- 원본 자산 수정 금지
- 고객 데이터 커밋 금지(.gitignore)

## 결정 찾기
- 왜 이렇게 했나 → `docs/PRD.md`
- 다음에 뭐 하나 → `PROGRESS.md`, `docs/ROADMAP.md`
