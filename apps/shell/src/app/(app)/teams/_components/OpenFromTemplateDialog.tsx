"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { openFromTemplateAction } from "@/app/(app)/_lib/templateActions";
import { paths } from "@/lib/paths";
import type { TeamTemplateView } from "@/lib/templatesApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 팀 › 템플릿으로 프로젝트 열기. 팀이 실행되는 템플릿의 프로젝트 템플릿대로 폴더 · 파일을 세우고, 첫 메시지가 있으면 팀 코디네이터에게 맡긴다.
 * 열면 그 프로젝트의 채널로 간다.
 *
 * ⚠ 이 팀이 연 팀이 되고 코디네이터는 팀 코디네이터다. 팀 코디네이터가 없는 팀이면 열지 않는다(409). 함께할 팀과 코디네이터를 선택하려면 「프로젝트 열기」를 쓴다.
 */
export function OpenFromTemplateDialog({ teamId, template, open, onOpenChange }: {
    readonly teamId: string;
    readonly template: NonNullable<TeamTemplateView>;
    readonly open: boolean;
    readonly onOpenChange: (open: boolean) => void;
})
{
    const router = useRouter();
    const [name, setName] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();
    const { project } = template;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>템플릿으로 프로젝트 만들기</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-5"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        startSaving(async () =>
                        {
                            setError(null);

                            const sent = await openFromTemplateAction(teamId, name);

                            return sent.ok ? router.push(paths.project(sent.value.id)) : setError(sent.error);
                        });
                    }}
                >
                    <Field>
                        <FieldLabel htmlFor="template-project-name">이름</FieldLabel>
                        <Input id="template-project-name" placeholder="예: 11월 콘텐츠" value={name} autoFocus onChange={(event) => setName(event.target.value)} />
                    </Field>
                    <div className="flex flex-col gap-2 text-[length:var(--ui-text-sm)]">
                        <span className="font-medium">생기는 것</span>
                        {project.folders.length === 0 && project.files.length === 0
                            ? <p className="text-muted-foreground">폴더와 파일이 없는 빈 프로젝트예요.</p>
                            : (
                                <ul aria-label="생길 폴더와 파일" className="flex flex-wrap gap-1.5">
                                    {project.folders.map((folder) => <li key={`folder-${folder}`}><Badge variant="outline">{folder}/</Badge></li>)}
                                    {project.files.map((path) => <li key={`file-${path}`}><Badge variant="secondary">{path}</Badge></li>)}
                                </ul>
                            )}
                        {project.firstMessage === undefined ? null : <p className="text-muted-foreground">열면 팀 코디네이터에게 첫 메시지를 보내요.</p>}
                    </div>
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || name.trim() === ""}>만들기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
