# DEPLOY — claude-nav

## Purpose
컨테이너(웹·작업자)를 AWS에 배포하고 소수 인원이 운영한다. 리전은 **계약 시 지정**하며(계정 발급 경로인 클래스메소드 경유 AWS Japan 파트너 계약과는 별개), 코드·문서에 특정 리전명을 박지 않는다. 리전 값은 환경 변수 `AWS_REGION` 하나로 통일한다. 결정 근거: [adr/](adr/README.md)의 ADR-002·008·009.

## Current State
- **미배포.** 로컬에서만 동작(`npm run dev`, Docker Postgres). 기존 Amplify Hosting + Lambda + SQS 설계는 폐기했다(ADR-002).
- 서버 배포 전에 [ARCHITECTURE.md](ARCHITECTURE.md) §8의 기반 공사(B1~B6)를 마친다. 배포 게이트 G1~G12는 [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) §5.

## Environments
| 환경 | 용도 | 트리거 | 데이터 |
|---|---|---|---|
| local | 개발 | 수동 | 가상·샘플. 고객 데이터 금지 |
| staging | 릴리스 리허설, 복구 훈련, 파일럿 전 검증 | main 병합 시 자동 | 가상 데이터. 격리·마이그레이션 리허설 |
| prod | 고객 | 릴리스 태그 + **수동 승인** | 고객 데이터 |

## 릴리스 흐름
1. 브랜치 → PR → 게이트: lint · 타입 · 단위 · DB 통합(교차 테넌트 포함) · 빌드 · `npm audit`(high 이상 차단) · 마이그레이션 드라이런 · 이미지 스캔. (2026-11-01 전에는 같은 게이트를 `npm run verify`로 로컬에서 돌린다.)
2. main 병합 → 이미지 빌드·푸시 → **마이그레이션 실행(별도 단계, 실패 시 배포 중단)** → staging 배포 → 스모크 테스트(`/healthz`, 로그인, 질문 1건, 교차 테넌트 테스트).
3. 태그 푸시 → 수동 승인 → prod에 같은 이미지 승격(재빌드 없음) → 스모크 → 모니터링 30분.
4. `CHANGELOG` 갱신. 고객 영향 변경은 5영업일 전에 공지, 점검은 3영업일 전.

## DB 변경 규칙
- **expand → 배포 → contract**: 열·테이블 추가(호환) → 코드 배포 → 다음 릴리스에서 제거. 한 릴리스에서 이름 변경·삭제 금지.
- 마이그레이션은 전진만. 정책·트리거(`rls.sql`의 내용)는 마이그레이션 파일에 포함한다.
- 확장(pgvector·pg_trgm)은 DB 프로비저닝 때 만들고 마이그레이션은 확장을 만들지 않는다(이전에 `migrate dev`가 확장 때문에 DB 초기화를 요구했던 문제 회피).
- 새 테이블은 `tenant_id`와 정책을 같은 마이그레이션에 넣는다. 교차 테넌트 테스트가 누락을 실패로 잡는다.

## 환경 변수 (이름만. 값은 문서·코드·로그에 적지 않는다)
| 이름 | 설명 | 층 |
|---|---|---|
| `AWS_REGION` | 배포 리전(계약 시 지정) | 스택 |
| `DATABASE_URL` | 앱 DB 역할(RLS 비우회). 연결 문자열에 `app.role`을 넣지 않는다 | 비밀 |
| `MIGRATION_DATABASE_URL` | 마이그레이션 전용 역할 | 비밀(파이프라인만) |
| `AI_PROVIDER` · `BEDROCK_*` · `MODEL_*` | AI 제공자·모델 ID. 고객 경로 기본 Bedrock | 스택 |
| `COGNITO_USER_POOL_ID` · `COGNITO_CLIENT_ID` | 인증 | 스택 |
| `S3_BUCKET_UPLOADS` · `S3_BUCKET_EXPORTS` | 파일 | 스택 |
| `SES_FROM` | 알림 | 스택 |
| `OFFICIAL_DOC_ALLOWLIST` | 공식 문서 수집 허용 호스트(쉼표). 코드가 강제한다(B6). 비우면 기본 4개 | 스택 |
| `ALERT_PROVIDER`·`ALERT_RECIPIENTS`·`SES_FROM` | 알림 어댑터(운영 ses 필수), 수신자(주·부 담당), 발신 주소 | 스택 |
| `LOG_LEVEL` | 로그 수준(기본 info). 로그는 허용 필드만 남는다 | 스택 |
| `DOCS_CHECK_CONTACT` | 수집 요청 헤더의 연락처 | 스택 |
| `FRESHNESS_CYCLE_DAYS` | 카테고리별 검토 주기 덮어쓰기(JSON) | 스택 |
| `ENABLE_LOCAL_PATH_INGEST` | 로컬 경로 입력 기능. **운영 빌드에서 제거**, 개발 전용 | 개발 |

비밀(DB 자격·AI 키·테넌트 Analytics 키)은 Secrets Manager에서 읽고, 90일 회전한다.

## 롤백
- **코드**: 직전 이미지로 되돌린다(서비스 업데이트). 마이그레이션이 expand 단계였다면 이전 코드와 호환된다.
- **DB**: 되돌리지 않는다(전진만). 데이터 손상은 PITR 복구(런북 RB-3). 호환 유지 규칙을 어기지 않는 것이 롤백 가능성의 전제다.
- 롤백 후 `CHANGELOG`와 공지를 정정하고 사후 검토를 남긴다.

## 백업·복구 (ADR-008)
- RDS 자동 백업(PITR 14일) + 월 스냅샷 12개, S3 버저닝·수명주기.
- 목표 RPO 15분·RTO 4시간. **복구 훈련 실측 전에는 계약에 수치를 약속하지 않는다.**
- 분기 1회 훈련: 스테이징에 복원 → 교차 테넌트 테스트 → 결과를 `docs/RUNBOOK.md`의 훈련 기록에 남김.

## 모니터링 (ADR-007)
- 로그: 구조화 JSON → CloudWatch(90일). 알람: 5xx 비율, 작업 실패, RDS CPU·저장소·연결 수, AI 일 상한 80%, 수집 연속 실패, 격리 테스트 실패.
- 즉시 알림(P1)은 전면 장애·격리 의심·AI 일 상한 80% 세 가지. 나머지는 일일 요약 메일.

## 아직 미정 (사람이 정해야 함)
- DN-3: 스테이징 구축 시점의 AWS 계정·리전 지정(계약 시 지정 원칙과의 조율)
- DN-4: Bedrock 호출 가능한 계정·모델 접근 권한
- DN-2: 알림 수신자(부 담당자)

## Related Docs
- [ARCHITECTURE.md](ARCHITECTURE.md) · [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) · [RUNBOOK.md](RUNBOOK.md) · [adr/README.md](adr/README.md)
