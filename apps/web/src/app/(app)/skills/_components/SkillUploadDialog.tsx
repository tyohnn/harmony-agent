"use client";

import { useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import JSZip from "jszip";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { File as FileIcon, Upload, X } from "@os-playground/ui/icons";

import { createSkill, type SkillSource } from "@/lib/skillsApi";
import { sizeLabel } from "@/lib/skillFolder";

import { findSkillRoot, readSkillMd, uploadKind } from "./skillUpload";

/**
 * 스킬 업로드(실물 Claude 의 같은 화면, 2026-11-17 에 따로 선 주소에서 조직 앱 상세의 창으로 옮겼다). 파일을 끌어 놓거나 선택해 한 번에 여럿을 올린다.
 * 파일 하나가 스킬 하나이고 모두 이 조직 앱에 든다. 파일마다 결과가 따로 선다.
 *
 * ⚠ 바이트 업로드라 브라우저가 창구를 그대로 호출한다(큰 몸 예외 — 서명한 업로드 주소로 옮길 몫). 액션의 몸 한도와 Vercel 의 4.5MB 에 걸린다.
 * ⚠ 하나라도 실패하면 창에 남아 이유를 보이고, 올라간 파일은 목록에서 빠진다. 모두 올라가면 창을 닫고 서버가 앱 상세를 다시 그린다(`router.refresh()`).
 */
interface Picked
{
    readonly key: number;
    readonly file: File;
    readonly problem?: string;
}

type Outcome = { readonly ok: true } | { readonly ok: false; readonly reason: string };

const upload = async (file: File, appId: string): Promise<Outcome> =>
{
    const kind = uploadKind(file.name);

    if (kind === undefined)
    {
        return { ok: false, reason: ".md · .zip · .skill 파일만 업로드할 수 있어요." };
    }

    let source: SkillSource;
    let text: string;

    if (kind === "md")
    {
        text = await file.text();
        source = { kind: "text", content: text };
    }
    else
    {
        const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(() => undefined);

        if (zip === undefined)
        {
            return { ok: false, reason: "압축 파일을 열지 못했어요. 파일이 깨졌는지 확인해 주세요." };
        }

        const names = Object.values(zip.files).filter((entry) => !entry.dir).map((entry) => entry.name);
        const root = findSkillRoot(names.map((path) => ({ path, size: 0 })));

        if (!root.ok)
        {
            return root;
        }

        const files = (await Promise.all(root.paths.map(async (path) => ({ path, file: await zip.file(`${root.prefix}${path}`)?.async("blob") }))))
            .flatMap((each) => (each.file === undefined ? [] : [{ path: each.path, file: each.file }]));
        // 풀기 전에는 크기를 모르므로, 푼 크기로 한도를 한 번 더 본다
        const sized = findSkillRoot(files.map((each) => ({ path: each.path, size: each.file.size })));

        if (!sized.ok)
        {
            return sized;
        }

        const entry = files.find((each) => each.path === "SKILL.md");

        text = entry === undefined ? "" : await entry.file.text();
        source = { kind: "folder", files };
    }

    const read = readSkillMd(text);

    if (!read.ok)
    {
        return read;
    }

    const sent = await createSkill(read.name, source, appId);

    return sent.ok ? { ok: true } : { ok: false, reason: sent.error };
};

/** `appId` 는 스킬이 들 조직 앱이다 */
export function SkillUploadDialog({ appId, open, onOpenChange }: { readonly appId: string; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const input = useRef<HTMLInputElement | null>(null);
    const serial = useRef(0);
    const [picked, setPicked] = useState<ReadonlyArray<Picked>>([]);
    const [over, setOver] = useState(false);
    const [busy, setBusy] = useState(false);

    const close = (next: boolean): void =>
    {
        if (!next)
        {
            setPicked([]);
        }

        onOpenChange(next);
    };

    const add = (list: ReadonlyArray<File>): void =>
    {
        setPicked((current) => [...current, ...list.map((file) => ({ key: (serial.current += 1), file }))]);
    };

    const drop = (event: DragEvent<HTMLDivElement>): void =>
    {
        event.preventDefault();
        setOver(false);
        add([...event.dataTransfer.files]);
    };

    const send = (): void =>
    {
        setBusy(true);
        void Promise.all(picked.map(async (each) => ({ each, outcome: await upload(each.file, appId) }))).then((results) =>
        {
            const failed = results.flatMap(({ each, outcome }) => (outcome.ok ? [] : [{ ...each, problem: outcome.reason }]));

            setBusy(false);
            router.refresh();

            if (failed.length === 0)
            {
                close(false);

                return;
            }

            setPicked(failed);
        });
    };

    return (
        <Dialog open={open} onOpenChange={close}>
            <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-lg">
                <DialogHeader><DialogTitle>스킬 업로드</DialogTitle></DialogHeader>
                <section aria-label="스킬 파일" className="flex flex-col gap-2">
                    <div
                        data-slot="skill-drop"
                        data-over={over || undefined}
                        role="button"
                        tabIndex={0}
                        className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-10 text-center hover:bg-muted/30 focus-visible:outline-2 focus-visible:outline-ring data-over:border-ring data-over:bg-muted/40"
                        onClick={() => input.current?.click()}
                        onKeyDown={(event) =>
                        {
                            if (event.key === "Enter" || event.key === " ")
                            {
                                event.preventDefault();
                                input.current?.click();
                            }
                        }}
                        onDragOver={(event) =>
                        {
                            event.preventDefault();
                            setOver(true);
                        }}
                        onDragLeave={() => setOver(false)}
                        onDrop={drop}
                    >
                        <Upload className="size-5 text-muted-foreground" aria-hidden />
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                            스킬 파일을 여기로 끌어 놓거나{" "}
                            <span className="underline">찾아보기</span>
                        </p>
                        <input
                            ref={input}
                            type="file"
                            hidden
                            onClick={(event) => event.stopPropagation()}
                            multiple
                            accept=".md,.zip,.skill"
                            aria-label="스킬 파일"
                            onChange={(event) =>
                            {
                                add([...(event.target.files ?? [])]);
                                event.target.value = "";
                            }}
                        />
                    </div>
                    <ul className="list-disc pl-5 text-[length:var(--ui-text-sm)] text-muted-foreground">
                        <li>.md 파일 맨 위에 name과 description을 적어 주세요.</li>
                        <li>.zip · .skill 파일에는 SKILL.md가 들어 있어야 해요.</li>
                    </ul>
                </section>
                {picked.length === 0
                    ? null
                    : (
                        <ul aria-label="선택한 파일" className="flex flex-col">
                            {picked.map((each) => (
                                <li key={each.key} className="flex items-center gap-3 border-b border-border px-1 py-2">
                                    <FileIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                                    <div className="flex min-w-0 flex-1 flex-col">
                                        <span className="truncate text-[length:var(--ui-text-sm)]">{each.file.name}<span className="text-muted-foreground">{` · ${sizeLabel(each.file.size)}`}</span></span>
                                        {each.problem === undefined ? null : <span role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{each.problem}</span>}
                                    </div>
                                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`${each.file.name} 제거`} disabled={busy} onClick={() => setPicked(picked.filter((other) => other.key !== each.key))}><X aria-hidden /></Button>
                                </li>
                            ))}
                        </ul>
                    )}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => close(false)}>닫기</Button>
                    <Button disabled={picked.length === 0 || busy} onClick={send}>업로드하기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
