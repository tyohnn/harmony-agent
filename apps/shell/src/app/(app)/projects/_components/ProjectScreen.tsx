"use client";

import { Fragment, use, useEffect, useState } from "react";
import Link from "next/link";

import { ChatSplit } from "@os-playground/blocks/chat-shell";
import { Bubble, BubbleContent } from "@os-playground/ui/components/bubble";
import { Button } from "@os-playground/ui/components/button";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Columns, Folder, List, Megaphone } from "@os-playground/ui/icons";
import type { TurnOptions } from "@os-playground/session";

import { Composer } from "@/components/composer/Composer";
import { RightPanels } from "@/components/panels/RightPanels";
import { storedOptions, storeOptions } from "@/components/session/useCapabilities";
import { paths } from "@/lib/paths";

import { ThreadsPanel, type ThreadRow } from "./ThreadsPanel";

/**
 * 프로젝트 화면. 실물 앱처럼 가운데에 코디네이터의 대화, 오른쪽에 스레드 칸이 선다(화면 사진, 2026-11-04).
 *
 * ⚠ 코디네이터 v0: 사람이 말하면 그 말로 스레드를 연다. 스레드가 승인을 기다리거나 끝나거나 멈추면 보고가 선다.
 * ⚠ 지난번에 본 뒤로 새로 선 보고 위에 「새로운」 줄을 긋는다. 본 시각은 이 브라우저에 기억한다.
 * ⚠ 2초마다 프로젝트를 다시 읽는다. 스레드의 상태가 바뀌면 보고와 스레드 칸이 따라온다.
 */
type Line =
    | { readonly kind: "said"; readonly at: string; readonly text: string; readonly threadId: string }
    | { readonly kind: "report"; readonly at: string; readonly threadId: string; readonly title: string; readonly status: ThreadRow["status"]; readonly text: string };

interface ProjectData
{
    readonly name: string;
    readonly pinned: boolean;
    readonly threads: ReadonlyArray<ThreadRow>;
    readonly lines: ReadonlyArray<Line>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const STATUSES: ReadonlyArray<ThreadRow["status"]> = ["starting", "running", "waiting", "finished", "failed"];

const isStatus = (value: unknown): value is ThreadRow["status"] => STATUSES.some((status) => status === value);

const isThread = (value: unknown): value is ThreadRow =>
    isRecord(value) && typeof value.id === "string" && typeof value.title === "string" && isStatus(value.status)
    && typeof value.summary === "string" && typeof value.updatedAt === "string" && typeof value.pinned === "boolean";

const isLine = (value: unknown): value is Line =>
    isRecord(value) && typeof value.at === "string" && typeof value.threadId === "string"
    && ((value.kind === "said" && typeof value.text === "string")
        || (value.kind === "report" && typeof value.title === "string" && typeof value.text === "string" && isStatus(value.status)));

const toData = (body: unknown): ProjectData | null =>
{
    if (!isRecord(body) || !isRecord(body.project) || typeof body.project.name !== "string" || !Array.isArray(body.threads) || !Array.isArray(body.lines))
    {
        return null;
    }

    return { name: body.project.name, pinned: body.project.pinned === true, threads: body.threads.filter(isThread), lines: body.lines.filter(isLine) };
};

const SEEN = (id: string): string => `os-playground:project-seen:${id}`;

const readSeen = (id: string): string =>
{
    try
    {
        return window.localStorage.getItem(SEEN(id)) ?? "";
    }
    catch
    {
        return "";
    }
};

export function ProjectScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const [data, setData] = useState<ProjectData | null>(null);
    const [missing, setMissing] = useState(false);
    const [panel, setPanel] = useState(true);
    const [seen, setSeen] = useState<string | null>(null);
    const [options, setOptions] = useState<TurnOptions>(storedOptions);
    const [excerpts, setExcerpts] = useState<ReadonlyArray<string>>([]);

