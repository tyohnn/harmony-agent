"use client";

import { useState, type ReactNode } from "react";

import { StatusBadge } from "@os-playground/blocks/status-badge";
import { Button } from "@os-playground/ui/components/button";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from "@os-playground/ui/components/sheet";
import { Spinner } from "@os-playground/ui/components/spinner";
import { CircleCheck, Copy, RefreshCw, X } from "@os-playground/ui/icons";

import { authName, domainBadge, serverJson, toolsBadge } from "@/lib/mcp-tab";
import type { DevConnectorRow } from "@/lib/store";

/**
 * 「MCP 서버 연결」 시트. ChatGPT 의 MCP 탭처럼 서버 주소 · 인증 · `mcp.json` 의 서버 줄을 보이고, 다시 스캔과 도메인 확인을 한다.
 * 커넥터가 아직 없으면 이 서버 주소로 등록하는 단추가 선다.
 *
 * ⚠ 주소 · 인증 · 고급 인증 설정(CIMD · OAuth 클라이언트)은 묶음의 `mcp.json` 이 정해 여기서 고치지 않는다.
 * ⚠ 도메인 확인은 커넥터 호스트의 잘 알려진 주소에 토큰을 글 그대로 두는 것이다. 도전 주소는 커넥터마다 하나로 정해져 있다.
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
    readonly onVerify: () => void;
    readonly onRegister: () => void;
}

function CopyButton({ text, label }: { readonly text: string; readonly label: string })
{
    const [copied, setCopied] = useState(false);

    return (
        <Button variant="ghost" size="icon-sm" aria-label={copied ? `${label} 복사했어요` : `${label} 복사`} onClick={() => void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined)}>
            {copied ? <CircleCheck /> : <Copy />}
        </Button>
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
                        <Section title="설정">
                            <p className="text-muted-foreground">CIMD 와 OAuth 클라이언트 같은 고급 인증 설정은 묶음의 <code className="rounded bg-muted px-1">mcp.json</code> 에서 읽어요. 클라이언트 비밀은 묶음에 두지 않아요.</p>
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
                                <Section title="커넥터 등록">
                                    <p className="text-muted-foreground">이 서버 주소로 커넥터를 등록하면 도구를 스캔하고 도메인을 확인할 수 있어요.</p>
                                    <div><Button onClick={onRegister} disabled={busy !== null}>{busy === "register" ? <Spinner /> : null}커넥터 등록</Button></div>
                                </Section>
                            )
                            : (
                                <>
                                    <div className="flex flex-col gap-3">
                                        <p className="text-muted-foreground">다시 스캔하면 도구 목록과 주석을 새로 읽고, 다음 심사 검사에도 그 결과를 써요.</p>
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
                                        {verified
                                            ? null
                                            : (
                                                <>
                                                    <p className="text-muted-foreground">아래 주소가 토큰을 글 그대로 보여 주면 확인돼요. 제출하려면 도메인을 확인해야 해요.</p>
                                                    <div className="flex flex-col gap-3 rounded-xl border px-4 py-3">
                                                        <div className="flex items-start gap-2">
                                                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                                                                <span className="text-muted-foreground">주소</span>
                                                                <code className="break-all text-[length:var(--ui-text-xs)]">{row.challenge.url}</code>
                                                            </div>
                                                            <CopyButton text={row.challenge.url} label="주소" />
                                                        </div>
                                                        <div className="flex items-start gap-2">
                                                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                                                                <span className="text-muted-foreground">토큰</span>
                                                                <code data-slot="challenge-token" className="break-all text-[length:var(--ui-text-xs)]">{row.challenge.token}</code>
                                                            </div>
                                                            <CopyButton text={row.challenge.token} label="토큰" />
                                                        </div>
                                                    </div>
                                                    <div><Button onClick={onVerify} disabled={busy !== null}>{busy === "verify" ? <Spinner /> : null}도메인 확인</Button></div>
                                                </>
                                            )}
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
