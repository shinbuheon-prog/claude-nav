import { ObjectNotFoundError, type ObjectStore } from "./types";

/**
 * Amazon S3 저장소 — 운영 기본. **미검증**: AWS 계정이 없어 실제 호출을 해 보지 못했고, 요청 형태는 계약 테스트(가짜 클라이언트)로만 확인했다.
 * 버킷은 S3_BUCKET_UPLOADS, 리전은 AWS_REGION 하나, KMS 키는 S3_KMS_KEY_ID(없으면 버킷 기본 암호화). 버저닝·수명주기는 IaC(B7)가 설정한다.
 */
type Send = (command: unknown) => Promise<{ Body?: { transformToByteArray(): Promise<Uint8Array> }; Contents?: { Key?: string }[]; IsTruncated?: boolean; NextContinuationToken?: string }>;

export function s3Store(opts: { send?: Send; bucket?: string } = {}): ObjectStore {
  const bucket = () => {
    const b = opts.bucket ?? process.env.S3_BUCKET_UPLOADS;
    if (!b) throw new Error("S3_BUCKET_UPLOADS가 설정되지 않았습니다.");
    return b;
  };
  async function call(make: (sdk: typeof import("@aws-sdk/client-s3")) => unknown, plain: (name: string) => unknown) {
    if (opts.send) return opts.send(plain("") as never);
    if (!process.env.AWS_REGION) throw new Error("AWS_REGION이 설정되지 않았습니다.");
    const sdk = await import("@aws-sdk/client-s3");
    const client = new sdk.S3Client({ region: process.env.AWS_REGION });
    return client.send(make(sdk) as never) as ReturnType<Send>;
  }
  const isMissing = (e: unknown) => {
    const x = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    return x?.name === "NoSuchKey" || x?.name === "NotFound" || x?.$metadata?.httpStatusCode === 404;
  };
  const sse = () => (process.env.S3_KMS_KEY_ID ? { ServerSideEncryption: "aws:kms" as const, SSEKMSKeyId: process.env.S3_KMS_KEY_ID } : {});
  return {
    name: "s3",
    async put(key, body, o) {
      const input = { Bucket: bucket(), Key: key, Body: body, ContentType: o?.contentType, ...sse() };
      await call((sdk) => new sdk.PutObjectCommand(input), () => ({ op: "PutObject", input }));
    },
    async get(key) {
      const input = { Bucket: bucket(), Key: key };
      try {
        const r = await call((sdk) => new sdk.GetObjectCommand(input), () => ({ op: "GetObject", input }));
        if (!r.Body) throw new ObjectNotFoundError(key);
        return Buffer.from(await r.Body.transformToByteArray());
      } catch (e) {
        if (isMissing(e)) throw new ObjectNotFoundError(key);
        throw e;
      }
    },
    async exists(key) {
      const input = { Bucket: bucket(), Key: key };
      try {
        await call((sdk) => new sdk.HeadObjectCommand(input), () => ({ op: "HeadObject", input }));
        return true;
      } catch (e) {
        if (isMissing(e)) return false;
        throw e;
      }
    },
    async delete(key) {
      const input = { Bucket: bucket(), Key: key };
      await call((sdk) => new sdk.DeleteObjectCommand(input), () => ({ op: "DeleteObject", input }));
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const input = { Bucket: bucket(), Prefix: prefix, ContinuationToken: token };
        const r = await call((sdk) => new sdk.ListObjectsV2Command(input), () => ({ op: "ListObjectsV2", input }));
        for (const c of r.Contents ?? []) if (c.Key) keys.push(c.Key);
        token = r.IsTruncated ? r.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },
  };
}
