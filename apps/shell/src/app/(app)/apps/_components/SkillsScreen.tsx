"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { PendingText } from "@os-playground/blocks/pending";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";
import { Plus, Sparkles } from "@os-playground/ui/icons";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { createSkill, listSkills, type SkillRow, type SkillSource } from "@/lib/attachApi";
import { paths } from "@/lib/paths";
import { ErrorText } from "@/components/screen/ErrorText";

import { SkillFolderPicker } from "./SkillFolderPicker";

/**
 * 앱 › 스킬. 앱에 속하지 않은 독립 스킬을 만들고 본다(2026-11-06). 판이 쌓이고, 사람이 올린 판은 곧바로 서며, 에이전트가 올린 판은 제안으로 사람이 정하기를 기다린다.
 *
 * ⚠ 스킬은 폴더다(2026-11-07). 맨 위의 `SKILL.md` 는 맨 앞의 `name` 이 스킬 이름과 같아야 하고 `description` 이 있어야 한다.
 *    폴더를 고르지 않으면 적은 `SKILL.md` 글 하나뿐인 폴더로 만든다.
 * ⚠ 스킬을 붙이는 일은 팀 · 프로젝트 · 배포의 「앱 · 스킬」에서 한다. 여기서는 붙이지 않는다.
 */
const template = (name: string): string => `---\nname: ${name === "" ? "my-skill" : name}\ndescription: 이 스킬을 언제 쓰는지 한 줄로 적어 주세요.\n---\n\n여기에 스킬이 알려 줄 내용을 적어 주세요.\n`; // ux-writing: 새 스킬의 본보기 SKILL.md 다. 사람이 고쳐 쓰는 원문이다

function CreateDialog({ open, onOpenChange, onCreated }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly onCreated: (id: string) => void })
{
    const [name, setName] = useState("");
    const [content, setContent] = useState("");
    const [folder, setFolder] = useState<Extract<SkillSource, { kind: "folder" }> | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const save = (): void =>
    {
        setSaving(true);
        setError(null);
        void createSkill(name.trim(), folder ?? { kind: "text", content: content === "" ? template(name.trim()) : content }).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setName("");
            setContent("");
            setFolder(null);
            onOpenChange(false);
            onCreated(sent.value.id);
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>스킬 만들기</DialogTitle></DialogHeader>
                <Field>
                    <FieldLabel htmlFor="skill-name">이름</FieldLabel>
                    <Input id="skill-name" value={name} placeholder="korean-commit" onChange={(event) => setName(event.target.value)} />
                    <FieldDescription>소문자, 숫자, 하이픈으로 적어 주세요. 만든 뒤에는 바꿀 수 없어요.</FieldDescription>
                </Field>
                <Field>
                    <SkillFolderPicker label="스킬 폴더" folder={folder} onFolder={setFolder} disabled={saving} />
                    <FieldDescription>맨 위에 SKILL.md가 있는 폴더를 골라 주세요. 고르지 않으면 아래 SKILL.md 하나로 만들어요.</FieldDescription>
                </Field>
                {folder === null
                    ? (
                        <Field>
                            <FieldLabel htmlFor="skill-content">SKILL.md</FieldLabel>
                            <Textarea id="skill-content" rows={10} className="font-mono text-[length:var(--ui-text-sm)]" placeholder={template(name.trim())} value={content} onChange={(event) => setContent(event.target.value)} />
                            <FieldDescription>비워 두면 예시 글로 만들어요.</FieldDescription>
                        </Field>
                    )
                    : null}
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                    <Button disabled={saving || name.trim() === ""} onClick={save}>만들기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}

export function SkillsScreen()
{
    const router = useRouter();
    const [skills, setSkills] = useState<ReadonlyArray<SkillRow> | undefined | null>(null);
    const [creating, setCreating] = useState(false);

    const load = useCallback((): void =>
    {
        void listSkills().then(setSkills);
    }, []);

    useEffect(load, [load]);

    return (
        <ScreenFrame title="스킬" actions={<Button onClick={() => setCreating(true)}><Plus data-icon="inline-start" aria-hidden />스킬 만들기</Button>}>
            {skills === undefined
                    ? <ErrorText>스킬을 읽지 못했어요. 새로고침해 주세요.</ErrorText>
                    : skills?.length === 0
                        ? <EmptyState media={<Sparkles className="size-6" aria-hidden />} title="아직 만든 스킬이 없어요" description="앱에 속하지 않은 스킬을 만들어 팀 · 프로젝트 · 배포에 붙일 수 있어요." action={<Button onClick={() => setCreating(true)}>스킬 만들기</Button>} />
                        : (
                            <ul aria-label="스킬" aria-busy={skills === null || undefined} data-reveal={skills === null ? undefined : ""} className="flex flex-col gap-2">
                                {skills === null ? [7, 10].map((length) => (
                                    <li key={length} aria-hidden>
                                        <Card className="flex-row items-center gap-3 px-4 py-3">
                                            <div className="flex min-w-0 flex-col">
                                                <span className="font-medium"><PendingText length={length} /></span>
                                                <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground"><PendingText length={length * 3} /></span>
                                            </div>
                                        </Card>
                                    </li>
                                )) : skills.map((skill) => (
                                    <li key={skill.id} data-skill={skill.name}>
                                        <Card className="flex-row items-center gap-3 px-4 py-3">
                                            <div className="flex min-w-0 flex-col">
                                                <Link href={paths.skill(skill.id)} className="font-medium hover:underline">{skill.name}</Link>
                                                {skill.description === undefined ? null : <span className="truncate text-[length:var(--ui-text-sm)] text-muted-foreground">{skill.description}</span>}
                                            </div>
                                            <div className="ml-auto flex items-center gap-2">
                                                {skill.pending === 0 ? null : <Badge variant="secondary">{`제안 ${skill.pending}`}</Badge>}
                                                <Badge variant="outline">{skill.current === undefined ? "승인한 버전 없음" : `v${skill.current}`}</Badge>
                                            </div>
                                        </Card>
                                    </li>
                                ))}
                            </ul>
                        )}
            <CreateDialog open={creating} onOpenChange={setCreating} onCreated={(id) => router.push(paths.skill(id))} />
        </ScreenFrame>
    );
}
