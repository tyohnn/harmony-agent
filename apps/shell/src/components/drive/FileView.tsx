"use client";

import { useCallback, useEffect, useState } from "react";

import { inlineSafe, type SpaceScope } from "@os-playground/agents";
import { isLinkFile } from "@os-playground/apps";
import { Alert, AlertAction, AlertDescription } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";
import { Button, buttonVariants } from "@os-playground/ui/components/button";
import { Download, ExternalLink, History, Pencil } from "@os-playground/ui/icons";

import { fileHistory, readFile, writeFile, type DriveFile, type FileVersionRow, type SharedMark } from "@/lib/driveApi";
import { operationLabel } from "@/lib/drive";
import { previewKindOf } from "@/lib/drivePreview";
import { paths } from "@/lib/paths";
import { ago } from "@/lib/format";
import { useNow } from "@/components/panels/useNow";

import { FileEditor } from "./FileEditor";
import { FilePreview } from "./FilePreview";
import { LinkView } from "./LinkView";
import { ShareDialog } from "./ShareDialog";

/**
 * 연 파일 하나. 지금 판의 내용과 「고치기」, 그리고 내력(판 번호 · 동작 · 쓴 이 · 시각)이 선다.
 *
 * ⚠ **저장은 늘 기준 판과 함께 간다.** 그사이 다른 곳(에이전트의 세션이나 다른 창)에서 새 판을 저장했으면 창구가 409 로 답한다.
 *    그때는 덮지 않고 최신 판을 다시 불러오며, 사람이 쓰던 글은 버리지 않고 「내 글로 다시 고치기」로 되살린다.
 * ⚠ 내력의 판을 누르면 그 판의 내용을 읽기만 한다. 지난 판을 보는 동안에는 고치지 않는다(어느 판을 기준으로 고치는지 헷갈린다).
 *    지난 판의 내용은 누를 때 한 번 읽는다(바이트는 바이트 저장소에 있어 내력에 싣지 않는다).
 * ⚠ 글이 아닌 파일(그림 · 문서)은 고치지 않는다. 그림은 바이트 창구(`/api/drive/raw`)의 주소로 보이고, PDF · DOCX · PPTX · XLSX 는
 *    출처 없는 틀에서 미리 보며(`FilePreview`), 나머지와 그리지 못한 문서는 「받기」로만 받는다.
 * ⚠ 「고치기」는 그 파일의 새 판을 쓸 수 있는 사람에게만 선다(`writable`). 「보기」로 공유받은 파일과 읽기만 하는 공간의 파일이 그렇다.
 * ⚠ 링크가 아닌 파일의 머리에는 「앱으로 열기」가 서고, 누르면 그 형식을 열 수 있는 앱의 화면(`LinkView` 의 파일 방식)이 미리 보기 자리를 대신한다(2026-11-06).
 * ⚠ 링크 파일(`.link`)의 지금 판은 내용 대신 링크를 연 자리(`LinkView`)가 선다. 앱의 화면이나 창 안의 패널로 열고, 지난 판은 글로 읽는다(2026-11-06).
 * ⚠ 공유받은 파일(`shared`)은 주인 공간의 주소(`space`)로 열고 어느 공간에서 왔는지를 보인다. 공유받은 공간은 다시 공유하지 못하므로 「공유」를 두지 않는다.
 */
type Loaded = { readonly kind: "loading" } | { readonly kind: "missing" } | { readonly kind: "ready"; readonly file: DriveFile };

