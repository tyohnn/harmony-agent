"use client";

import { useState } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";
import { File, Plus, X } from "@os-playground/ui/icons";

import { ErrorText } from "@/components/screen/ErrorText";
import { createSkill, type SkillSource } from "@/lib/attachApi";

import { SkillFolderPicker } from "./SkillFolderPicker";
import { cleanPath, descriptionOf, draftBlob, nextFilePath, pathProblem, SKILL_ENTRY_PATH, skillTemplate, withDescription, withName, type DraftFile } from "./skillText";

/**
 * 스킬 만들기(2026-11-08). 이름 · 설명 · 파일 여럿을 한 창에서 고친다.
 *
 * ⚠ 설명 칸은 `SKILL.md` 앞머리의 `description` 이고, 이름 칸은 앞머리의 `name` 이다. 칸을 고치면 앞머리가 따라 바뀌고,
 *    편집기에서 앞머리를 직접 고쳐도 설명 칸이 따라온다(글이 정본이다). 앞머리 틀은 지우지 않는다.
 * ⚠ `SKILL.md` 하나뿐이면 글 하나로, 파일을 더했으면 폴더로 만든다. 폴더를 고르거나 끌어 놓으면 편집기 대신 그 폴더가 판이 된다.
 * ⚠ `+ 파일 더하기` 를 누르면 왼쪽에 파일 목록이 선다. 더한 파일은 글 파일이다.
 */
interface Extra extends DraftFile
{
    readonly key: number;
}

type FolderSource = Extract<SkillSource, { kind: "folder" }>;

