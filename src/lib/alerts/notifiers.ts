import { log } from "../log";

/**
 * 알림 전달 어댑터 (ADR-007). 알림은 `alerts` 발신함에 쌓이고 `alerts.dispatch` 작업이 이 어댑터로 보낸다.
 *  - log: 구조화 로그로만 남긴다(개발 기본, 제목·등급만 — 본문과 수신자는 로그에 쓰지 않는다).
 *  - ses: Amazon SES 메일(운영). **미검증**: AWS 계정이 없어 실제 발송은 해 보지 못했고 요청 형태만 계약 테스트로 확인했다.
 * ALERT_PROVIDER = log | ses. 운영은 지정 필수·ses만. 수신자는 ALERT_RECIPIENTS(쉼표, 주·부 담당) — 값은 로그에 남기지 않는다.
 */
export type AlertMessage = { subject: string; body: string; severity: "P1" | "P3"; kind: string };
export interface Notifier {
  readonly name: "log" | "ses";
  send(msg: AlertMessage, recipients: string[]): Promise<void>;
}

export const logNotifier: Notifier = {
  name: "log",
  async send(msg) {
    log.warn("alert", { kind: msg.kind, severity: msg.severity });
  },
};

type SesSend = (command: unknown) => Promise<unknown>;

export function sesNotifier(opts: { send?: SesSend } = {}): Notifier {
  return {
    name: "ses",
    async send(msg, recipients) {
      const from = process.env.SES_FROM;
      if (!from) throw new Error("SES_FROM이 설정되지 않았습니다.");
      if (!recipients.length) throw new Error("알림 수신자(ALERT_RECIPIENTS)가 없습니다.");
      const input = {
        FromEmailAddress: from,
        Destination: { ToAddresses: recipients },
        Content: { Simple: { Subject: { Data: msg.subject, Charset: "UTF-8" }, Body: { Text: { Data: msg.body, Charset: "UTF-8" } } } },
      };
      if (opts.send) {
        await opts.send({ op: "SendEmail", input });
        return;
      }
      if (!process.env.AWS_REGION) throw new Error("AWS_REGION이 설정되지 않았습니다.");
      const sdk = await import("@aws-sdk/client-sesv2");
      await new sdk.SESv2Client({ region: process.env.AWS_REGION }).send(new sdk.SendEmailCommand(input));
    },
  };
}

let override: Notifier | null = null;
/** 테스트 전용 */
export function __setNotifier(n: Notifier | null) {
  if (!process.env.VITEST) throw new Error("__setNotifier는 테스트에서만 쓸 수 있습니다.");
  override = n;
}

export function getNotifier(): Notifier {
  if (override) return override;
  const prod = process.env.NODE_ENV === "production";
  const name = process.env.ALERT_PROVIDER?.trim() || (prod ? undefined : "log");
  if (name === "ses") return sesNotifier();
  if (name === "log") {
    if (prod) throw new Error("운영에서는 log 알림 어댑터를 쓸 수 없습니다(메일이 나가지 않음). ALERT_PROVIDER=ses로 설정하세요.");
    return logNotifier;
  }
  throw new Error("ALERT_PROVIDER가 설정되지 않았거나 알 수 없는 값입니다 (log | ses).");
}

export const alertRecipients = () => (process.env.ALERT_RECIPIENTS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