export function FileView({ space, path, shared, onSaved }: { readonly space: SpaceScope; readonly path: string; readonly shared?: SharedMark; readonly onSaved: () => void })
{
    const [loaded, setLoaded] = useState<Loaded>({ kind: "loading" });
    const [history, setHistory] = useState<ReadonlyArray<FileVersionRow>>([]);
    const [viewing, setViewing] = useState<number | null>(null);
    const [past, setPast] = useState<{ readonly version: number; readonly file: DriveFile | undefined } | null>(null);
    const [editing, setEditing] = useState<{ readonly draft: string; readonly base: number } | null>(null);
    const [conflict, setConflict] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const now = useNow(60_000, false) ?? 0;
    const [appOpen, setAppOpen] = useState(false);

    const load = useCallback(async (): Promise<void> =>
    {
        const [file, versions] = await Promise.all([readFile(space, path), fileHistory(space, path)]);

        setLoaded(file === undefined ? { kind: "missing" } : { kind: "ready", file });
        setHistory(versions);
    }, [space, path]);

    useEffect(() =>
    {
        setLoaded({ kind: "loading" });
        setViewing(null);
        setPast(null);
        setEditing(null);
        setConflict(null);
        setNotice(null);
        setAppOpen(false);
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
                setNotice("바뀐 것이 없어 버전을 그대로 두었어요.");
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

    const view = async (version: number): Promise<void> =>
    {
        setViewing(version);
        setPast(null);

        const file = await readFile(space, path, version);

        setPast({ version, file });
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
    const shown = old === undefined ? file : past?.version === old.version ? past.file : undefined;

    return (
        <section aria-label={path} className="flex min-h-0 flex-1 flex-col gap-4">
            <header className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 truncate font-mono font-medium">{path}</h3>
                <Badge variant="outline">버전 {old?.version ?? file.version}</Badge>
                {shared === undefined ? null : <Badge variant="secondary">{shared.name}에서 공유</Badge>}
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{old?.by ?? file.by} · {ago(old?.createdAt ?? file.updatedAt, now)}</span>
                <span className="ml-auto flex items-center gap-2">
                    {shared === undefined && old === undefined ? <ShareDialog space={space} path={path} /> : null}
                    {shown === undefined
                        ? null
                        : <a className={buttonVariants({ variant: "ghost", size: "sm" })} href={paths.driveRawApi(space, path, old?.version)} download><Download data-icon="inline-start" aria-hidden />받기</a>}
                    {editing === null && old === undefined && !isLinkFile(path, file.mediaType)
                        ? <Button variant={appOpen ? "secondary" : "ghost"} size="sm" onClick={() => setAppOpen(!appOpen)}><ExternalLink data-icon="inline-start" aria-hidden />{appOpen ? "미리 보기" : "앱으로 열기"}</Button>
                        : null}
                    {editing === null && old === undefined && file.content !== null && file.writable
                        ? <Button variant="outline" size="sm" onClick={() => setEditing({ draft: file.content ?? "", base: file.version })}><Pencil data-icon="inline-start" aria-hidden />고치기</Button>
                        : null}
                </span>
            </header>

            {conflict === null
                ? null
                : (
                    <Alert>
                        <AlertDescription>그사이 다른 곳에서 새 버전을 저장했어요. 최신 버전을 불러왔어요.</AlertDescription>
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
                        지난 버전을 보고 있어요
                        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setViewing(null)}>지금 버전 보기</Button>
                    </p>
                )}

            {editing === null && old === undefined && isLinkFile(path, file.mediaType)
                ? <LinkView space={space} path={path} />
                : editing === null && old === undefined && appOpen
                ? <LinkView space={space} path={path} file />
                : editing === null
                ? <FileBody space={space} path={path} file={shown} deleted={old?.operation === "deleted"} loading={old !== undefined && past?.version !== old.version} />
                : <FileEditor key={`${editing.base}-${editing.draft.length}`} path={path} content={editing.draft} submit="새 버전으로 저장" onSave={save} onClose={() => setEditing(null)} />}

            <div className="flex flex-col gap-1">
                <h4 className="flex items-center gap-1.5 text-[length:var(--ui-text-sm)] font-medium text-muted-foreground"><History className="size-4" aria-hidden />버전 기록</h4>
                <ol aria-label="버전 기록" className="flex flex-col">
                    {history.map((row) => (
                        <li key={row.version}>
                            <button
                                type="button"
                                aria-current={(old?.version ?? file.version) === row.version ? "true" : undefined}
                                className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-[length:var(--ui-text-sm)] hover:bg-muted/60 ${(old?.version ?? file.version) === row.version ? "bg-muted" : ""}`}
                                onClick={() => void view(row.version)}
                            >
                                <span className="w-12 shrink-0 font-medium">버전 {row.version}</span>
                                <span className="w-10 shrink-0 text-muted-foreground">{operationLabel(row.operation)}</span>
                                <span className="min-w-0 flex-1 truncate">{row.by}</span>
                                {row.version === file.version ? <Badge variant="secondary">지금 버전</Badge> : null}
                                <span className="shrink-0 text-muted-foreground">{ago(row.createdAt, now)}</span>
                            </button>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    );
}

/**
 * 파일의 내용 자리. 글은 그대로, 그림은 바이트 창구의 주소로, 문서(PDF · DOCX · PPTX · XLSX)는 출처 없는 미리 보기 틀로 보이고,
 * 그 밖의 파일이나 그리지 못한 문서는 형식과 크기만 보인다(머리의 「받기」로 받는다).
 *
 * ⚠ 내용 칸에 상자를 한 겹 더 두지 않는다. 글과 그림은 칸에 바로 서고, 미리 보기 틀만 제 바탕을 갖는다.
 */
function FileBody({ space, path, file, deleted, loading }: {
    readonly space: SpaceScope;
    readonly path: string;
    readonly file: DriveFile | undefined;
    readonly deleted: boolean;
    readonly loading: boolean;
})
{
    const note = "text-[length:var(--ui-text-sm)] text-muted-foreground";

    if (deleted)
    {
        return <p aria-label="파일 내용" className={note}>이 버전에서 파일을 지웠어요.</p>;
    }

    if (loading || file === undefined)
    {
        return loading ? <div aria-label="파일 내용" className="min-h-32" /> : <p aria-label="파일 내용" className={note}>이 버전을 읽지 못했어요.</p>;
    }

    if (file.content !== null)
    {
        return <pre aria-label="파일 내용" className="min-h-32 overflow-x-auto font-mono text-[length:var(--ui-text-sm)] whitespace-pre-wrap">{file.content}</pre>;
    }

    if (inlineSafe(file.mediaType))
    {
        return (
            <div aria-label="파일 내용" className="flex justify-center">
                <img src={paths.driveRawApi(space, path, file.version)} alt={path} className="max-h-[32rem] max-w-full object-contain" />
            </div>
        );
    }

    const unavailable = `미리 볼 수 없는 파일이에요 · ${file.mediaType} · ${sizeLabel(file.size)}`;
    const kind = previewKindOf(file.mediaType, path);

    if (kind === undefined)
    {
        return <p aria-label="파일 내용" className={note}>{unavailable}</p>;
    }

    return (
        <div aria-label="파일 내용" className="-mx-4 flex">
            <FilePreview key={`${path}:${file.version}`} space={space} path={path} version={file.version} kind={kind} fallback={<p className={`${note} px-4`}>{unavailable}</p>} className="h-[70vh] min-h-96" />
        </div>
    );
}

const sizeLabel = (size: number): string =>
    size < 1024 ? `${size}B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)}KB` : `${(size / 1024 / 1024).toFixed(1)}MB`;
