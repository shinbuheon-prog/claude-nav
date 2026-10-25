# 골든 세트 — 답변 엔진 비교 하네스 (S1-5, Q116·Q117)

목적: 엔진(own·storm)별로 **출처 누락·기대 출처 적중·지연·비용**을 같은 질문으로 실측하고, 사람 판정(O/X/보류)을 합쳐 Q105 기준으로 켤지 정한다. 리팩터 전후 동작 동일성 잠금(Q118)에도 쓴다.

## 파일
| 파일 | 내용 |
|---|---|
| `fixtures.jsonl` | 하네스가 전용 테넌트에 Gold로 심는 **가짜 FAQ**. 제목은 `(골든)`으로 시작하고 실제 제품 사실·고객명을 담지 않는다 |
| `questions.jsonl` | 한 줄 = `{id, question, plan?, category, expect:{contentTitles?, officialRefs?, unanswerable?}, note}`. 기대 출처는 **제목**(Gold) 또는 **문서 코드**(공식, `G-0n`). G01~G10 Gold, G11~G18 공식 전용(한·영 짝), G19~G20 Gold·공식 중복(Gold 우선 확인) |
| `official_fixtures.jsonl` | 하네스가 `official_docs`(코드 `G-0n`, failCount 99라 docs.check가 건너뜀)로 올리고 기준선 스냅샷·헤딩 청크를 만드는 **가짜 공식 문서 3건**(ADR-014 ⑤) |
| `runs/<날짜>_<engine>[_<label>].json` · `.md` · `.verdicts.csv` | 실행 결과. CSV의 `verdict` 열(O/X/hold)을 채운 뒤 `--score`로 다시 읽는다 |

지금은 가짜 FAQ 10문항 + 공식 문서 10문항 = 20문항이다. 결과의 **검색 순위(recallRank)**는 AI 생성과 무관하게 엔진 `search`가 기대 출처를 같은 종류(gold/official) 안에서 몇 번째로 돌려줬는지이며, 임베딩 도입 판단(Q121)의 근거다 — 판단 자료는 `EMBEDDING_DECISION_2026-10-25.md`. 76문항 승인 뒤 R1-7의 54문항(즉답 39 + FAQ 덱 15)으로 바꾼다 — 그때도 고객명은 넣지 않는다(커밋 훅이 막는다).

## 명령
```bash
npm run golden                                   # own 엔진, 전용 테넌트 "골든 세트 (하네스)"에 픽스처를 심고 10문항 실행
npm run golden -- --engine storm --label pilot   # 엔진 지정(S2 뒤). 테넌트의 answer.engine을 바꿔서 실행
npm run golden -- --score docs/golden/runs/2026-10-24_own.json      # verdicts.csv를 읽어 오답률을 요약에 더함
npm run golden -- --compare runs/A.json runs/B.json                  # Q105 판정 + 문항별 stage·인용 동일성
```
- 이름이 `골든 세트`로 시작하는 테넌트에서만 실행한다. 끝나면 그 테넌트의 inquiries를 지운다(미해결 큐 오염 방지). 픽스처 FAQ는 남겨 둔다(다음 실행 때 같은 제목을 갱신).
- 운영 빌드(`NODE_ENV=production`)에서는 실행을 거부한다.
- AI 생성 경로는 `AI_PROVIDER`·키가 있어야 돈다. 없으면 생성이 필요한 문항은 "확인 필요"(reason `no_api_key`)로 기록된다 — 결과 표에 그대로 남긴다(P5).
