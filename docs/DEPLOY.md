# DEPLOY — claude-nav

## Purpose
컨테이너(웹·작업자)를 AWS에 배포하고 소수 인원이 운영한다. 리전은 **계약 시 지정**하며(계정 발급 경로인 클래스메소드 경유 AWS Japan 파트너 계약과는 별개), 코드·문서에 특정 리전명을 박지 않는다. 리전 값은 환경 변수 `AWS_REGION` 하나로 통일한다. 결정 근거: [adr/](adr/README.md)의 ADR-002·008·009.

## Current State
- **미배포.** 로컬에서만 동작(`npm run dev`, Docker Postgres). 컨테이너 이미지와 운영 모드 기동 검증은 로컬 Docker에서 통과했다(아래 "컨테이너 이미지"). AWS 스택(CDK)은 DN-3 이후. 기존 Amplify Hosting + Lambda + SQS 설계는 폐기했다(ADR-002).
- 서버 배포 전에 [ARCHITECTURE.md](ARCHITECTURE.md) §8의 기반 공사(B1~B8)를 마친다(B1~B6 완료, B7은 이미지·CI까지). 배포 게이트 G1~G12는 [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) §5.

## 컨테이너 이미지 (ADR-002, B7)
한 `Dockerfile`에서 세 가지를 만든다. 모두 비루트(`node`) 사용자로 실행하고 이미지에는 비밀·고객 데이터가 없다(설정은 환경 변수로 주입, `.env.example`).

| 목표 | 용도 | 크기(실측) | 비고 |
|---|---|---|---|
| `web` | ECS 웹 서비스(Next.js standalone) | 약 520MB | `HEALTHCHECK`가 `/healthz`를 본다. `poweredByHeader` 끔 |
| `worker` | 작업자·스케줄 작업(Node + Python 파서) | 약 1.0GB | `node --import tsx scripts/worker.mts`(SIGTERM이 그대로 전달돼 현재 작업을 마치고 종료). 스케줄 작업은 명령만 바꿔 `scripts/jobs-schedule.mts`. 웹 전용 패키지(next·react 등)는 빼서 작업 코드가 이를 import하면 기동 검증이 잡는다. 파서 네트워크 차단·자원 제한은 ECS 태스크 정의(IaC)에서 |
| `migrate` | 마이그레이션 실행(배포 앞 단계, 실패 시 배포 중단) | 약 580MB | prisma CLI만 설치(버전은 package.json과 같게). `MIGRATION_DATABASE_URL`(소유자 역할)만 받는다 |

```bash
docker build --target web -t claude-nav-web .
docker build --target worker -t claude-nav-worker .
docker build --target migrate -t claude-nav-migrate .
```

### 로컬 검증: `npm run deploy:verify` (Docker 필요)
`deploy/compose.verify.yml`로 이미지를 빌드하고, 빈 Postgres에 **확장 → 마이그레이션(migrate 이미지) → 앱 역할 프로비저닝(`prisma/sql/roles.sql`)** 순서로 운영과 같은 절차를 밟은 뒤, `NODE_ENV=production`과 **운영 어댑터 설정**(cognito·s3·aws·bedrock·ses — 값은 전부 가짜 자리표시자, 비밀번호는 실행마다 무작위)으로 웹·작업자를 띄워 29가지를 확인한다: 비루트 실행, `/healthz`·`/readyz`(7개 검사 모두 통과), 로그인 전 리다이렉트(5개 화면), `x-powered-by` 없음, 헬스체크 응답에 연결 정보 없음, 작업자에서 파이썬 파서 임포트와 실제 파일 파싱, 구조화 로그, 그리고 **개발용 설정(dev 인증·로컬 저장소·file 비밀·fake AI·log 알림)을 운영 모드로 띄우면 `/readyz`가 503으로 막는지**. 끝나면 컨테이너·볼륨을 지운다(`-- --keep`으로 남김).
- 검증하지 못하는 것: 실제 AWS 서비스 호출(S3·Secrets Manager·SES·Bedrock·Cognito), ECS 태스크 정의·네트워크 차단·IAM, 부하·롤링 배포.

### 마이그레이션 드라이런: `npm run db:dryrun` (게이트 G8)
`MIGRATION_DATABASE_URL`(데이터베이스를 만들 수 있는 개발·CI용 역할)로 임시 DB를 만들고 ① 마이그레이션 SQL의 **호환 규칙**(아래) 검사 ② 확장을 만든 뒤 전체 마이그레이션을 처음부터 적용 ③ 모든 테이블의 RLS(FORCE)·정책 4개·RLS 분류 표(`classes.ts`)와의 일치, 판정 함수 6개·승인 트리거 2개 존재 ④ `prisma/schema.prisma`와의 드리프트 없음을 확인하고 임시 DB를 지운다. 이 항목들이 하나라도 어긋나면 실패한다(분류 표에서 한 테이블을 빼 보면 실패하는 것을 확인함). 운영 DB에는 쓰지 않는다 — 운영은 `migrate` 이미지가 `prisma migrate deploy`만 한다.

### 마이그레이션 호환 규칙 자동 검사 (`tests/migrations.test.ts`, 드라이런이 같은 규칙을 씀)
한 릴리스에서 `DROP TABLE/COLUMN`·`RENAME`·열 타입 변경·`TRUNCATE`·`DELETE FROM`을 하지 않는다(expand → contract). `SET NOT NULL`은 같은 파일에서 `UPDATE`로 채운 뒤에만 허용한다. 다음 릴리스의 contract 단계에서 꼭 필요하면 파일에 `-- contract-approved: <이유>`(같은 줄에 이유 필수)를 달아 사람이 의식적으로 허용한다. 새 테이블은 같은 마이그레이션에서 `app_set_policies`를 건다(자동 검사).

### CI (`.github/workflows/ci.yml`)
`verify`(Postgres 서비스 + Python으로 확장·마이그레이션·앱 역할 프로비저닝 → `db:dryrun` → `npm run verify`), `images`(`deploy:verify`), `scan`(이미지 3종 Trivy, 고쳐진 HIGH 이상이면 실패). **Actions가 2026-11-01까지 정지라 아직 한 번도 실행하지 못했다** — 같은 명령은 로컬에서 검증했고, 파일의 구조는 `tests/deploy.test.ts`가 고정한다. 11월 이후 첫 실행에서 실패하면 이 파일(특히 Trivy 액션 버전)부터 의심한다.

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
- DN-3: 스테이징 구축 시점의 AWS 계정·리전 지정(계약 시 지정 원칙과의 조율). **CDK 스택(VPC·RDS·ECS·ALB·S3·Secrets Manager·EventBridge·CloudWatch 알람·Cognito)과 배포 파이프라인 연결은 이것이 정해진 뒤** — 이미지·마이그레이션 단계는 이미 준비돼 있어 스택은 "배포와 검증"만 남는다.
- DN-4: Bedrock 호출 가능한 계정·모델 접근 권한
- DN-2: 알림 수신자(부 담당자)

## Related Docs
- [ARCHITECTURE.md](ARCHITECTURE.md) · [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) · [RUNBOOK.md](RUNBOOK.md) · [adr/README.md](adr/README.md)
