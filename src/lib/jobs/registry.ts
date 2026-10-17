import { aiDecomposeHandler, analyticsCollectHandler, docsCheckHandler, ingestParseHandler } from "./handlers";
import { JOB_TYPES, type JobHandler, type JobType } from "./types";

export const HANDLERS: Record<JobType, JobHandler> = {
  "docs.check": docsCheckHandler,
  "analytics.collect": analyticsCollectHandler,
  "ai.decompose": aiDecomposeHandler,
  "ingest.parse": ingestParseHandler,
};

export const REGISTERED_TYPES: readonly JobType[] = JOB_TYPES;
