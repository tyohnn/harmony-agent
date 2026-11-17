"use client";

import { useEffect, useMemo, useState } from "react";
import { Schema } from "effect";

import { Button } from "@os-playground/ui/components/button";

import { FileTree } from "@/components/drive/FileTree";
import { buildTree, folderPaths } from "@/components/drive/tree";
import { Markdown } from "@/components/Markdown";
import { PendingLines } from "@/components/screen/Pending";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { read } from "@/lib/request";
import { splitSkillText } from "@/app/(app)/skills/_components/skillText";

/**
 * 스토어 앱의 「내용」 탭(스킬 상세). 위에 버전 줄(「이름 1.0.0 · 현재 버전」), 아래에 왼쪽 파일 나무와 오른쪽 파일 보기다.
 *
 * ⚠ DB 에는 스킬의 `SKILL.md` 텍스트만 있어서 나무는 `skills/<이름>/SKILL.md` 들이다(`listingFiles`). 마크다운은 「보기」(앞머리를 뺀 본문)와 「원문」으로 선택한다.
 */
const ListingFiles = Schema.Struct({
    versionId: Schema.String,
    version: Schema.String,
    files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
});

type ListingFiles = typeof ListingFiles.Type;

/** 버전의 파일 나무와 보기. 스토어 앱의 내용 탭과 독립 스킬의 내용 탭이 함께 쓴다 */
export function FileBrowser({ files, versionLabel }: { readonly files: ReadonlyArray<{ readonly path: string; readonly content: string }>; readonly versionLabel: string })
{
    const [open, setOpen] = useState<string | null>(null);
    const [rendered, setRendered] = useState(true);
    const nodes = useMemo(() => buildTree(files.map((file) => file.path), { memory: false }), [files]);
    const chosen = files.find((file) => file.path === open) ?? files[0];

    return (
        <div className="flex flex-col gap-4 pt-4">
            <span className="w-fit rounded-md border px-3 py-1.5 text-[length:var(--ui-text-sm)]">{versionLabel}</span>
            {chosen === undefined
                ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">올라온 파일이 없어요.</p>
                : (
                    <div data-slot="store-files" className="grid gap-3 md:grid-cols-[minmax(12rem,18rem)_1fr]">
                        <nav aria-label="파일" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">
                            <FileTree nodes={nodes} open={chosen.path} onOpen={setOpen} memory={false} expandedAtFirst={folderPaths(nodes)} />
                        </nav>
                        <div className="flex min-w-0 flex-col gap-2">
                            <div className="flex items-center gap-2">
                                <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--ui-text-sm)]">{`/${chosen.path}`}</span>
                                <div role="group" aria-label="보기 방식" className="flex rounded-md bg-muted p-0.5">
                                    <Button type="button" size="sm" variant={rendered ? "secondary" : "ghost"} aria-pressed={rendered} onClick={() => setRendered(true)}>보기</Button>
                                    <Button type="button" size="sm" variant={rendered ? "ghost" : "secondary"} aria-pressed={!rendered} onClick={() => setRendered(false)}>원문</Button>
                                </div>
                            </div>
                            {rendered
                                ? <div aria-label={`${chosen.path} 보기`} className="max-h-[32rem] min-h-24 overflow-auto rounded bg-muted/40 px-4 py-3"><Markdown text={splitSkillText(chosen.content).body} /></div>
                                : <pre aria-label={`${chosen.path} 내용`} className="max-h-[32rem] min-h-24 overflow-auto whitespace-pre-wrap rounded bg-muted/40 px-3 py-2 font-mono text-[length:var(--ui-text-xs)]">{chosen.content}</pre>}
                        </div>
                    </div>
                )}
        </div>
    );
}

export function StoreAppFiles({ slug, appName }: { readonly slug: string; readonly appName: string })
{
    const [found, setFound] = useState<ListingFiles | undefined | null>(null);

    useEffect(() =>
    {
        void read(ListingFiles, paths.storeAppFilesApi(slug)).then(setFound);
    }, [slug]);

    if (found === undefined)
    {
        return <ErrorText>파일을 읽지 못했어요. 새로고침해 주세요.</ErrorText>;
    }

    if (found === null)
    {
        return <div aria-busy className="pt-4"><PendingLines lines={4} className="flex flex-col gap-2" /></div>;
    }

    return <FileBrowser files={found.files} versionLabel={`${appName} ${found.version} · 현재 버전`} />;
}