    useEffect(() =>
    {
        let alive = true;
        const load = (): void =>
        {
            void fetch(paths.projectApi(id))
                .then(async (response) =>
                {
                    setMissing(response.status === 404);

                    return response.ok ? ((await response.json()) as unknown) : null;
                })
                .then((body) => alive && setData(toData(body)))
                .catch(() => undefined);
        };

        setSeen(readSeen(id));
        load();

        const timer = setInterval(load, 2000);

        return () =>
        {
            alive = false;
            clearInterval(timer);

            try
            {
                window.localStorage.setItem(SEEN(id), new Date().toISOString());
            }
            catch
            {
                // 기억하지 못하면 다음에 「새로운」 줄이 서지 않을 뿐이다
            }
        };
    }, [id]);

    const pin = (thread: ThreadRow): void =>
    {
        void fetch(paths.sessionApi(thread.id), { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ pinned: !thread.pinned }) });
    };

    const lines = data?.lines ?? [];
    const firstNew = seen === null || seen === "" ? -1 : lines.findIndex((line) => line.at > seen);
    const waiting = (data?.threads ?? []).some((thread) => thread.status === "waiting");

    const pane = (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-1 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <Folder className="size-4 text-muted-foreground" aria-hidden />
                <span className="truncate font-medium">{data?.name ?? (missing ? "프로젝트가 없어요" : "프로젝트")}</span>
                <div className="ml-auto flex items-center gap-1">
                    <Button variant="ghost" size="icon-sm" aria-label="알림" disabled><Megaphone aria-hidden /></Button>
                    <Button variant={panel ? "secondary" : "ghost"} size="icon-sm" aria-label="스레드" aria-pressed={panel} className="relative" onClick={() => setPanel((open) => !open)}>
                        <List aria-hidden />
                        {waiting ? <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" /> : null}
                    </Button>
                    <Button variant="ghost" size="icon-sm" aria-label="나란히 보기" disabled><Columns aria-hidden /></Button>
                </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
                <div aria-label="코디네이터" className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6">
                    {lines.length === 0
                        ? <p className="text-center text-[length:var(--ui-text-sm)] text-muted-foreground">코디네이터에게 할 일을 말하면 그 일로 스레드를 열고, 스레드의 소식을 여기에 모아 알려 드려요.</p>
                        : null}
                    {lines.map((line, index) => (
                        <Fragment key={`${line.kind}-${line.threadId}-${line.at}`}>
                            {index === firstNew
                                ? <div role="separator" aria-label="새로운" className="flex items-center gap-3 text-[length:var(--ui-text-xs)] text-warning"><span className="h-px flex-1 bg-warning/60" />새로운<span className="h-px flex-1 bg-warning/60" /></div>
                                : null}
                            {line.kind === "said"
                                ? <div className="flex justify-end"><Bubble variant="default" className="max-w-[80%]"><BubbleContent className="whitespace-pre-wrap">{line.text}</BubbleContent></Bubble></div>
                                : (
                                    <p data-slot="report" className="leading-7">
                                        <span aria-hidden className={line.status === "failed" ? "mr-1 text-destructive" : "mr-1 text-warning"}>{line.status === "failed" ? "✕" : "◐"}</span>
                                        <Link href={paths.session(line.threadId)} className="text-primary hover:underline">「{line.title}」</Link>
                                        {line.text}
                                    </p>
                                )}
                        </Fragment>
                    ))}
                </div>
            </div>
            <div className="mx-auto w-full max-w-3xl px-4 pb-3">
                <Composer
                    busy={false}
                    options={options}
                    onOptionsChange={(next) =>
                    {
                        setOptions(next);
                        storeOptions(next);
                    }}
                    excerpts={excerpts}
                    onExcerptsChange={setExcerpts}
                    slashCommands={[]}
                    connectors={[]}
                    onSubmit={async (draft) =>
                    {
                        const response = await fetch(`${paths.projectApi(id)}/messages`, {
                            method: "POST",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({ text: draft.text, uploads: draft.uploads, excerpts, options }),
                        }).catch(() => undefined);

                        return response?.ok === true;
                    }}
                />
            </div>
        </div>
    );

    return (
        <ChatSplit
            pane={pane}
            {...(panel ? { side: <RightPanels panels={[{ key: "threads", title: "스레드", body: <ThreadsPanel threads={data?.threads ?? []} onPin={pin} /> }]} onClose={() => setPanel(false)} />, defaultWidth: 480 } : {})}
        />
    );
}
