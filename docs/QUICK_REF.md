# QUICK_REF — claude-nav

## 경로
- 프로젝트: `C:\Users\shin.buheon\Desktop\claude-nav`
- 시드 원본(읽기 전용): `C:\Users\shin.buheon\Desktop\10_Claude영업\00_마스터자료`, `...\01_고객사\리가켐바이오`
- 메모리: `C:\Users\shin.buheon\.claude\projects\claude-nav\memory\MEMORY.md`
- 컨텍스트: `.claude/ctx.json`

## 명령 (스캐폴딩 후)
```bash
npm run dev
npx prisma migrate dev
npm run lint && npm test
```

## 규칙 한 줄씩
- 출처 없는 답변 금지
- 모든 쿼리에 tenant_id
- 시효 정보는 valid_from
- 원본 자산 수정 금지
- 고객 데이터 커밋 금지(.gitignore)

## 결정 찾기
- 왜 이렇게 했나 → `docs/PRD.md`
- 다음에 뭐 하나 → `PROGRESS.md`, `docs/ROADMAP.md`
