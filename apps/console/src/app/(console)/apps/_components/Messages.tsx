"use client";

import { use, useEffect, useState } from "react";

import { StatCard, StatGrid } from "@os-playground/blocks/stat-card";
import { Badge } from "@os-playground/ui/components/badge";
import { Card } from "@os-playground/ui/components/card";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Switch } from "@os-playground/ui/components/switch";

import { ConversationsView, messageBody, messageHead, type SharedSessionView } from "@/lib/conversations";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";

/**
 * 앱 하나의 메시지(7d-3). 「개발자에게 대화 보여 주기」를 켠 조직의 대화를 읽고 거른다. 요약(공유한 조직 · 세션 · 사람의 말 · 도구 실패) →
 * 도구마다 불린 수 → 세션마다의 대화다.
 *
 * ⚠ **늘 가명이다.** 조직은 `조직 1a2b3c`, 사람과 에이전트는 개발자 기록의 가명이다. 대화의 범위는 그 조직에서 앱이 가진 `conversation.read` 다.
 * ⚠ 공유를 켠 조직이 없으면 왜 비었는지를 적는다. 개발자가 할 수 있는 것은 사용자에게 공유를 부탁하는 것뿐이다.
 * ⚠ 거르기는 창구가 한다(`?tool=` · `?failed=1` · `?q=`). 글은 칠 때마다 부르지 않고 칸을 떠나거나 Enter 를 누를 때 부른다.
 */
const time = (iso: string): string => new Date(iso).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });

function SessionCard({ session }: { readonly session: SharedSessionView })
{
    return (
        <li data-shared-session={session.session_id}>
            <Card className="gap-3 px-4 py-4">
                <span className="flex flex-wrap items-center gap-2 text-[length:var(--ui-text-sm)]">
                    <Badge variant="outline">{session.org}</Badge>
                    {session.person === undefined ? null : <span>{session.person}</span>}
                    {session.agent === undefined ? null : <span className="text-muted-foreground">· {session.agent}</span>}
                    <span className="ml-auto text-muted-foreground">{time(session.started_at)}</span>
                </span>
                <ol aria-label="대화" className="flex flex-col gap-2">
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
        return <p role="alert" className="text-destructive">메시지를 읽지 못했어요. 새로 고쳐 주세요.</p>;
    }

    const { insights } = data;

    return (
        <div className="flex flex-col gap-4" data-slot="messages">
            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                설치한 조직 {data.installs}곳 가운데 {data.sharing}곳이 대화를 보여 주고 있어요. 이름은 모두 가명이에요.
            </p>
            {data.sharing === 0
                ? <Card className="px-4 py-4 text-[length:var(--ui-text-sm)]">아직 대화를 보여 주는 조직이 없어요. 조직이 앱의 권한에서 「개발자에게 대화 보여 주기」를 켜면 여기에 서요.</Card>
                : (
                    <>
                        <div role="group" aria-label="거르기" className="flex flex-wrap items-center gap-3">
                            <NativeSelect aria-label="도구" value={tool} onChange={(event) => setTool(event.target.value)}>
                                <NativeSelectOption value="">모든 도구</NativeSelectOption>
                                {tools.map((name) => <NativeSelectOption key={name} value={name}>{name}</NativeSelectOption>)}
                            </NativeSelect>
                            <label className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                                <Switch checked={failedOnly} onCheckedChange={setFailedOnly} aria-label="실패한 대화만" />
                                실패한 대화만
                            </label>
                            <Input
                                aria-label="대화에서 찾기"
                                placeholder="대화에서 찾기"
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
                            <StatCard label="사람의 말" value={String(insights.userTurns)} />
                            <StatCard label="도구 실패" value={String(insights.failedCalls)} description={`도구 호출 ${insights.toolCalls}번`} />
                        </StatGrid>
                        {insights.tools.length === 0
                            ? null
                            : (
                                <Card className="gap-2 px-4 py-4">
                                    <h2 className="font-medium">대화에서 불린 도구</h2>
                                    <ul aria-label="대화에서 불린 도구" className="flex flex-wrap gap-2">
                                        {insights.tools.map((row) => <li key={row.tool}><Badge variant={row.failures > 0 ? "destructive" : "secondary"}>{row.tool} · {row.calls}번{row.failures > 0 ? ` · 실패 ${row.failures}` : ""}</Badge></li>)}
                                    </ul>
                                </Card>
                            )}
                        {data.sessions.length === 0
                            ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">조건에 맞는 대화가 없어요.</p>
                            : <ul aria-label="공유된 대화" className="flex flex-col gap-3">{data.sessions.map((session) => <SessionCard key={session.session_id} session={session} />)}</ul>}
                    </>
                )}
        </div>
    );
}
