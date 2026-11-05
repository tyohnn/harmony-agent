"use client";

import { useCallback, useEffect, useState } from "react";

import type { SpaceScope } from "@os-playground/agents";
import { Alert, AlertAction, AlertDescription } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { History, Pencil } from "@os-playground/ui/icons";

import { fileHistory, readFile, writeFile, type DriveFile, type FileVersionRow } from "@/lib/driveApi";
import { operationLabel } from "@/lib/drive";
import { ago } from "@/lib/format";

import { FileEditor } from "./FileEditor";

/**
 * 연 파일 하나. 지금 판의 내용과 「고치기」, 그리고 내력(판 번호 · 동작 · 쓴 이 · 시각)이 선다.
 *
 * ⚠ **저장은 늘 기준 판과 함께 간다.** 그사이 다른 곳(에이전트의 세션이나 다른 창)에서 새 판을 저장했으면 창구가 409 로 답한다.
 *    그때는 덮지 않고 최신 판을 다시 불러오며, 사람이 쓰던 글은 버리지 않고 「내 글로 다시 고치기」로 되살린다.
 * ⚠ 내력의 판을 누르면 그 판의 내용을 읽기만 한다. 지난 판을 보는 동안에는 고치지 않는다(어느 판을 기준으로 고치는지 헷갈린다).
 */
type Loaded = { readonly kind: "loading" } | { readonly kind: "missing" } | { readonly kind: "ready"; readonly file: DriveFile };

export function FileView({ space, path, onSaved }: { readonly space: SpaceScope; readonly path: string; readonly onSaved: () => void })
{
    const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
    const [history, setHistory] = useState<ReadonlyArray<FileVersionRow>>([]);
    const [viewing, setViewing] = useState<number | null>(null);
    const [editing, setEditing] = useState<{ readonly draft: string; readonly base: number } | null>(null);
    const [conflict, setConflict] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [now, setNow] = useState(0);

    const load = useCallback(async (): Promise<void> =>
    {
        const [file, versions] = await Promise.all([readFile(space, path), fileHistory(space, path)]);

        setLoaded(file === undefined ? { kind: "missing" } : { kind: "ready", file });
        setHistory(versions);
        setNow(Date.now());
    }, [space, path]);

    useEffect(() =>
    {
        setLoaded({ kind: "loading" });
        setViewing(null);
        setEditing(null);
        setConflict(null);
        setNotice(null);
        void load();
    }, [load]);

    const save = async (_path: string, content: string): Promise<void> =>
    {
        if (editing === null)
        {
            return;
        }

        const saved = await writeFile(space, { path, content, baseVersion: editing.base });

        switch (saved.kind)
        {
            case "written":
                setEditing(null);
                setNotice(null);
                onSaved();
                break;
            case "unchanged":
                setEditing(null);
                setNotice("바뀐 것이 없어 판을 그대로 두었어요.");
                break;
            case "conflict":
                setEditing(null);
                setConflict(content);
                break;
            case "failed":
                setNotice(saved.error);
                return;
        }

        await load();
    };

    if (loaded.kind === "loading")
    {
        return null;
    }

    if (loaded.kind === "missing")
    {
        return <p className="text-muted-foreground">파일을 찾지 못했어요. 목록에서 다시 골라 주세요.</p>;
    }

    const { file } = loaded;
    const old = viewing === null || viewing === file.version ? undefined : history.find((row) => row.version === viewing);

    return (
        <section aria-label={path} className="flex min-h-0 flex-1 flex-col gap-4">
            <header className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 truncate font-mono font-medium">{path}</h3>
                <Badge variant="outline">판 {old?.version ?? file.version}</Badge>
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{old?.by ?? file.by} · {ago(old?.createdAt ?? file.updatedAt, now)}</span>
                {editing === null && old === undefined
                    ? <Button variant="outline" size="sm" className="ml-auto" onClick={() => setEditing({ draft: file.content, base: file.version })}><Pencil data-icon="inline-start" aria-hidden />고치기</Button>
                    : null}
            </header>

            {conflict === null
                ? null
                : (
                    <Alert>
                        <AlertDescription>그사이 다른 곳에서 새 판을 저장했어요. 최신 판을 불러왔어요.</AlertDescription>
                        <AlertAction>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                {
                                    setEditing({ draft: conflict, base: file.version });
                                    setConflict(null);
                                }}
                            >
                                내 글로 다시 고치기
                            </Button>
                        </AlertAction>
                    </Alert>
                )}
            {notice === null ? null : <p role="status" className="text-[length:var(--ui-text-sm)] text-muted-foreground">{notice}</p>}

            {old === undefined
                ? null
                : (
                    <p role="status" className="flex items-center gap-2 text-[length:var(--ui-text-sm)] text-muted-foreground">
                        지난 판을 보고 있어요
                        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setViewing(null)}>지금 판 보기</Button>
                    </p>
                )}

            {editing === null
                ? (
                    <pre aria-label="파일 내용" className="min-h-32 overflow-auto whitespace-pre-wrap rounded-md bg-muted/40 p-3 font-mono text-[length:var(--ui-text-sm)]">
                        {old === undefined ? file.content : (old.content ?? "이 판에서 파일을 지웠어요.")}
                    </pre>
                )
                : <FileEditor key={`${editing.base}-${editing.draft.length}`} path={path} content={editing.draft} submit="새 판으로 저장" onSave={save} onClose={() => setEditing(null)} />}

            <div className="flex flex-col gap-1">
                <h4 className="flex items-center gap-1.5 text-[length:var(--ui-text-sm)] font-medium text-muted-foreground"><History className="size-4" aria-hidden />내력</h4>
                <ol aria-label="내력" className="flex flex-col">
                    {history.map((row) => (
                        <li key={row.version}>
                            <button
                                type="button"
                                aria-current={(old?.version ?? file.version) === row.version ? "true" : undefined}
                                className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-[length:var(--ui-text-sm)] hover:bg-muted/60 ${(old?.version ?? file.version) === row.version ? "bg-muted" : ""}`}
                                onClick={() => setViewing(row.version)}
                            >
                                <span className="w-12 shrink-0 font-medium">판 {row.version}</span>
                                <span className="w-10 shrink-0 text-muted-foreground">{operationLabel(row.operation)}</span>
                                <span className="min-w-0 flex-1 truncate">{row.by}</span>
                                {row.version === file.version ? <Badge variant="secondary">지금 판</Badge> : null}
                                <span className="shrink-0 text-muted-foreground">{ago(row.createdAt, now)}</span>
                            </button>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    );
}
