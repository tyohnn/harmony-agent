"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";

import type { SessionView } from "@os-playground/session";
import { Blocks, BookOpen, Code, FileText, GitBranch, Image, Monitor, Settings } from "@os-playground/ui/icons";

import { instanceMemory, type MemoryView } from "@/lib/agentsApi";
import { bootedLabel, type SessionEnvironment } from "@/lib/environments";
import { paths } from "@/lib/paths";

import { ContextSection } from "./ContextSection";
import { Fold } from "./Fold";

/**
 * 세션 레일. 연 곁칸이 없을 때 오른쪽에 늘 서는 「세션 정보」다. 실물 앱의 레일을 따른다(화면 사진, 2026-11-05):
 * 환경 · 컨텍스트 · 커넥터 · 결과물이 가는 선으로 나뉘어 위에서 아래로 서고, 머리도 닫기 단추도 없다.
 *
 * ⚠ 환경은 세션이 돈 환경(13단계)의 이름과 작업 폴더의 저장소 · 가지다. 실물은 클라우드 환경과 붙인 저장소들을 보인다. 배포의 세션이면 연 때
 *    컴퓨터를 띄운 때와 그 설정의 지문을 적고, 그 뒤 컴퓨터를 다른 설정으로 다시 띄웠으면 그렇다고 한 줄 더한다. 환경을 읽기 전에는 「로컬」이다.
 * ⚠ 결과물은 이 세션에서 바뀐 파일과 붙인 파일이다. 누르면 「파일」 곁칸에서 연다. 곁칸이 열리면 레일은 물러난다.
 * ⚠ 인스턴스로 연 세션은 환경에 그 인스턴스의 홈 폴더를, 「메모리」에 그 저장소의 파일을 보인다(5단계). 차례가 끝날 때마다 다시 읽는다.
 * ⚠ 칸의 이름(`aria-label`)은 「세션 정보」다. e2e 가 그 이름으로 레일을 찾는다.
 */
const SHOWN_RESULTS = 5;

const CONNECTOR_STATUS: Readonly<Record<string, string>> = {
    connected: "연결됨",
    failed: "연결 실패",
    "needs-auth": "로그인 필요",
    pending: "연결 중",
    disabled: "꺼짐",
};

function Section({ title, children }: { readonly title?: string; readonly children: ReactNode })
{
    return (
        <div className="flex flex-col gap-2.5 border-t border-border px-4 py-4 first:border-t-0">
            {title === undefined ? null : <h3 className="text-[length:var(--ui-text-xs)] text-muted-foreground">{title}</h3>}
            {children}
        </div>
    );
}

function IconRow({ icon, children }: { readonly icon: ReactNode; readonly children: ReactNode })
{
    return <div className="flex min-w-0 items-center gap-2 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">{icon}{children}</div>;
}

const resultIcon = (result: { readonly path: string; readonly image: boolean }): ReactNode =>
{
    if (result.image)
    {
        return <Image aria-hidden />;
    }

    return /\.(pdf|docx?|txt)$/i.test(result.path) ? <FileText aria-hidden /> : <Code aria-hidden />;
};

