# QUICK_REF — claude-nav

## 경로
- 프로젝트: `C:\Users\shin.buheon\Desktop\claude-nav`
- 시드 원본(읽기 전용): `C:\Users\shin.buheon\Desktop\10_Claude영업\00_마스터자료`, `...\01_고객사\리가켐바이오`
- 메모리: `C:\Users\shin.buheon\.claude\projects\claude-nav\memory\MEMORY.md`
- 컨텍스트: `.claude/ctx.json`

## 명령
```bash
npm run dev
npx prisma migrate dev
npm run lint && npm test          # 단위 테스트. DB 테스트는 건너뜀
npm run test:db                   # 개발 DB 통합 테스트(승인 게이트·DB 트리거·문서 변경 감시 흐름). docker의 claude-nav-db 필요, 만든 행은 직접 지움
npm run docs:check                # 공식 문서 변경 확인 + 일별 지표 스냅샷 (25건, 호스트당 1초 간격이라 30초쯤). -- --force면 건너뛰던 문서도 재시도
npm run insights:snapshot         # 일별 지표 스냅샷만 저장 (같은 날 docs:check가 남긴 공식 커버리지 값은 보존)
```

### 공식 문서 확인 매일 자동 실행 (Windows 작업 스케줄러, 등록은 사용자 몫)
PowerShell에서 한 번만 실행한다. 매일 오전 9시, 로그는 `data/logs/docs-check.log`에 쌓인다. 해제는 `schtasks /Delete /TN "claude-nav docs-check" /F`.
```powershell
$dir = "C:\Users\shin.buheon\Desktop\claude-nav"
New-Item -ItemType Directory -Force "$dir\data\logs" | Out-Null
schtasks /Create /SC DAILY /ST 09:00 /TN "claude-nav docs-check" /TR "cmd /c cd /d $dir && npm run docs:check >> data\logs\docs-check.log 2>&1"
```
수집 요청 헤더의 연락처는 환경 변수 `DOCS_CHECK_CONTACT`(기본 https://classmethod.jp). 같은 호스트 1초 간격, 한 문서가 3회 연속 실패하면 다음 실행부터 건너뛰고 자산 화면에 표시한다("지금 확인" 버튼이 재시도). 검토 주기 기본값은 환경 변수 `FRESHNESS_CYCLE_DAYS`(JSON, 예: `{"과금":45}`)로 바꾼다.

## 개발 스크립트 (scripts/dev, Node 24 type stripping)
| 명령 | 하는 일 |
|---|---|
| `node --experimental-strip-types scripts/dev/list-batches.mjs` | 대기 후보를 일괄·개별·보류 묶음별로 문항 번호와 사유까지 나열 (읽기 전용) |
| `node --experimental-strip-types scripts/dev/preview-clean.mjs` | 내부 표기 정제 전/후 비교 (읽기 전용) |
| `node --experimental-strip-types scripts/dev/backfill-clean.mjs [--apply]` | 76문항 대기 후보에 정제 적용. 원문 보존, 여러 번 실행해도 안전 |
| `node --experimental-strip-types scripts/dev/backfill-meta.mjs [--apply]` | 대기 후보·Gold에 FAQ 메타(문서 유형·대상·적용 플랜) 제안값 채움. 미리보기가 기본, 사람이 확정한 값은 건드리지 않음 |
| `python scripts/dev/backfill_verdict.py <json> \| docker exec -i claude-nav-db psql ...` | 76문항 후보의 원본 판정(✅🏢📐) 복원 |

마스킹 사전은 `data/mask/entities.txt`(gitignore)다. 고객사 약칭이 본문에 나오면 그 줄을 직접 추가한다.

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
| `review/meta.ts` | FAQ 메타(문서 유형·대상·적용 플랜) 제안 규칙·검증, 질문자 플랜 안내·가중. 의존성 없음 | 승인, 문의, 백필 |
| `trust.ts` | 권위 등급 A/B/C, 신선도 3단계·검토 기한, 직반환·충돌 판정. 순수 함수 | 문의, FAQ 화면, 대시보드 |
| `docs/diff.ts` · `docs/fetch.ts` · `docs/check.ts` | 공식 문서 수집(.md/HTML)·해시·줄 diff·숫자 변경 강조, 기준선·변경 이벤트·재확인 행 생성, llms.txt 신규 후보 | `npm run docs:check`, 자산 화면 |
| `docs/reconfirm.ts` | 재확인 조회·영향 없음 해소(verified_at 갱신)·개정 후보 생성 | 검수 큐 "재확인" 탭, 홈 카드 |
| `insights/metrics.ts` · `insights/snapshot.ts` | 지식 자산 현황 지표 집계, 일별 스냅샷(분자·분모 저장) | `/insights` |
| `ask/notice.ts` | 답변 안내 문구(시효 두 날짜·재확인·플랜 차이·C 단독)와 전체 등급 | 문의 |
| `masking.ts` · `validity.ts` | 마스킹 후보·시효 후보 탐지 | 들여오기, 승인 게이트 |
| `ai/*` | Anthropic 호출, 일일 비용 장부, 분해, 오류 번역 | 분해, 문의 |

승인 규칙을 바꿀 때는 `review/gates.ts`와 `tests/gates.test.ts`를 함께 고친다. DB 수준 규칙(사람만 게시)은 `prisma/sql/rls.sql`의 `guard_publish()`다.

## 규칙 한 줄씩
- 출처 없는 답변 금지
- 모든 쿼리에 tenant_id
- 시효 정보는 valid_from
- 원본 자산 수정 금지
- 고객 데이터 커밋 금지(.gitignore)

## 결정 찾기
- 왜 이렇게 했나 → `docs/PRD.md`
- 다음에 뭐 하나 → `PROGRESS.md`, `docs/ROADMAP.md`
