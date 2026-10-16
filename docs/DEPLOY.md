# DEPLOY — claude-nav

## Purpose
AWS에 1인이 운영할 수 있게 배포한다. 리전은 고객사 계정 조건(클래스메소드 경유 AWS Japan 발급)에 따라 계약 시 지정하며, 코드·문서에 특정 리전명을 박지 않는다. 리전 값은 환경 변수 AWS_REGION 하나로 통일한다.

## Current State
- 미배포.

## Environments
| 환경 | 용도 | 브랜치 | 도메인(예정) |
|---|---|---|---|
| local | 개발 | feature/* | localhost:3000 |
| staging | 파일럿 전 검증 | main | nav-stg.(미정) |
| prod | 고객 | release 태그 | nav.(미정) |

## 배포 절차
1. Amplify Hosting에 GitHub 저장소 연결. main → staging 자동 배포.
2. prod는 태그 푸시 시 수동 승인 후 배포.
3. DB 마이그레이션은 배포 전 수동 실행(`npx prisma migrate deploy`), RLS SQL 적용 확인.

## 환경 변수
| 이름 | 설명 |
|---|---|
| DATABASE_URL | RDS 연결 (Secrets Manager 참조) |
| COGNITO_USER_POOL_ID / COGNITO_CLIENT_ID | 인증 |
| BEDROCK_REGION / BEDROCK_MODEL_ANSWER / BEDROCK_MODEL_BULK / BEDROCK_EMBED_MODEL | AI |
| S3_BUCKET_UPLOADS | 파일 |
| SES_FROM | 알림 |
| OFFICIAL_DOC_ALLOWLIST | 수집 허용 도메인 |

값은 문서에 적지 않는다.

## 롤백 방법
- Amplify 이전 빌드로 되돌리기. DB 마이그레이션은 전진만 하므로 호환 유지 규칙(DB.md) 준수.

## Related Docs
- [ARCHITECTURE.md](ARCHITECTURE.md)
