# ADR-002 — 컨테이너 2종(웹·작업자)을 ECS Fargate에 배포

- 상태: **채택** (2026-10-17, grill-spec 라운드 1, Q88)
- 열린 항목: 없음

## 배경
기존 설계는 Amplify Hosting(SSR) + Lambda + SQS였다. 구현은 Python 자식 프로세스 파서, 로컬 파일, 요청 안의 긴 작업(문서 확인 ~30초, 수집 ~60초)에 의존해 서버리스 함수와 맞지 않는다.

## 결정
컨테이너 두 종류를 ECS Fargate에 올린다. **웹**은 Next.js(standalone), **작업자**는 Node + Python 파서이며 네트워크가 차단된 태스크로 실행한다. DB는 RDS Postgres(pgvector), 파일은 S3, 비밀은 Secrets Manager, 스케줄은 EventBridge Scheduler가 작업자를 깨운다. 인프라는 CDK로 코드화한다. 기존 Amplify·Lambda·SQS 구성은 폐기한다.

## 결과(파급)
- 컨테이너 이미지 빌드·스캔·배포 파이프라인이 필요하다(ADR-009).
- 상시 실행 태스크 비용이 생긴다(원가 추정에 포함, ADR-010).
- 대안(App Runner)은 더 단순하지만 스케줄 작업과 VPC 제약이 있어 채택하지 않았다.

## 관련
- `docs/PRODUCTION_READINESS.md`, `docs/ARCHITECTURE.md`