export function InfoPanel({ view, instanceId, environment, contextUpdatedAt, onOpenFile }: {
    readonly view: SessionView;
    readonly instanceId?: string;
    /** 세션이 돈 환경. 세션 요약에서 읽는다 */
    readonly environment?: SessionEnvironment;
    /** 컨텍스트의 항목별 크기를 잰 때(이 브라우저의 시계, ms) */
    readonly contextUpdatedAt?: number;
    readonly onOpenFile: (path: string) => void;
})
{
    const [more, setMore] = useState(false);
    const [memory, setMemory] = useState<MemoryView | undefined>(undefined);
    const finishedTurns = view.turns.filter((turn) => turn.kind === "notice").length + (view.result === undefined ? 0 : 1);

    useEffect(() =>
    {
        if (instanceId !== undefined)
        {
            void instanceMemory(instanceId).then(setMemory);
        }
    }, [instanceId, finishedTurns]);
    const changed = view.turns.flatMap((turn) => (turn.kind === "changes" ? turn.files.map((file) => file.path) : []));
    const attached = view.turns.flatMap((turn) => (turn.kind === "said" ? turn.attachments : []));
    const results = [
        ...attached.map((attachment) => ({ path: attachment.path, name: attachment.name, image: attachment.kind === "image" })),
        ...[...new Set(changed)].map((path) => ({ path, name: path.split("/").at(-1) ?? path, image: /\.(png|jpe?g|gif|webp)$/i.test(path) })),
    ].reverse();
    const shownResults = more ? results : results.slice(0, SHOWN_RESULTS);
    const connected = view.mcpServers.filter((server) => server.status === "connected").length;

    return (
        <section aria-label="세션 정보" data-slot="session-rail" className="flex h-full min-h-0 flex-col overflow-y-auto border-l border-border text-[length:var(--ui-text-sm)]">
            <Section title="환경">
                <IconRow icon={<Monitor aria-hidden />}>
                    {environment === undefined ? <span>로컬</span> : <Link href={paths.environment(environment.id)} className="truncate hover:underline">{environment.name}</Link>}
                    <Settings aria-hidden className="ml-auto" />
                </IconRow>
                {environment?.computer === undefined
                    ? null
                    : (
                        <div data-slot="session-computer" className="-mt-1.5 flex flex-col gap-0.5 pl-6 text-[length:var(--ui-text-xs)] text-muted-foreground">
                            <span className="truncate">{bootedLabel(environment.computer.bootedAt)} · <span className="font-mono">{environment.computer.spec}</span></span>
                            {environment.computer.current ? null : <span>지금 컴퓨터는 다른 설정으로 떠 있어요.</span>}
                        </div>
                    )}
                <IconRow icon={<BookOpen aria-hidden />}>
                    <span className="truncate">{memory === undefined ? "sample-todo" : `${memory.instance.name}의 홈`}</span>
                </IconRow>
                {memory === undefined ? null : <span className="-mt-1.5 truncate pl-6 font-mono text-[length:var(--ui-text-xs)] text-muted-foreground">{memory.instance.home}</span>}
                <IconRow icon={<GitBranch aria-hidden />}><span>main</span></IconRow>
            </Section>
            <Section title="컨텍스트">
                <ContextSection view={view} {...(contextUpdatedAt === undefined ? {} : { updatedAt: contextUpdatedAt })} />
            </Section>
            {memory === undefined
                ? null
                : (
                    <Section>
                        <Fold variant="section" title="메모리" summary={`${memory.memories.length}개`}>
                            <div className="flex flex-col gap-1 text-muted-foreground">
                                <p>저장소 「{memory.store.name}」 · .memory/{memory.store.name}/</p>
                                {memory.memories.length === 0 ? <p>아직 적은 기억이 없어요.</p> : memory.memories.map((item) => <p key={item.path} className="truncate font-mono">{item.path}</p>)}
                            </div>
                        </Fold>
                    </Section>
                )}
            <Section>
                <Fold variant="section" title="커넥터" summary={`${connected}개 연결됨`}>
                    {view.mcpServers.length === 0
                        ? <p className="text-muted-foreground">연결된 커넥터가 없어요.</p>
                        : (
                            <ul className="flex flex-col gap-2">
                                {view.mcpServers.map((server) => (
                                    <li key={server.name}>
                                        <IconRow icon={<Blocks aria-hidden />}>
                                            <span className="min-w-0 flex-1 truncate">{server.name}</span>
                                            <span className={server.status === "failed" ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"}>{CONNECTOR_STATUS[server.status] ?? server.status}</span>
                                        </IconRow>
                                    </li>
                                ))}
                            </ul>
                        )}
                </Fold>
            </Section>
            <Section title="결과물">
                {results.length === 0 ? <p className="text-muted-foreground">아직 결과물이 없어요.</p> : null}
                {shownResults.length === 0
                    ? null
                    : (
                        <div className="-mx-1.5 flex flex-col">
                            {shownResults.map((result) => (
                                <button
                                    key={result.path}
                                    type="button"
                                    className="flex min-w-0 items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-muted/60 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
                                    onClick={() => onOpenFile(result.path)}
                                >
                                    {resultIcon(result)}
                                    <span className="truncate">{result.name}</span>
                                </button>
                            ))}
                        </div>
                    )}
                {results.length > SHOWN_RESULTS && !more ? <button type="button" className="w-fit text-muted-foreground hover:text-foreground" onClick={() => setMore(true)}>더 보기</button> : null}
            </Section>
        </section>
    );
}