export function SkillCreateDialog({ open, onOpenChange, onCreated }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly onCreated: (id: string) => void })
{
    const [name, setName] = useState("");
    const [entry, setEntry] = useState<string | null>(null);
    const [extras, setExtras] = useState<ReadonlyArray<Extra>>([]);
    const [active, setActive] = useState<number | "entry">("entry");
    const [serial, setSerial] = useState(0);
    const [folder, setFolder] = useState<FolderSource | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const text = entry ?? skillTemplate(name.trim(), "");
    const chosen = active === "entry" ? undefined : extras.find((extra) => extra.key === active);
    const problems = extras.map((extra) => pathProblem(extra.path, extras.filter((other) => other.key !== extra.key).map((other) => cleanPath(other.path))));
    const blocked = problems.some((problem) => problem !== undefined);

    const rename = (value: string): void =>
    {
        setName(value);
        setEntry(withName(text, value.trim()));
    };

    const addFile = (): void =>
    {
        const key = serial + 1;

        setSerial(key);
        setExtras([...extras, { key, path: nextFilePath(extras.map((extra) => cleanPath(extra.path))), content: "" }]);
        setActive(key);
    };

    const change = (key: number, patch: Partial<DraftFile>): void => setExtras(extras.map((extra) => (extra.key === key ? { ...extra, ...patch } : extra)));

    const remove = (key: number): void =>
    {
        setExtras(extras.filter((extra) => extra.key !== key));
        setActive("entry");
    };

    const reset = (): void =>
    {
        setName("");
        setEntry(null);
        setExtras([]);
        setActive("entry");
        setFolder(null);
        setError(null);
    };

    const save = (): void =>
    {
        const source: SkillSource = folder
            ?? (extras.length === 0
                ? { kind: "text", content: text }
                : { kind: "folder", files: [{ path: SKILL_ENTRY_PATH, file: draftBlob(text) }, ...extras.map((extra) => ({ path: cleanPath(extra.path), file: draftBlob(extra.content) }))] });

        setSaving(true);
        setError(null);
        void createSkill(name.trim(), source).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            reset();
            onOpenChange(false);
            onCreated(sent.value.id);
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-3xl">
                <DialogHeader><DialogTitle>스킬 만들기</DialogTitle></DialogHeader>
                <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                        <FieldLabel htmlFor="skill-name">이름</FieldLabel>
                        <Input id="skill-name" value={name} placeholder="korean-commit" onChange={(event) => rename(event.target.value)} />
                        <FieldDescription>소문자 · 숫자 · 하이픈으로 적어 주세요. 만든 뒤에는 바꿀 수 없어요.</FieldDescription>
                    </Field>
                    <Field>
                        <FieldLabel htmlFor="skill-description">설명</FieldLabel>
                        <Input id="skill-description" value={descriptionOf(text)} disabled={folder !== null} placeholder="한국어 커밋 메시지를 쓸 때" onChange={(event) => setEntry(withDescription(text, event.target.value))} />
                    </Field>
                </div>
                <SkillFolderPicker label="스킬 폴더" folder={folder} onFolder={setFolder} disabled={saving} zone />
                {folder === null
                    ? (
                        <div className={extras.length === 0 ? "flex flex-col gap-2" : "grid gap-3 sm:grid-cols-[minmax(10rem,14rem)_1fr]"}>
                            {extras.length === 0
                                ? null
                                : (
                                    <nav aria-label="만들 파일" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">
                                        <button type="button" aria-current={active === "entry" ? "true" : undefined} className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-muted/60 ${active === "entry" ? "bg-muted font-medium" : ""}`} onClick={() => setActive("entry")}>
                                            <File className="size-3.5 shrink-0" aria-hidden />{SKILL_ENTRY_PATH}
                                        </button>
                                        {extras.map((extra, index) => (
                                            <button key={extra.key} type="button" aria-current={active === extra.key ? "true" : undefined} className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-left hover:bg-muted/60 ${active === extra.key ? "bg-muted font-medium" : ""}`} onClick={() => setActive(extra.key)}>
                                                <File className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{extra.path === "" ? "이름 없는 파일" : extra.path}</span>
                                                {problems[index] === undefined ? null : <span aria-hidden className="ml-auto size-1.5 rounded-full bg-destructive" />}
                                            </button>
                                        ))}
                                    </nav>
                                )}
                            <div className="flex min-w-0 flex-col gap-2">
                                {chosen === undefined
                                    ? (
                                        <Field>
                                            <FieldLabel htmlFor="skill-content">SKILL.md</FieldLabel>
                                            <Textarea id="skill-content" rows={12} className="font-mono text-[length:var(--ui-text-sm)]" value={text} onChange={(event) => setEntry(event.target.value)} />
                                        </Field>
                                    )
                                    : (
                                        <>
                                            <div className="flex items-end gap-2">
                                                <Field className="flex-1">
                                                    <FieldLabel htmlFor="skill-file-path">파일 이름</FieldLabel>
                                                    <Input id="skill-file-path" value={chosen.path} className="font-mono" onChange={(event) => change(chosen.key, { path: event.target.value })} />
                                                </Field>
                                                <Button type="button" variant="ghost" size="icon" aria-label={`${chosen.path} 빼기`} onClick={() => remove(chosen.key)}><X aria-hidden /></Button>
                                            </div>
                                            {problems[extras.indexOf(chosen)] === undefined ? null : <ErrorText size="sm">{problems[extras.indexOf(chosen)]}</ErrorText>}
                                            <Textarea aria-label={`${chosen.path} 내용`} rows={12} className="font-mono text-[length:var(--ui-text-sm)]" value={chosen.content} onChange={(event) => change(chosen.key, { content: event.target.value })} />
                                        </>
                                    )}
                                <div>
                                    <Button type="button" variant="outline" size="sm" disabled={saving} onClick={addFile}><Plus data-icon="inline-start" aria-hidden />파일 더하기</Button>
                                </div>
                            </div>
                        </div>
                    )
                    : null}
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter className="items-center sm:justify-between">
                    <Badge variant="outline">초안</Badge>
                    <div className="flex gap-2">
                        <Button variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button disabled={saving || name.trim() === "" || blocked} onClick={save}>만들기</Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
