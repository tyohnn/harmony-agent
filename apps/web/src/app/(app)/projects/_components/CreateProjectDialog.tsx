"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";

import { openProjectAction } from "@/app/(app)/_lib/projectActions";
import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import type { Visibility } from "@/lib/projectApi";

/**
 * 프로젝트 만들기. 사이드바의 「프로젝트 만들기」 · 검색 창의 「새 프로젝트」가 여는 창이다. 이름 · 목적(비워도 된다) · 공개 범위(기본 공개)를 받고,
 * 만들면 그 프로젝트로 간다. Claude 의 「새 프로젝트」(이름 → 하려는 일 → 닫기 · 만들기)를 따라 한 장에 둔다.
 *
 * ⚠ 팀과 코디네이터는 고르지 않는다(2026-11-17). 코디네이터는 늘 하모니이고, 일을 맡길 에이전트는 프로젝트 화면 「에이전트」 탭에서 더한다.
 * ⚠ 사이드바가 띄운 창은 화면을 옮겨도 남으므로 만들면 닫고 간다.
 */
export function CreateProjectDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const [name, setName] = useState("");
    const [visibility, setVisibility] = useState<Visibility>("public");
    const [purpose, setPurpose] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader><DialogTitle>새 프로젝트</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();

                        startSaving(async () =>
                        {
                            setError(null);

                            const sent = await openProjectAction({ name, visibility, purpose });

                            if (!sent.ok)
                            {
                                setError(sent.error);

                                return;
                            }

                            setName("");
                            setVisibility("public");
                            setPurpose("");
                            onOpenChange(false);
                            router.push(paths.project(sent.value.id));
                        });
                    }}
                >
                    <Input aria-label="새 프로젝트 이름" placeholder="예: 11월 캠페인" value={name} maxLength={80} autoFocus onChange={(event) => setName(event.target.value)} />
                    <PurposeInput value={purpose} onChange={setPurpose} />
                    <VisibilityChoice value={visibility} onChange={setVisibility} />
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
