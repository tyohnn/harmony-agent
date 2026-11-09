"use client";

import { useState, type ReactNode } from "react";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Button } from "@os-playground/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@os-playground/ui/components/sheet";
import { Spinner } from "@os-playground/ui/components/spinner";
import { CircleCheck, Copy, RefreshCw, X } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { authName, challengePreview, checkedLabel, domainBadge, serverJson, toolsBadge } from "@/lib/mcp-tab";
import type { DevConnectorRow } from "@/lib/store";

/**
 * 「MCP 서버 연결」 시트. ChatGPT 의 MCP 탭처럼 서버 주소 · 인증 · `mcp.json` 의 서버 줄을 보이고, 다시 스캔과 도메인 확인을 한다.
 * 커넥터가 아직 없으면 이 서버 주소로 등록하는 단추가 선다.
 *
 * ⚠ 주소 · 인증 · 고급 인증 설정(CIMD · OAuth 클라이언트)은 묶음의 `mcp.json` 이 정해 여기서 고치지 않는다.
 * ⚠ 도메인 확인은 도전 주소(비우면 MCP 서버의 origin, ChatGPT 의 Challenge Base URL 과 같다)의 잘 알려진 주소에 토큰을 글 그대로 두는 것이다.
 *    도전 주소는 확인하기 전에만 고르고, 확인한 뒤에는 다시 스캔 · 제출이 같은 주소로 다시 확인한다.
 */
interface ConnectSheetProps
{
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
    readonly url: string;
    readonly row: DevConnectorRow | undefined;
    readonly busy: "scan" | "verify" | "register" | null;
    readonly note: string | null;
    readonly onScan: () => void;
    readonly onVerify: (base: string) => void;
    readonly onRegister: () => void;
}

function CopyButton({ text, label }: { readonly text: string; readonly label: string })
{
    const [copied, setCopied] = useState(false);

    return (
        <Button variant="ghost" size="icon-sm" aria-label={copied ? `${label} 복사했어요` : `${label} 복사하기`} onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined)}>
            {copied ? <CircleCheck /> : <Copy />}
        </Button>
    );
}

/** 도메인 증명의 한 줄(주소 · 토큰). 값과 복사 단추 */
function ProofRow({ label, value, slot }: { readonly label: string; readonly value: string; readonly slot?: string })
{
    return (
        <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-muted-foreground">{label}</span>
                <code data-slot={slot} className="break-all text-[length:var(--ui-text-xs)]">{value}</code>
            </div>
            <CopyButton text={value} label={label} />
        </div>
    );
}

function Section({ title, children }: { readonly title: string; readonly children: ReactNode })
{
    return (
        <section aria-label={title} className="flex flex-col gap-3">
            <h3 className="text-[length:var(--ui-text-md)] font-medium">{title}</h3>
            {children}
        </section>
    );
}

