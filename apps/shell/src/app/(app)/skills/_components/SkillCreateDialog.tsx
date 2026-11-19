"use client";

import { useState, useTransition } from "react";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ErrorText } from "@/components/screen/ErrorText";
import { createSkillAction } from "@/app/(app)/_lib/skillActions";
import { createSkill, type SkillRow } from "@/lib/skillsApi";

import { LineEditor } from "./LineEditor";
import { SkillFileExplorer } from "./SkillFileExplorer";
import { cleanPath, descriptionOf, draftBlob, SKILL_ENTRY_PATH, skillTemplate, withDescription, withName, type DraftFile } from "./skillText";
import { foldersWithout } from "./skillTree";

/**
 * 스킬 만들기(2026-11-08). 이름 · 설명 · 파일 여럿을 한 창에서 고친다. 조직 앱의 페이지가 열고 그 앱에 더한다(2026-11-16, `appId`).
 *
 * ⚠ 설명 칸은 `SKILL.md` 앞머리의 `description` 이고, 이름 칸은 앞머리의 `name` 이다. 칸을 고치면 앞머리가 따라 바뀌고,
 *    편집기에서 앞머리를 직접 고쳐도 설명 칸이 따라온다(글이 정본이다). 앞머리 프레임은 삭제하지 않는다.
 * ⚠ `SKILL.md` 하나뿐이면 글 하나로, 파일을 더했으면 폴더로 만든다. 왼쪽 파일 나무(`SkillFileExplorer`)에서 VS Code 처럼 「새 파일」 · 「새 폴더」로 폴더 구조를 짠다.
 *    폴더째 올리는 것은 스킬의 「버전」 탭과 업로드 화면이 한다.
 * ⚠ 글 하나(JSON)로 만들 때는 Server Action 이다. 파일을 더해 폴더로 만들 때는 바이트 몸이 액션의 몸 한도를 넘을 수 있어 브라우저가 창구를 그대로 호출한다
 *    (큰 몸 예외 — 서명한 업로드 주소로 옮길 몫). 만든 뒤에는 화면이 그 스킬이 든 앱의 「파일」 탭으로 옮겨 간다(2026-11-17).
 */
interface Extra extends DraftFile
{
    readonly key: number;
}

export function SkillCreateDialog({ open, onOpenChange, onCreated, appId }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly onCreated: (skill: SkillRow) => void; /** 스킬이 들 조직 앱. 비우면 스킬 이름으로 조직 앱을 새로 세운다 */ readonly appId?: string })
{
    const [name, setName] = useState("");
    const [entry, setEntry] = useState<string | null>(null);
    const [extras, setExtras] = useState<ReadonlyArray<Extra>>([]);
    const [folders, setFolders] = useState<ReadonlyArray<string>>([]);
    const [active, setActive] = useState<number | "entry">("entry");
    const [serial, setSerial] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();

    const text = entry ?? skillTemplate(name.trim(), "");
    const chosen = active === "entry" ? undefined : extras.find((extra) => extra.key === active);

    const rename = (value: string): void =>
    {
        setName(value);
        setEntry(withName(text, value.trim()));
    };

    const addFile = (path: string): void =>
    {
        const key = serial + 1;

        setSerial(key);
        setExtras([...extras, { key, path, content: "" }]);
        setActive(key);
    };

    const change = (key: number, patch: Partial<DraftFile>): void => setExtras(extras.map((extra) => (extra.key === key ? { ...extra, ...patch } : extra)));

    const removeFile = (key: number): void =>
    {
        setExtras((current) => current.filter((extra) => extra.key !== key));
        setActive("entry");
    };

    const reset = (): void =>
    {
        setName("");
        setEntry(null);
        setExtras([]);
        setFolders([]);
        setActive("entry");
        setError(null);
    };

    const save = (): void =>
    {
        // 폴더에 파일이 없으면 올리지 않는다(`folders` 는 나무에만 선다)
        const made = extras.length === 0
            ? () => createSkillAction(name.trim(), text, appId)
            : () => createSkill(name.trim(), { kind: "folder", files: [{ path: SKILL_ENTRY_PATH, file: draftBlob(text) }, ...extras.map((extra) => ({ path: cleanPath(extra.path), file: draftBlob(extra.content) }))] }, appId);

        setError(null);
        startTransition(async () =>
        {
            const sent = await made();

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            reset();
            onOpenChange(false);
            onCreated(sent.value);
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-4rem)] overflow-y-auto sm:max-w-5xl">
                <DialogHeader><DialogTitle>스킬 만들기</DialogTitle></DialogHeader>
                <div className="flex flex-col gap-4">
                    <Field>
                        <FieldLabel htmlFor="skill-name">이름</FieldLabel>
                        <Input id="skill-name" value={name} placeholder="korean-commit" onChange={(event) => rename(event.target.value)} />
                        <FieldDescription>소문자 · 숫자 · 하이픈으로 적어 주세요. 만든 뒤에는 바꿀 수 없어요.</FieldDescription>
                    </Field>
                    <Field>
                        <FieldLabel htmlFor="skill-description">설명</FieldLabel>
                        <Textarea id="skill-description" rows={3} value={descriptionOf(text)} placeholder="예: 한국어 커밋 메시지를 쓸 때" onChange={(event) => setEntry(withDescription(text, event.target.value))} />
                    </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-[minmax(12rem,16rem)_1fr]">
                    <SkillFileExplorer
                        files={extras}
                        folders={folders}
                        active={active}
                        disabled={saving}
                        onActive={setActive}
                        onAddFile={addFile}
                        onAddFolder={(path) => setFolders([...folders, path])}
                        onRemoveFile={removeFile}
                        onRemoveFolder={(path) => setFolders(foldersWithout(path, folders))}
                    />
                    <div className="flex min-w-0 flex-col gap-2">
                        {chosen === undefined
                            ? <LineEditor id="skill-content" label="SKILL.md" path={SKILL_ENTRY_PATH} value={text} onChange={setEntry} />
                            : <LineEditor key={chosen.key} label={`${chosen.path} 내용`} path={chosen.path} value={chosen.content} onChange={(content) => change(chosen.key, { content })} />}
                    </div>
                </div>
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter className="items-center sm:justify-between">
                    <Badge variant="outline">초안</Badge>
                    <div className="flex gap-2">
                        <Button variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button disabled={saving || name.trim() === ""} onClick={save}>만들기</Button>
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
