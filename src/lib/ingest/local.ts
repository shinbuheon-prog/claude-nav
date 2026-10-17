/**
 * 로컬 경로 입력 기능(서버 파일을 경로로 읽는 들여오기)의 허용 여부. 서버에서는 서버 파일 임의 열람이 되므로
 * **운영(NODE_ENV=production)에서는 플래그와 상관없이 항상 꺼진다**(게이트 G2). 개발에서는 ENABLE_LOCAL_PATH_INGEST=1일 때만 켠다.
 */
export function localPathIngestEnabled(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.ENABLE_LOCAL_PATH_INGEST === "1";
}

export const LOCAL_INGEST_DENIED = "로컬 경로 입력은 개발 환경에서 ENABLE_LOCAL_PATH_INGEST=1일 때만 쓸 수 있습니다. 운영에서는 항상 꺼져 있습니다.";
