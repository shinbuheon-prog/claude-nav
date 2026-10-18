import { aiDecomposeHandler, alertsDailyHandler, alertsDispatchHandler, analyticsCollectHandler, docsCheckHandler, ingestParseHandler, retentionPurgeHandler, tenantDeleteHandler, tenantExportHandler } from "./handlers";
import { JOB_TYPES, type JobHandler, type JobType } from "./types";

export const HANDLERS: Record<JobType, JobHandler> = {
  "docs.check": docsCheckHandler,
  "analytics.collect": analyticsCollectHandler,
  "ai.decompose": aiDecomposeHandler,
  "ingest.parse": ingestParseHandler,
  "alerts.dispatch": alertsDispatchHandler,
  "alerts.daily": alertsDailyHandler,
  "retention.purge": retentionPurgeHandler,
  "tenant.export": tenantExportHandler,
  "tenant.delete": tenantDeleteHandler,
};

export const REGISTERED_TYPES: readonly JobType[] = JOB_TYPES;
