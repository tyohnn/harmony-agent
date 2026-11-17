"use client";

import { use, useEffect, useState } from "react";
import { Schema } from "effect";

import { StatCard, StatGrid } from "@os-playground/blocks/stat-card";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Switch } from "@os-playground/ui/components/switch";

import { ConversationsView, messageBody, messageHead, type SharedSessionView } from "@/lib/conversations";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 앱 하나의 메시지(7d-3). 「개발자에게 세션 보여 주기」를 켠 조직의 세션을 읽고 거른다. 요약(공유한 조직 · 세션 · 사용자 메시지 · 도구 실패) →
 * 도구마다 호출된 수 → 세션마다의 세션다.
 *
 * ⚠ **항상 가명이다.** 조직은 `조직 1a2b3c`, 사람과 에이전트는 개발자 기록의 가명이다. 세션의 범위는 그 조직에서 앱이 가진 `conversation.read` 다.
 * ⚠ 공유를 켠 조직이 없으면 왜 비었는지를 적는다. 개발자가 할 수 있는 것은 사용자에게 공유를 부탁하는 것뿐이다.
 * ⚠ 거르기는 창구가 한다(`?tool=` · `?failed=1` · `?q=`). 텍스트는 칠 때마다 호출하지 않고 칸을 떠나거나 Enter 를 누를 때 호출한다.
 */
const time = (iso: string): string => new Date(iso).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });

/** 세션에서 평가 케이스로 담을 것: 사람의 첫 메시지와 그 세션이 호출한 도구(7d-4) */
const caseOf = (session: SharedSessionView): { readonly prompt: string; readonly expectTools: ReadonlyArray<string> } | undefined =>
{
    const first = session.messages.find((message) => message.role === "user");

    return first === undefined || first.role !== "user" ? undefined : { prompt: first.text, expectTools: [...new Set(session.messages.flatMap((message) => (message.role === "tool" ? [message.tool] : [])))] };
};

function SessionCard({ appId, session }: { readonly appId: string; readonly session: SharedSessionView })
{
    const [note, setNote] = useState<string | null>(null);
    const picked = caseOf(session);

    const keep = (): void =>
    {
        if (picked === undefined)
        {
            return;
        }

        void send(Schema.Unknown, paths.appEvalCasesApi(appId), json("POST", { kind: "positive", prompt: picked.prompt, expectTools: picked.expectTools, source: "message" })).then((sent) => setNote(sent.ok ? "평가 세트에 담았어요." : sent.error));
    };

    return (
        <li data-shared-session={session.session_id}>
            <Card className="gap-3 px-4 py-4">
                <span className="flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <Badge variant="outline">{session.org}</Badge>
                    {session.person === undefined ? null : <span>{session.person}</span>}
                    {session.agent === undefined ? null : <span className="text-muted-foreground">· {session.agent}</span>}
                    <span className="ml-auto text-muted-foreground">{time(session.started_at)}</span>
                    {picked === undefined ? null : <Button variant="outline" size="sm" onClick={keep}>평가 세트에 담기</Button>}
                </span>
                {note === null ? null : <p role="status" className="text-[length:var(--ui-text-xs)]">{note}</p>}
                <ol aria-label="세션" className="flex flex-col gap-2">
                    {session.messages.map((message, index) => (
                        <li key={index} data-role={message.role} className="flex flex-col gap-0.5 rounded-md bg-muted/40 px-3 py-2">
                            <span className={message.role === "tool" && message.is_error === true ? "text-[length:var(--ui-text-xs)] text-destructive" : "text-[length:var(--ui-text-xs)] text-muted-foreground"}>{messageHead(message)}</span>
                            <span className="whitespace-pre-wrap break-words text-[length:var(--ui-text-sm)]">{messageBody(message)}</span>
                        </li>
                    ))}
                </ol>
            </Card>
        </li>
    );
}

export function Messages({ params }: { readonly params: Promise<{ appId: string }> })
{
    const { appId } = use(params);
    const [tool, setTool] = useState("");
    const [failedOnly, setFailedOnly] = useState(false);
    const [draft, setDraft] = useState("");
    const [query, setQuery] = useState("");
    const [data, setData] = useState<ConversationsView | null | undefined>(undefined);
    const [tools, setTools] = useState<ReadonlyArray<string>>([]);

    useEffect(() =>
    {
        void read(ConversationsView, paths.appConversationsApi(appId, { tool, failedOnly, query })).then((found) =>
        {
            setData(found ?? null);

            if (found !== undefined && tool === "" && !failedOnly && query === "")
            {
                setTools(found.insights.tools.map((row) => row.tool));
            }
        });
    }, [appId, tool, failedOnly, query]);

    if (data === undefined)
    {
        return null;
    }

    if (data === null)
    {
        return <ErrorText>메시지를 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    const { insights } = data;

    return (
        <div className="flex flex-col gap-4" data-slot="messages">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                설치한 조직 {data.installs}곳 가운데 {data.sharing}곳이 세션을 보여 주고 있어요. 이름은 가려져요.
            </p>
            {data.sharing === 0
                ? <Card className="px-4 py-4 text-[length:var(--ui-text-sm)]">세션을 보여 주는 조직이 아직 없어요. 조직이 「개발자에게 세션 보여 주기」를 켜면 여기에 보여요.</Card>
                : (
                    <>
                        <div role="group" aria-label="거르기" className="flex flex-wrap items-center gap-3">
                            <NativeSelect aria-label="도구" value={tool} onChange={(event) => setTool(event.target.value)}>
                                <NativeSelectOption value="">모든 도구</NativeSelectOption>
                                {tools.map((name) => <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>)}
                            </NativeSelect>
                            <label className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                                <Switch checked={failedOnly} onCheckedChange={setFailedOnly} aria-label="실패한 세션만" />
                                실패한 세션만
                            </label>
                            <Input
                                aria-label="세션에서 찾기"
                                placeholder="세션에서 찾기"
                                className="w-56"
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                onBlur={() => setQuery(draft)}
                                onKeyDown={(event) =>
                                {
                                    if (event.key === "Enter")
                                    {
                                        setQuery(draft);
                                    }
                                }}
                            />
                        </div>
                        <StatGrid columns={4}>
                            <StatCard label="조직" value={String(insights.orgs)} />
                            <StatCard label="세션" value={String(insights.sessions)} />
                            <StatCard label="사용자 메시지" value={String(insights.userTurns)} />
                            <StatCard label="도구 실패" value={String(insights.failedCalls)} description={`도구 호출 ${insights.toolCalls}번`} />
                        </StatGrid>
                        {insights.tools.length === 0
                            ? null
                            : (
                                <Card className="gap-2 px-4 py-4">
                                    <h2 className="font-medium">세션에서 호출된 도구</h2>
                                    <ul aria-label="세션에서 호출된 도구" className="flex flex-wrap gap-2">
                                        {insights.tools.map((row) => <li key={row.tool}><Badge variant={row.failures > 0 ? "destructive" : "secondary"}>{row.tool} · {row.calls}번{row.failures > 0 ? ` · 실패 ${row.failures}` : ""}</Badge></li>)}
                                    </ul>
                                </Card>
                            )}
                        {data.sessions.length === 0
                            ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">조건에 맞는 세션이 없어요.</p>
                            : <ul aria-label="공유된 세션" className="flex flex-col gap-3">{data.sessions.map((session) => <SessionCard key={session.session_id} appId={appId} session={session} />)}</ul>}
                    </>
                )}
        </div>
    );
}
