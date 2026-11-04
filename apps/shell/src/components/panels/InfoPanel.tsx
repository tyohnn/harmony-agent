"use client";

import { useState, type ReactNode } from "react";

import { FileText, GitBranch, Globe, Image, Settings } from "@os-playground/ui/icons";
import { modelById, type SessionView } from "@os-playground/session";

import { tokens, usageLine } from "@/lib/format";

/**
 * 세션 정보. 실물 앱의 첫째 곁칸을 따른다(화면 사진): 환경 · 컨텍스트 ▸ · 커넥터 ▸ · 결과물.
 *
 * ⚠ 환경은 이 창의 실행 환경(로컬)과 작업 폴더의 저장소 · 가지다. 실물은 클라우드 환경과 붙인 저장소들을 보인다.
 * ⚠ 결과물은 이 세션에서 바뀐 파일과 붙인 파일이다. 누르면 「파일」 곁칸에서 연다.
 */
function Fold({ title, value, children }: { readonly title: string; readonly value: string; readonly children: ReactNode })
{
    const [open, setOpen] = useState(false);

    return (
        <div className="border-t border-border py-3">
            <button type="button" aria-expanded={open} className="flex w-full items-center gap-1 text-left" onClick={() => setOpen((current) => !current)}>
                <span>{title}</span>
                <span aria-hidden className="text-muted-foreground">{open ? "▾" : "▸"}</span>
                <span className="ml-auto text-muted-foreground tabular-nums">{value}</span>
            </button>
            {open ? <div className="pt-2 text-[length:var(--ui-text-sm)] text-muted-foreground">{children}</div> : null}
        </div>
    );
}

export function InfoPanel({ view, onOpenFile }: { readonly view: SessionView; readonly onOpenFile: (path: string) => void })
{
    const [more, setMore] = useState(false);
    const model = modelById(view.model);
    const window = model?.contextWindow ?? 1_000_000;
    const changed = view.turns.flatMap((turn) => (turn.kind === "changes" ? turn.files.map((file) => file.path) : []));
    const attached = view.turns.flatMap((turn) => (turn.kind === "said" ? turn.attachments : []));
    const results = [
        ...attached.map((attachment) => ({ path: attachment.path, name: attachment.name, image: attachment.kind === "image" })),
        ...[...new Set(changed)].map((path) => ({ path, name: path.split("/").at(-1) ?? path, image: /\.(png|jpe?g|gif|webp)$/i.test(path) })),
    ].reverse();
    const shownResults = more ? results : results.slice(0, 5);

    return (
        <div className="flex flex-col px-4 pb-4 text-[length:var(--ui-text-sm)]">
            <div className="flex flex-col gap-2 py-3">
                <span className="text-muted-foreground">환경</span>
                <span className="flex items-center gap-2"><Globe className="size-4" aria-hidden />로컬<Settings className="ml-auto size-4 text-muted-foreground" aria-hidden /></span>
                <span className="flex items-center gap-2"><FileText className="size-4" aria-hidden />sample-todo</span>
                <span className="flex items-center gap-2"><GitBranch className="size-4" aria-hidden />main</span>
            </div>
            <Fold title="컨텍스트" value={view.contextTokens === undefined ? "—" : tokens(view.contextTokens)}>
                <p>{model?.label ?? view.model ?? "모델 모름"} · 창 {tokens(window)}</p>
                <p>{view.contextTokens === undefined ? "아직 잰 문맥이 없어요." : `${Math.round((view.contextTokens / window) * 100)}% 를 썼어요.`}</p>
                {view.result === undefined ? null : <p>마지막 차례 · {usageLine(view.result)}</p>}
            </Fold>
            <Fold title="커넥터" value={`${view.mcpServers.length}개 연결됨`}>
                {view.mcpServers.length === 0 ? <p>연결된 커넥터가 없어요.</p> : view.mcpServers.map((server) => <p key={server.name}>{server.name} · {server.status}</p>)}
            </Fold>
            {view.todos.length === 0
                ? null
                : (
                    <div className="flex flex-col gap-1 border-t border-border py-3">
                        <span className="text-muted-foreground">할 일</span>
                        {view.todos.map((todo, index) => (
                            <span key={index} className={todo.status === "completed" ? "text-muted-foreground line-through" : ""}>
                                {todo.status === "in_progress" ? "◐ " : todo.status === "completed" ? "● " : "○ "}{todo.content}
                            </span>
                        ))}
                    </div>
                )}
            <div className="flex flex-col gap-1 border-t border-border py-3">
                <span className="text-muted-foreground">결과물</span>
                {results.length === 0 ? <span className="text-muted-foreground">아직 결과물이 없어요.</span> : null}
                {shownResults.map((result) => (
                    <button key={result.path} type="button" className="flex items-center gap-2 rounded py-1 text-left hover:bg-muted/60" onClick={() => onOpenFile(result.path)}>
                        {result.image ? <Image className="size-4 shrink-0" aria-hidden /> : <FileText className="size-4 shrink-0" aria-hidden />}
                        <span className="truncate">{result.name}</span>
                    </button>
                ))}
                {results.length > 5 && !more ? <button type="button" className="w-fit text-muted-foreground" onClick={() => setMore(true)}>더 보기</button> : null}
            </div>
        </div>
    );
}