export function ConnectSheet({ open, onOpenChange, url, row, busy, note, onScan, onVerify, onRegister }: ConnectSheetProps)
{
    const domain = domainBadge(row);
    const tools = toolsBadge(row?.scan);
    const json = serverJson(url);
    const verified = row?.connector.status === "verified";
    const [base, setBase] = useState(row?.connector.challengeBase ?? "");
    const preview = row === undefined ? undefined : verified ? { url: row.challenge.url } : challengePreview(url, base, row.challenge.url);

    return (
        <Sheet open={open} onOpenChange={(value) => onOpenChange(value)}>
            <SheetContent side="right" showCloseButton={false} className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
                <SheetHeader className="flex-row items-center justify-between border-b px-6 py-4">
                    <SheetTitle>MCP 서버 연결</SheetTitle>
                    <SheetClose render={<Button variant="outline" size="sm" />}>닫기</SheetClose>
                </SheetHeader>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <div className="flex flex-col gap-6 px-6 py-6 text-[length:var(--ui-text-sm)]">
                        <span className="flex flex-wrap gap-2" data-slot="connect-badges">
                            <StatusBadge tone={domain.tone} label={domain.label} />
                            {row === undefined ? null : <StatusBadge tone={tools.tone} label={tools.label} />}
                        </span>
                        <Field>
                            <FieldLabel htmlFor="mcp-url">MCP 서버 주소</FieldLabel>
                            <Input id="mcp-url" readOnly value={url} />
                        </Field>
                        <Field>
                            <FieldLabel htmlFor="mcp-auth">인증</FieldLabel>
                            <Input id="mcp-auth" readOnly value={row === undefined ? "등록하면 스캔해서 알아내요" : authName(row.connector.auth.type)} />
                        </Field>
                        <Section title="인증 설정">
                            <p className="text-muted-foreground">고급 인증(CIMD · OAuth 클라이언트)은 묶음의 <code className="rounded bg-muted px-1">mcp.json</code>에서 읽어요. 클라이언트 비밀은 묶음에 넣지 마세요.</p>
                            <div className="overflow-hidden rounded-xl border">
                                <div className="flex items-center justify-between border-b px-4 py-2">
                                    <span className="text-muted-foreground">JSON</span>
                                    <CopyButton text={json} label="JSON" />
                                </div>
                                <pre className="overflow-x-auto bg-muted/40 px-4 py-3 text-[length:var(--ui-text-xs)]"><code>{json}</code></pre>
                            </div>
                        </Section>
                        {row === undefined
                            ? (
                                <Section title="등록">
                                    <p className="text-muted-foreground">등록하면 도구를 읽고 도메인을 확인할 수 있어요.</p>
                                    <div><Button onClick={onRegister} disabled={busy !== null}>{busy === "register" ? <Spinner /> : null}등록하기</Button></div>
                                </Section>
                            )
                            : (
                                <>
                                    <div className="flex flex-col gap-3">
                                        <span className="flex items-center gap-3">
                                            <Button variant="outline" size="sm" onClick={onScan} disabled={busy !== null}>
                                                {busy === "scan" ? <Spinner /> : <RefreshCw />}
                                                다시 스캔
                                            </Button>
                                            {busy === "scan" ? <span role="status" className="text-muted-foreground">도구를 읽는 중이에요</span> : null}
                                        </span>
                                    </div>
                                    <Section title="도메인 확인">
                                        <span className="flex items-center gap-2 font-medium" data-slot="domain-status">
                                            {verified ? <CircleCheck className="size-4 text-success" /> : <X className="size-4 text-destructive" />}
                                            {verified ? "도메인을 확인했어요" : "도메인을 아직 확인하지 않았어요"}
                                        </span>
                                        <p className="text-muted-foreground">{verified ? "확인에 쓴 값이에요. 다시 스캔하거나 제출할 때 다시 확인하니 파일을 지우지 말고 그대로 두세요." : "서버가 아래 주소에서 토큰을 그대로 내려 주면 확인돼요."}</p>
                                        {verified && row.connector.verifiedAt !== undefined ? <p className="text-muted-foreground" data-slot="domain-checked">마지막 확인: {checkedLabel(row.connector.verifiedAt)}</p> : null}
                                        {verified
                                            ? null
                                            : (
                                                <Field>
                                                    <FieldLabel htmlFor="challenge-base">도전 주소 (선택)</FieldLabel>
                                                    <Input id="challenge-base" value={base} onChange={(event) => setBase(event.target.value)} placeholder="https://example.com" autoComplete="off" />
                                                    <FieldDescription>MCP 서버의 상위 도메인에 토큰을 두려면 적어 주세요. 비우면 MCP 서버 주소를 써요.</FieldDescription>
                                                    {preview?.problem === undefined ? null : <ErrorText size="sm">{preview.problem}</ErrorText>}
                                                </Field>
                                            )}
                                        <div data-slot="domain-proof" className="flex flex-col gap-3 rounded-xl border px-4 py-3">
                                            <ProofRow label="주소" value={preview?.url ?? row.challenge.url} />
                                            <ProofRow label="토큰" value={row.challenge.token} slot="challenge-token" />
                                        </div>
                                        {verified ? null : <div><Button onClick={() => onVerify(base)} disabled={busy !== null || preview?.problem !== undefined}>{busy === "verify" ? <Spinner /> : null}도메인 확인</Button></div>}
                                    </Section>
                                </>
                            )}
                        {note === null ? null : <p role="status" className="text-muted-foreground">{note}</p>}
                    </div>
                </div>
            </SheetContent>
        </Sheet>
    );
}
