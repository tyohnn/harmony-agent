"use client";

import { startTransition, useMemo, useOptimistic, useState } from "react";
import { useRouter } from "next/navigation";

import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { Button } from "@os-playground/ui/components/button";
import { Code, Eye } from "@os-playground/ui/icons";

import { FileTree } from "@/components/drive/FileTree";
import { buildTree, folderPaths } from "@/components/drive/tree";
import { Markdown } from "@/components/Markdown";
import { PendingLines } from "@/components/screen/Pending";
import { SkillAddMenu } from "@/app/(app)/skills/_components/SkillAddMenu";
import { SkillFilePreview } from "@/app/(app)/skills/_components/SkillFolderView";
import { isMarkdownPath, splitSkillText } from "@/app/(app)/skills/_components/skillText";
import type { OrgSkillEntry } from "@/app/(app)/skills/_lib/loadSkills";
import { paths } from "@/lib/paths";

import { chosenFile, skillNameOf, type AppFile, type AppFileSet } from "../_lib/appDetail";

import { OrgSkillPane } from "./OrgSkillPane";

/**
 * 앱 상세의 「파일」 탭(2026-11-17, 실물 Claude 의 플러그인 「Files」). 위에 버전 줄(「이름 1.3.0 · 현재 ▾」), 아래에 왼쪽 파일 나무와 오른쪽 미리보기(경로 머리 · 렌더링/코드)다.
 * 연 파일은 주소다(`/apps/<번호>/files/skills/<이름>/SKILL.md`). 나무에서 고르면 곧바로 서고(`useOptimistic`) 주소가 따라간다.
 *
 * ⚠ 조직 앱이면 버전 줄 옆에 「스킬 추가」가 서고, 스킬의 파일을 열면 미리보기 밑에 그 스킬을 고치는 자리(`OrgSkillPane`)가 선다. 옛 스킬 편집기의 일을 모두 여기서 한다.
 * ⚠ 압축 파일로 받는 창구가 아직 없어 받기 단추는 세우지 않는다.
 * ⚠ 버전은 지금 버전 하나만 읽는다. 지난 버전은 조직 앱 스킬의 버전 목록이 보인다.
 */
function Preview({ file, rendered }: { readonly file: AppFile; readonly rendered: boolean })
{
    const markdown = rendered && isMarkdownPath(file.path);

    if (file.skill !== undefined)
    {
        return <SkillFilePreview skillId={file.skill.id} version={file.skill.version} file={file.skill.file} rendered={markdown} label={file.path} />;
    }

    const content = file.content ?? "";

    return markdown
        ? <div aria-label={`${file.path} 보기`} className="min-h-24 overflow-auto px-1"><Markdown text={splitSkillText(content).body} /></div>
        : <pre aria-label={`${file.path} 내용`} className="min-h-24 overflow-auto whitespace-pre-wrap font-mono text-[length:var(--ui-text-xs)]">{content}</pre>;
}

function ViewToggle({ rendered, onChange }: { readonly rendered: boolean; readonly onChange: (rendered: boolean) => void })
{
    return (
        <div role="group" aria-label="보기 방식" className="flex rounded-md bg-muted p-0.5">
            <Button type="button" size="icon-sm" variant={rendered ? "secondary" : "ghost"} aria-label="미리보기" aria-pressed={rendered} onClick={() => onChange(true)}><Eye aria-hidden /></Button>
            <Button type="button" size="icon-sm" variant={rendered ? "ghost" : "secondary"} aria-label="원문" aria-pressed={!rendered} onClick={() => onChange(false)}><Code aria-hidden /></Button>
        </div>
    );
}

export function FilesTab({ id, set, path, org }: {
    readonly id: string;
    readonly set: AppFileSet;
    /** 주소의 파일 경로. 없으면 첫 `SKILL.md` 를 연다 */
    readonly path: string | undefined;
    /** 조직 앱이면 그 스킬들과 스킬을 더할 수 있는지 */
    readonly org?: { readonly skills: ReadonlyArray<OrgSkillEntry>; readonly canAdd: boolean };
})
{
    const router = useRouter();
    const [open, setOpen] = useOptimistic(chosenFile(set, path)?.path);
    const [rendered, setRendered] = useState(true);
    const nodes = useMemo(() => buildTree(set.files.map((file) => file.path), { memory: false }), [set]);
    const chosen = chosenFile(set, open);
    const skillName = chosen === undefined ? undefined : skillNameOf(chosen.path);
    const entry = org?.skills.find((skill) => skill.detail.name === skillName);

    const choose = (next: string): void => startTransition(() =>
    {
        setOpen(next);
        router.push(paths.appFiles(id, next));
    });

    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2">
                <NativeSelect aria-label="버전" value="current" onChange={() => undefined}>
                    <NativeSelectOption value="current">{set.label}</NativeSelectOption>
                </NativeSelect>
                {org?.canAdd === true ? <span className="ml-auto"><SkillAddMenu appId={id} /></span> : null}
            </div>
            <div data-slot="app-files" className="grid overflow-hidden rounded-xl border md:grid-cols-[minmax(12rem,18rem)_minmax(0,1fr)]">
                <nav aria-label="파일" className="flex flex-col gap-1 border-b p-2 text-[length:var(--ui-text-sm)] md:border-r md:border-b-0">
                    <FileTree nodes={nodes} open={chosen?.path ?? null} onOpen={choose} memory={false} expandedAtFirst={folderPaths(nodes)} />
                </nav>
                {chosen === undefined
                    ? <p className="p-4 text-[length:var(--ui-text-sm)] text-muted-foreground">올라온 파일이 없어요.</p>
                    : (
                        <div className="flex min-w-0 flex-col gap-3 p-4">
                            <div className="flex items-center gap-2">
                                <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--ui-text-sm)] text-muted-foreground">{`/${chosen.path}`}</span>
                                {isMarkdownPath(chosen.path) ? <ViewToggle rendered={rendered} onChange={setRendered} /> : null}
                            </div>
                            <Preview file={chosen} rendered={rendered} />
                            {entry === undefined ? null : <OrgSkillPane key={entry.detail.id} appId={id} entry={entry} />}
                        </div>
                    )}
            </div>
        </div>
    );
}

/** 「파일」 탭이 오기 전의 얼굴. 같은 버전 줄과 나무 · 미리보기의 두 칸이 서고 값 자리만 막대다 */
export function FilesPending()
{
    return (
        <div aria-busy className="flex flex-col gap-4">
            <div className="flex items-center gap-2"><NativeSelect aria-hidden disabled><NativeSelectOption value="">…</NativeSelectOption></NativeSelect></div>
            <div aria-hidden className="grid overflow-hidden rounded-xl border md:grid-cols-[minmax(12rem,18rem)_minmax(0,1fr)]">
                <div className="border-b p-3 md:border-r md:border-b-0"><PendingLines lines={4} className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]" /></div>
                <div className="p-4"><PendingLines lines={6} className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]" /></div>
            </div>
        </div>
    );
}
