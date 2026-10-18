import { AutoRefresh } from "@/components/auto-refresh";
import { Badge } from "@/components/ui/badge";
import type { JobRow } from "@/lib/jobs/view";
import { kstStamp } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = { "docs.check": "공식 문서 확인", "analytics.collect": "사용량 수집", "ai.decompose": "AI 분해", "ingest.parse": "파일 파싱", "alerts.dispatch": "알림 전달", "alerts.daily": "일일 요약", "retention.purge": "보존 소거", "tenant.export": "내보내기", "tenant.delete": "테넌트 삭제" };
const STATUS_LABEL: Record<string, string> = { queued: "대기", running: "진행 중", succeeded: "완료", failed: "실패" };

/**
 * 최근 작업 목록(표시만). 진행 중이면 자동으로 새로 읽고, 작업자가 꺼져 있어 오래 대기하면 안내한다.
 * 데이터는 페이지 함수에서 `recentJobs`로 읽어 넘긴다 — 페이지 아래의 서버 컴포넌트는 테넌트 컨텍스트(runAs) 밖에서 렌더링되어 DB를 쓸 수 없다.
 */
export function JobsPanel({ jobs, title = "최근 작업" }: { jobs: JobRow[]; title?: string }) {
  const active = jobs.some((j) => j.status === "queued" || j.status === "running");
  const stuck = jobs.some((j) => j.stalled);
  return (
    <div className="space-y-1 text-xs">
      <AutoRefresh active={active} />
      <div className="font-medium text-muted-foreground">{title}</div>
      {jobs.length === 0 && <p className="text-muted-foreground">아직 없습니다.</p>}
      {stuck && <p className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900">대기가 길어지고 있습니다. 작업자가 꺼져 있을 수 있어요 — 개발에서는 <code>npm run worker</code>를 실행하세요.</p>}
      <ul className="space-y-0.5">
        {jobs.map((j) => (
          <li key={j.id} className="flex flex-wrap items-baseline gap-2">
            <Badge variant={j.status === "failed" ? "destructive" : j.status === "succeeded" ? "secondary" : "outline"}>{STATUS_LABEL[j.status] ?? j.status}</Badge>
            <span>{TYPE_LABEL[j.type] ?? j.type}</span>
            <span className="tabular-nums text-muted-foreground">{kstStamp(j.createdAt)}</span>
            {j.status === "queued" && j.attempts > 0 && <span className="text-muted-foreground">재시도 대기 ({j.attempts}/{j.maxAttempts}회째 실패)</span>}
            {j.status === "running" && j.attempts > 1 && <span className="text-muted-foreground">{j.attempts}/{j.maxAttempts}회째</span>}
            {(j.summary || j.error) && <span className={j.status === "failed" || j.error ? "text-destructive" : "text-muted-foreground"}>{j.status === "succeeded" ? j.summary : (j.error ?? j.summary)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
