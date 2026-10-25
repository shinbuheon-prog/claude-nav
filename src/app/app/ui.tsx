"use client";

import { useActionState, useState, useTransition } from "react";
import { askAction, tenantContextAction, tenantContextRetireAction, tenantDiscardInquiryAction, tenantFaqAction, type ActionResult, type AskState } from "../actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { translator, type Locale } from "@/lib/i18n";
import type { MessageKey } from "@/lib/i18n/ko";

/** 고객 화면의 클라이언트 조각들 (S3). 문자열은 전부 i18n 사전에서 온다. */

const TIER_KEY: Record<string, MessageKey> = { A: "result.tier.A", B: "result.tier.B", C: "result.tier.C", D: "result.tier.D" };
const STAGE_KEY: Record<string, MessageKey> = { cached: "result.stage.cached", faq_direct: "result.stage.faq_direct", generated: "result.stage.generated", unanswerable: "result.stage.unanswerable", error: "result.stage.error" };

export function AskScreen({ locale, quick, plan, planLabel }: { locale: Locale; quick: string[]; plan: string | null; planLabel: string | null }) {
  const t = translator(locale);
  const [state, act, pending] = useActionState<AskState, FormData>(askAction, null);
  const [question, setQuestion] = useState("");
  const r = state?.result;
  return (
    <div className="grid gap-4 md:grid-cols-[1fr_300px]">
      <div className="space-y-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-base">{t("ask.title")}</CardTitle>
            <Badge variant="outline">{t("ask.note.approvedOnly")}</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <form action={act} className="space-y-2">
              <Textarea name="question" rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t("ask.placeholder")} />
              {plan && <input type="hidden" name="plan" value={plan} />}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" disabled={pending || question.trim().length < 2}>{pending ? t("ask.submitting") : t("ask.submit")}</Button>
                {planLabel && <span className="text-xs text-muted-foreground">{t("ask.plan.auto", { plan: planLabel })}</span>}
              </div>
              {state?.error && <p className="text-sm text-destructive">{state.error}</p>}
            </form>
            {quick.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs text-muted-foreground">{t("ask.quickstart")}</div>
                <div className="flex flex-wrap gap-2">
                  {quick.map((q) => (
                    <button key={q} type="button" onClick={() => setQuestion(q)} className="rounded border px-2 py-1 text-left text-xs hover:bg-muted">{q}</button>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        {r ? <AnswerCard locale={locale} r={r} /> : (
          <div className="rounded border border-dashed py-10 text-center">
            <div className="font-medium">{t("ask.empty.title")}</div>
            <p className="mx-auto max-w-md text-sm text-muted-foreground">{t("ask.empty.body")}</p>
          </div>
        )}
      </div>
      <Basis locale={locale} />
    </div>
  );
}

function Basis({ locale }: { locale: Locale }) {
  const t = translator(locale);
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{t("basis.title")}</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {(["1", "2", "3"] as const).map((n) => (
          <div key={n} className="flex gap-3">
            <span className="text-xs tabular-nums text-muted-foreground">0{n}</span>
            <div>
              <div className="font-medium">{t(`basis.${n}.title`)}</div>
              <div className="text-xs text-muted-foreground">{t(`basis.${n}.body`)}</div>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function AnswerCard({ locale, r }: { locale: Locale; r: NonNullable<AskState>["result"] & object }) {
  const t = translator(locale);
  const ok = r.stage === "faq_direct" || r.stage === "generated" || r.stage === "cached";
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center gap-2 space-y-0 pb-2">
        <Badge variant={ok ? "default" : "destructive"}>{t(STAGE_KEY[r.stage] ?? "result.stage.error")}</Badge>
        {r.tier && <Badge variant={r.tier === "A" ? "default" : r.tier === "B" ? "secondary" : "outline"}>{t(TIER_KEY[r.tier])}</Badge>}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="whitespace-pre-wrap">{r.answer}</p>
        {!ok && <p className="text-xs text-muted-foreground">{t("result.unanswerable.hint")}</p>}
        {r.notice && <p className="text-xs text-amber-700">{r.notice}</p>}
        {r.context && r.context.length > 0 && (
          <div className="rounded border border-sky-300 bg-sky-50 p-2 text-xs text-sky-900">
            <div className="mb-1 font-medium">{t("result.context")}</div>
            {r.context.map((c) => <div key={c.id}>· <b>{c.title}</b> — {c.body}</div>)}
          </div>
        )}
        {r.citations.length > 0 && (
          <div className="rounded border p-2 text-xs">
            <div className="mb-1 font-medium">{t("result.sources")}</div>
            {r.citations.map((c) => (
              <div key={c.n} className="py-0.5">
                [{c.n}] {c.kind === "official" ? `${c.filename ?? ""} › ${c.headingPath ?? c.title}` : c.title}{" "}
                {c.tier && <Badge variant="outline" className="mr-1">{c.tier}</Badge>}
                {c.kind === "official" ? (
                  <div className="ml-4 text-muted-foreground">
                    <span className="italic">{t("result.source.excerpt")}</span>{c.url && <a className="ml-2 underline" href={c.url} target="_blank" rel="noreferrer">{t("result.source.open")}</a>}
                    {c.excerpt && <p className="mt-0.5 whitespace-pre-wrap border-l pl-2">{c.excerpt}</p>}
                  </div>
                ) : (
                  <span className="text-muted-foreground">
                    · {t("result.source.meta", { validFrom: c.validFrom ?? "—" })}
                    {c.verifiedAt ? ` · ${t("result.source.verified", { verifiedAt: c.verifiedAt })}` : ""}
                    {c.reconfirmPending ? ` · ${t("result.source.reconfirm")}` : ""}
                  </span>
                )}
                {c.officialRefs.length > 0 && (
                  <div className="ml-4 text-muted-foreground">
                    {t("result.source.official")}: {c.officialRefs.map((o) => <a key={o.code} className="mr-2 underline" href={o.url} target="_blank" rel="noreferrer">{o.title}</a>)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ───────── 관리자 ─────────

export type InboxItem = { id: string; question: string; createdAt: string };

export function AdminInbox({ locale, items, categories }: { locale: Locale; items: InboxItem[]; categories: readonly string[] }) {
  const t = translator(locale);
  if (items.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{t("admin.inbox.empty")}</p>;
  return <div className="space-y-3">{items.map((i) => <InboxCard key={i.id} locale={locale} item={i} categories={categories} />)}</div>;
}

function InboxCard({ locale, item, categories }: { locale: Locale; item: InboxItem; categories: readonly string[] }) {
  const t = translator(locale);
  const [state, act, pending] = useActionState<ActionResult | null, FormData>(tenantFaqAction, null);
  const [busy, start] = useTransition();
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const done = (state?.ok || msg?.ok) ?? false;
  return (
    <Card className={done ? "opacity-60" : ""}>
      <CardContent className="space-y-2 py-4">
        <div className="flex items-start justify-between gap-2">
          <div className="font-medium">{item.question}</div>
          <span className="shrink-0 text-xs text-muted-foreground">{item.createdAt}</span>
        </div>
        {!done && (
          <form action={act} className="space-y-2">
            <input type="hidden" name="inquiryId" value={item.id} />
            <input type="hidden" name="question" value={item.question} />
            <Textarea name="answer" rows={3} placeholder={t("admin.answer.placeholder")} required />
            <div className="flex flex-wrap items-center gap-2">
              <select name="category" defaultValue="" className="rounded border bg-background px-2 py-1 text-xs">
                <option value="">{t("admin.answer.category")}</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <Button type="submit" size="sm" disabled={pending}>{pending ? t("admin.faq.submitting") : t("admin.inbox.answer")}</Button>
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("admin.inbox.discard.note")} className="h-8 max-w-[200px] text-xs" />
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => start(async () => setMsg(await tenantDiscardInquiryAction(item.id, note)))}>{t("admin.inbox.discard")}</Button>
            </div>
          </form>
        )}
        {(state || msg) && <p className={`text-xs ${(state ?? msg)!.ok ? "text-green-700" : "text-destructive"}`}>{(state ?? msg)!.message}</p>}
      </CardContent>
    </Card>
  );
}

export function TenantFaqForm({ locale, categories }: { locale: Locale; categories: readonly string[] }) {
  const t = translator(locale);
  const [state, act, pending] = useActionState<ActionResult | null, FormData>(tenantFaqAction, null);
  return (
    <form action={act} className="space-y-2">
      <Input name="question" placeholder={t("admin.faq.question")} required />
      <Textarea name="answer" rows={4} placeholder={t("admin.faq.answer")} required />
      <div className="flex flex-wrap items-center gap-2">
        <select name="category" defaultValue="" className="rounded border bg-background px-2 py-1 text-xs">
          <option value="">{t("admin.answer.category")}</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <Button type="submit" size="sm" disabled={pending}>{pending ? t("admin.faq.submitting") : t("admin.faq.submit")}</Button>
        {state && <span className={`text-xs ${state.ok ? "text-green-700" : "text-destructive"}`}>{state.message}</span>}
      </div>
    </form>
  );
}

type ContextRow = { id: string; kind: string; title: string; body: string; synonyms: string[]; english: string[]; createdAt: string };

/** F11: 사내 컨텍스트(용어·규칙) 작성 폼. 개정은 기존 행의 "개정" 버튼이 supersedes를 채워 같은 폼을 쓴다. */
export function ContextForm({ locale, supersedes, initial, onDone }: { locale: Locale; supersedes?: string; initial?: Partial<ContextRow>; onDone?: () => void }) {
  const t = translator(locale);
  const [state, act, pending] = useActionState<ActionResult | null, FormData>(tenantContextAction, null);
  const [kind, setKind] = useState(initial?.kind ?? "rule");
  return (
    <form action={act} className="space-y-2" onSubmit={() => onDone?.()}>
      {supersedes && <input type="hidden" name="supersedes" value={supersedes} />}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1">{t("admin.context.kind")}
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded border bg-background px-2 py-1">
            <option value="rule">{t("admin.context.kind.rule")}</option>
            <option value="glossary">{t("admin.context.kind.glossary")}</option>
            <option value="decision">{t("admin.context.kind.decision")}</option>
            <option value="member">{t("admin.context.kind.member")}</option>
          </select>
        </label>
        <Input name="title" placeholder={t("admin.context.titleField")} defaultValue={initial?.title ?? ""} required className="max-w-md" />
      </div>
      <Textarea name="body" rows={3} placeholder={t("admin.context.body")} defaultValue={initial?.body ?? ""} required />
      {kind === "glossary" && (
        <div className="grid gap-2 md:grid-cols-2">
          <Input name="synonyms" placeholder={t("admin.context.synonyms")} defaultValue={(initial?.synonyms ?? []).join(", ")} />
          <Input name="english" placeholder={t("admin.context.english")} defaultValue={(initial?.english ?? []).join(", ")} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Input name="source" placeholder={t("admin.context.source")} className="max-w-md" />
        <Button type="submit" size="sm" disabled={pending}>{pending ? t("admin.context.submitting") : t("admin.context.submit")}</Button>
        {state && <span className={`text-xs ${state.ok ? "text-green-700" : "text-destructive"}`}>{state.message}</span>}
      </div>
    </form>
  );
}

export function ContextList({ locale, rows }: { locale: Locale; rows: ContextRow[] }) {
  const t = translator(locale);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!rows.length) return <p className="text-xs text-muted-foreground">{t("admin.context.empty")}</p>;
  return (
    <div className="space-y-2 text-xs">
      {rows.map((r) => (
        <div key={r.id} className="rounded border p-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">{t(`admin.context.kind.${r.kind}` as Parameters<typeof t>[0])}</Badge>
            <span className="font-medium">{r.title}</span>
            {r.synonyms.length > 0 && <span className="text-muted-foreground">({r.synonyms.join(", ")})</span>}
            {r.english.length > 0 && <span className="text-muted-foreground">EN: {r.english.join(", ")}</span>}
            <span className="ml-auto flex gap-2">
              <button type="button" className="underline" onClick={() => setEditing(editing === r.id ? null : r.id)}>{t("admin.context.supersede")}</button>
              <button type="button" className="underline text-muted-foreground" disabled={busy} onClick={() => start(async () => { await tenantContextRetireAction(r.id); })}>{t("admin.context.retire")}</button>
            </span>
          </div>
          <p className="mt-1 whitespace-pre-wrap">{r.body}</p>
          {editing === r.id && <div className="mt-2 border-t pt-2"><ContextForm locale={locale} supersedes={r.id} initial={r} onDone={() => setEditing(null)} /></div>}
        </div>
      ))}
    </div>
  );
}
