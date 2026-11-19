"use client";

import { useEffect, useMemo, useState } from "react";

import { inlineSafe, isTextMedia, type FileChange } from "@os-playground/agents";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Download } from "@os-playground/ui/icons";

import { Markdown } from "@/components/Markdown";

import { FileTree } from "@/components/drive/FileTree";
import { buildTree, folderPaths } from "@/components/drive/tree";
import type { SkillFileRow } from "@/lib/skillsApi";
import { paths } from "@/lib/paths";
import { changesOf, sizeLabel } from "@/lib/skillFolder";

import { isMarkdownPath, splitSkillText } from "./skillText";

const CHANGE_LABEL: Record<Exclude<FileChange, "same">, string> = { added: "추가", changed: "변경", removed: "삭제" };

/** 버전의 파일 하나의 미리보기. 글은 받아 그리고 그림은 `<img>`, 나머지는 받기 단추다. `label` 은 읽어 주는 이름의 경로다(없으면 버전 안의 경로) */
export function SkillFilePreview({ skillId, version, file, rendered, label = file.path }: { readonly skillId: string; readonly version: number; readonly file: SkillFileRow; readonly rendered: boolean; readonly label?: string })
{
    const url = paths.skillFileApi(skillId, version, file.path);
    const text = isTextMedia(file.mediaType);
    const [body, setBody] = useState<string | null | undefined>(null);

    useEffect(() =>
    {
        if (!text)
        {
            return;
        }

        const abort = new AbortController();

        setBody(null);
        void fetch(url, { signal: abort.signal }).then((response) => (response.ok ? response.text() : undefined)).then(setBody, () => undefined);

        return () => abort.abort();
    }, [url, text]);

    if (text)
    {
        return body === undefined
            ? <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">파일을 읽지 못했어요. 다시 선택해 주세요.</p>
            : rendered && isMarkdownPath(file.path)
                ? <div aria-label={`${label} 보기`} className="max-h-96 min-h-24 overflow-auto rounded bg-muted/40 px-4 py-3"><Markdown text={splitSkillText(body ?? "").body} /></div>
                : <pre aria-label={`${label} 내용`} className="max-h-96 min-h-24 overflow-auto whitespace-pre-wrap rounded bg-muted/40 px-3 py-2 font-mono text-[length:var(--ui-text-xs)]">{body ?? ""}</pre>;
    }

    return (
        <div className="flex flex-col items-start gap-2">
            {inlineSafe(file.mediaType) ? <img src={url} alt={label} className="max-h-80 max-w-full rounded border border-border" /> : <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">미리 볼 수 없는 파일이에요.</p>}
            <Button variant="outline" size="sm" nativeButton={false} render={<a href={url} download />}><Download data-icon="inline-start" aria-hidden />파일 받기</Button>
        </div>
    );
}

/**
 * 버전 하나의 폴더(2026-11-07). 왼쪽은 파일 나무(크기와 앞 버전과 견준 바뀜), 오른쪽은 선택한 파일의 미리보기다.
 *
 * ⚠ 바뀜은 앞 버전과 경로별 해시를 견준다(`compareSkillFiles`). 첫 버전에는 달지 않는다. 삭제한 파일은 나무에 없으니 아래에 따로 적는다.
 * ⚠ 글은 창구가 `text/plain` 으로 주는 것을 그대로 `<pre>` 에 그린다. 그림은 `<img>` 로, 나머지는 받기 단추만 둔다.
 */
export function SkillFolderView({ skillId, version, files, before }: {
    readonly skillId: string;
    readonly version: number;
    readonly files: ReadonlyArray<SkillFileRow>;
    readonly before: ReadonlyArray<SkillFileRow> | undefined;
})
{
    const [open, setOpen] = useState("SKILL.md");
    const [rendered, setRendered] = useState(true);
    const nodes = useMemo(() => buildTree(files.map((file) => file.path), { memory: false }), [files]);
    const changes = useMemo(() => changesOf(before, files), [before, files]);
    const removed = [...changes].flatMap(([path, change]) => (change === "removed" ? [path] : []));
    const byPath = new Map(files.map((file) => [file.path, file]));
    const chosen = byPath.get(open) ?? files[0];
    const total = files.reduce((sum, file) => sum + file.size, 0);

    return (
        <div data-slot="skill-folder" className="grid gap-3 md:grid-cols-[minmax(12rem,18rem)_1fr]">
            <nav aria-label={`v${version} 파일`} className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">
                <span className="pl-1.5 text-muted-foreground">{`파일 ${files.length}개 · ${sizeLabel(total)}`}</span>
                <FileTree
                    nodes={nodes}
                    open={chosen?.path ?? null}
                    onOpen={setOpen}
                    memory={false}
                    expandedAtFirst={folderPaths(nodes)}
                    trailing={(node) =>
                    {
                        const file = node.kind === "file" ? byPath.get(node.path) : undefined;
                        const change = changes.get(node.path);

                        return (
                            <>
                                {change === undefined || change === "same" ? null : <Badge variant="secondary" data-change={change}>{CHANGE_LABEL[change]}</Badge>}
                                {file === undefined ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{sizeLabel(file.size)}</span>}
                            </>
                        );
                    }}
                />
                {removed.length === 0 ? null : <p className="pl-1.5 text-muted-foreground">{`이전 버전에서 삭제한 파일: ${removed.join(", ")}`}</p>}
            </nav>
            {chosen === undefined
                ? null
                : (
                    <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--ui-text-sm)]">{chosen.path}</span>
                            {isMarkdownPath(chosen.path)
                                ? (
                                    <div role="group" aria-label="보기 방식" className="flex rounded-md bg-muted p-0.5">
                                        <Button type="button" size="sm" variant={rendered ? "secondary" : "ghost"} aria-pressed={rendered} onClick={() => setRendered(true)}>보기</Button>
                                        <Button type="button" size="sm" variant={rendered ? "ghost" : "secondary"} aria-pressed={!rendered} onClick={() => setRendered(false)}>원문</Button>
                                    </div>
                                )
                                : null}
                        </div>
                        <SkillFilePreview skillId={skillId} version={version} file={chosen} rendered={rendered} />
                    </div>
                )}
        </div>
    );
}
