"use client";

import { useState } from "react";

import { inlineSafe, type SpaceScope } from "@os-playground/agents";
import { isLinkFile } from "@os-playground/apps";
import { Alert, AlertAction, AlertDescription } from "@os-playground/ui/components/alert";
import { Badge } from "@os-playground/ui/components/badge";
import { Button, buttonVariants } from "@os-playground/ui/components/button";
import { Download, ExternalLink, History, Pencil } from "@os-playground/ui/icons";

import type { OpenFileView } from "@/app/(app)/_lib/loadFile";
import { writeFile, type DriveFile, type SharedMark } from "@/lib/driveApi";
import { operationLabel } from "@/lib/drive";
import { previewKindOf } from "@/lib/drivePreview";
import { paths } from "@/lib/paths";
import { ago } from "@/lib/format";
import { useNowOnce } from "@/lib/useNow";

import { FileEditor } from "./FileEditor";
import { FilePreview } from "./FilePreview";
import { LinkView } from "./LinkView";
import { ShareDialog } from "./ShareDialog";

/**
 * 연 파일 하나. 지금 버전의 내용과 「고치기」, 그리고 내력(버전 번호 · 동작 · 쓴 이 · 시각)이 선다.
 *
 * ⚠ **저장은 항상 기준 버전과 함께 간다.** 그사이 다른 곳(에이전트의 세션이나 다른 탭)에서 새 버전을 저장했으면 창구가 409 로 답한다.
 *    그때는 덮지 않고 최신 버전을 다시 불러오며, 사람이 쓰던 텍스트는 버리지 않고 「내 글로 다시 고치기」로 되살린다.
 * ⚠ **지금 버전 · 내력 · 보고 있는 지난 버전은 서버가 읽어 넘긴다(`view`, `(app)/_lib/loadFile.ts`).** 내력의 버전을 누르면 주소의 `&version=` 만 바꾸고(`onView`),
 *    저장은 Server Action 이라 끝나면 서버가 새 버전을 다시 그린다.
 * ⚠ 내력의 버전을 누르면 그 버전의 내용을 읽기만 한다. 지난 버전을 보는 동안에는 고치지 않는다(어느 버전을 기준으로 고치는지 헷갈린다).
 *    지난 버전의 내용은 누를 때 한 번 읽는다(바이트는 바이트 저장소에 있어 내력에 담지 않는다).
 * ⚠ 텍스트가 아닌 파일(그림 · 문서)은 고치지 않는다. 그림은 바이트 창구(`/api/drive/raw`)의 주소로 보이고, PDF · DOCX · PPTX · XLSX 는
 *    출처 없는 프레임에서 미리 보며(`FilePreview`), 나머지와 그리지 못한 문서는 「받기」로만 받는다.
 * ⚠ 「고치기」는 그 파일의 새 버전을 쓸 수 있는 사람에게만 선다(`writable`). 「보기」로 공유받은 파일과 읽기만 하는 공간의 파일이 그렇다.
 * ⚠ 링크가 아닌 파일의 헤더에는 「앱으로 열기」가 서고, 누르면 그 형식을 열 수 있는 앱의 화면(`LinkView` 의 파일 방식)이 미리 보기 영역을 대신한다(2026-11-06).
 * ⚠ 링크 파일(`.link`)의 지금 버전은 내용 대신 링크를 연 화면(`LinkView`)이 선다. 앱의 화면이나 셸 안의 패널로 열고, 지난 버전은 텍스트로 읽는다(2026-11-06).
 *    「공유」(`shares`)와 링크를 처음 연 결과(`link`)는 서버가 연 파일과 함께 읽어 넘긴다(2026-11-12).
 * ⚠ 공유받은 파일(`shared`)은 주인 공간의 주소(`space`)로 열고 어느 공간에서 왔는지를 보인다. 공유받은 공간은 다시 공유하지 못하므로 「공유」를 두지 않는다.
 */
export function FileView({ view: opened, shared, onView }: {
    readonly view: OpenFileView;
    readonly shared?: SharedMark;
    /** 내력의 버전을 선택한다. `undefined` 면 지금 버전이다 */
    readonly onView: (version: number | undefined) => void;
})
{
    const { space, path, history } = opened;
    const [editing, setEditing] = useState<{ readonly draft: string; readonly base: number } | null>(null);
    const [conflict, setConflict] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const now = useNowOnce();
    const [appOpen, setAppOpen] = useState(false);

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
                break;
            case "unchanged":
                setEditing(null);
                setNotice("바뀐 것이 없어 버전을 그대로 뒀어요.");
                break;
            case "conflict":
                setEditing(null);
                setConflict(content);
                break;
            case "failed":
                setNotice(saved.error);
                return;
        }
    };

    const file = opened.file;

    if (file === undefined)
    {
        return <p className="text-muted-foreground">파일을 찾지 못했어요. 목록에서 다시 선택해 주세요.</p>;
    }

    const viewing = opened.past?.version;
    const old = viewing === undefined || viewing === file.version ? undefined : history.find((row) => row.version === viewing);
    const shown = old === undefined ? file : opened.past?.file;

    return (
        <section aria-label={path} className="flex min-h-0 flex-1 flex-col gap-4">
            <header className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 truncate font-mono font-medium">{path}</h3>
                <Badge variant="outline">버전 {old?.version ?? file.version}</Badge>
                {shared === undefined ? null : <Badge variant="secondary">{shared.name}에서 공유</Badge>}
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{old?.by ?? file.by} · {ago(old?.createdAt ?? file.updatedAt, now)}</span>
                <span className="ml-auto flex items-center gap-2">
                    {shared === undefined && old === undefined ? <ShareDialog space={space} path={path} view={opened.shares} /> : null}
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
                        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => onView(undefined)}>지금 버전 보기</Button>
                    </p>
                )}

            {editing === null && old === undefined && isLinkFile(path, file.mediaType)
                ? <LinkView space={space} path={path} {...(opened.link === undefined ? {} : { initial: opened.link })} />
                : editing === null && old === undefined && appOpen
                ? <LinkView space={space} path={path} file />
                : editing === null
                ? <FileBody space={space} path={path} file={shown} deleted={old?.operation === "deleted"} />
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
                                onClick={() => onView(row.version === file.version ? undefined : row.version)}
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
 * 파일의 내용 영역. 텍스트는 그대로, 그림은 바이트 창구의 주소로, 문서(PDF · DOCX · PPTX · XLSX)는 출처 없는 미리 보기 프레임으로 보이고,
 * 그 밖의 파일이나 그리지 못한 문서는 형식과 크기만 보인다(헤더의 「받기」로 받는다).
 *
 * ⚠ 내용 칸에 상자를 한 겹 더 두지 않는다. 텍스트와 그림은 칸에 바로 서고, 미리 보기 프레임만 제 바탕을 갖는다.
 */
function FileBody({ space, path, file, deleted }: {
    readonly space: SpaceScope;
    readonly path: string;
    readonly file: DriveFile | undefined;
    readonly deleted: boolean;
})
{
    const note = "text-[length:var(--ui-text-sm)] text-muted-foreground";

    if (deleted)
    {
        return <p aria-label="파일 내용" className={note}>이 버전에서 파일을 삭제했어요.</p>;
    }

    if (file === undefined)
    {
        return <p aria-label="파일 내용" className={note}>이 버전을 읽지 못했어요.</p>;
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
