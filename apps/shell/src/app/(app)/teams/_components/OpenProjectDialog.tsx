"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";

import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { openProjectAction } from "@/app/(app)/_lib/projectActions";
import { paths } from "@/lib/paths";
import { listTeams, type TeamDetail, type TeamRow, type Visibility } from "@/lib/teamsApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 팀 › 프로젝트 열기. 이름 · 함께할 다른 팀을 선택하고 열면 그 프로젝트의 화면으로 간다.
 *
 * ⚠ 이 팀이 연 팀이 되어 참여한 팀의 맨 앞에 선다. 함께하는 팀들은 같은 자격으로 프로젝트 공간을 읽고 쓴다.
 * ⚠ 코디네이터는 고르지 않는다. 프로젝트의 코디네이터는 늘 하모니다(2026-11-17, `docs/decisions/2026-11-17-사이드바에는-프로젝트만-카드로-세운다.md`).
 */
export function OpenProjectDialog({ team, open, onOpenChange }: { readonly team: TeamDetail; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const [name, setName] = useState("");
    const [visibility, setVisibility] = useState<Visibility>("public");
    const [purpose, setPurpose] = useState("");
    const [others, setOthers] = useState<ReadonlyArray<TeamRow>>([]);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        void listTeams().then((teams) => setOthers((teams ?? []).filter((row) => row.id !== team.team.id)));
    }, [open, team.team.id]);

    const pick = (id: string, checked: boolean): void =>
    {
        setPicked((current) => new Set(checked ? [...current, id] : [...current].filter((each) => each !== id)));
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>프로젝트 만들기</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-5"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        startSaving(async () =>
                        {
                            setError(null);

                            const sent = await openProjectAction({
                                name,
                                originTeamId: team.team.id,
                                teamIds: [...picked],
                                visibility,
                                purpose,
                            });

                            return sent.ok ? router.push(paths.project(sent.value.id)) : setError(sent.error);
                        });
                    }}
                >
                    <Field>
                        <FieldLabel htmlFor="project-name">이름</FieldLabel>
                        <Input id="project-name" placeholder="예: 11월 캠페인" value={name} autoFocus onChange={(event) => setName(event.target.value)} />
                    </Field>
                    <VisibilityChoice value={visibility} onChange={setVisibility} />
                    <PurposeInput value={purpose} onChange={setPurpose} />
                    {others.length === 0
                        ? null
                        : (
                            <FieldSet>
                                <FieldLegend variant="label">함께할 팀 (선택)</FieldLegend>
                                {/* ⚠ 팀이 많으면 창이 화면보다 길어져 「열기」가 화면 밖으로 밀린다. 팀 목록만 그 안에서 넘긴다 */}
                                <div className="flex max-h-48 flex-col gap-3 overflow-y-auto">
                                    {others.map((other) => (
                                        <Field key={other.id} orientation="horizontal">
                                            <Checkbox
                                                id={`team-${other.id}`}
                                                checked={picked.has(other.id)}
                                                onCheckedChange={(checked) => pick(other.id, checked)}
                                            />
                                            <FieldLabel htmlFor={`team-${other.id}`} className="font-normal">{other.name}</FieldLabel>
                                        </Field>
                                    ))}
                                </div>
                            </FieldSet>
                        )}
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
