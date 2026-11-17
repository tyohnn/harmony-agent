"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";

import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { createTeamAction } from "@/app/(app)/_lib/teamActions";
import { paths } from "@/lib/paths";
import type { Visibility } from "@/lib/teamsApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 팀 만들기. 이름 · 공개 범위(기본 공개) · 목적(비워도 된다)을 받고, 만들면 그 팀의 채널로 간다. 팀을 만들면 팀 공간이 함께 서고 만든 사람이 첫 팀원이다.
 */
export function CreateTeamDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const [name, setName] = useState("");
    const [visibility, setVisibility] = useState<Visibility>("public");
    const [purpose, setPurpose] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>팀 만들기</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        startSaving(async () =>
                        {
                            setError(null);

                            const sent = await createTeamAction(name, visibility, purpose);

                            if (!sent.ok)
                            {
                                setError(sent.error);

                                return;
                            }

                            // ⚠ 사이드바가 연 다이얼로그는 화면을 옮겨도 남으므로 닫고 간다
                            setName("");
                            setVisibility("public");
                            setPurpose("");
                            onOpenChange(false);
                            router.push(paths.team(sent.value.id));
                        });
                    }}
                >
                    <Input aria-label="팀 이름" placeholder="예: 콘텐츠 마케팅" value={name} autoFocus onChange={(event) => setName(event.target.value)} />
                    <VisibilityChoice value={visibility} onChange={setVisibility} />
                    <PurposeInput value={purpose} onChange={setPurpose} />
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
