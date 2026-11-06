"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { paths } from "@/lib/paths";
import { actorKey, listTeams, openProject, teamDetail, type TeamDetail, type TeamRow, type Visibility } from "@/lib/teamsApi";

/**
 * 팀 › 프로젝트 열기. 이름 · 함께할 다른 팀 · 진행 담당을 고르고 열면 그 프로젝트의 화면으로 간다.
 *
 * ⚠ 이 팀이 연 팀이 되어 참여한 팀의 맨 앞에 선다. 함께하는 팀들은 같은 자격으로 프로젝트 공간을 읽고 쓴다.
 * ⚠ 진행 담당을 고르지 않으면 이 팀의 팀장이 맡는다(팀장이 없으면 비워 둔다). 고를 수 있는 이는 이 팀과 고른 팀의 팀원이다.
 */
type Member = TeamDetail["members"][number];

const keyOf = (member: Member): string => actorKey(member.type === "user" ? { type: "user", userId: member.userId } : { type: "instance", instanceId: member.instanceId });

export function OpenProjectDialog({ team, open, onOpenChange }: { readonly team: TeamDetail; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const [name, setName] = useState("");
    const [visibility, setVisibility] = useState<Visibility>("public");
    const [purpose, setPurpose] = useState("");
    const [others, setOthers] = useState<ReadonlyArray<TeamRow>>([]);
    const [rosters, setRosters] = useState<Readonly<Record<string, ReadonlyArray<Member>>>>({});
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [coordinator, setCoordinator] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        void listTeams().then(async (teams) =>
        {
            const rest = (teams ?? []).filter((row) => row.id !== team.team.id);
            const details = await Promise.all(rest.map(async (row) => [row.id, await teamDetail(row.id)] as const));

            setOthers(rest);
            setRosters(Object.fromEntries(details.flatMap(([id, sent]) => (sent.ok ? [[id, sent.value.members]] : []))));
        });
    }, [open, team.team.id]);

    const candidates = [...team.members, ...[...picked].flatMap((id) => rosters[id] ?? [])]
        .filter((member, index, all) => all.findIndex((other) => keyOf(other) === keyOf(member)) === index);
    const chosen = candidates.find((member) => keyOf(member) === coordinator);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>프로젝트 열기</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-5"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        setSaving(true);
                        setError(null);
                        void openProject({
                            name,
                            originTeamId: team.team.id,
                            teamIds: [...picked],
                            visibility,
                            purpose,
                            ...(chosen === undefined ? {} : { coordinator: chosen.type === "user" ? { type: "user", userId: chosen.userId } : { type: "instance", instanceId: chosen.instanceId } }),
                        }).then((sent) =>
                        {
                            setSaving(false);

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
                                                onCheckedChange={(checked) => setPicked((current) => (checked ? new Set([...current, other.id]) : new Set([...current].filter((id) => id !== other.id))))}
                                            />
                                            <FieldLabel htmlFor={`team-${other.id}`} className="font-normal">{other.name}</FieldLabel>
                                        </Field>
                                    ))}
                                </div>
                            </FieldSet>
                        )}
                    <Field>
                        <FieldLabel htmlFor="project-coordinator">진행 담당</FieldLabel>
                        <NativeSelect id="project-coordinator" className="w-full" value={chosen === undefined ? "" : coordinator} onChange={(event) => setCoordinator(event.target.value)}>
                            <NativeSelectOption value="">{team.team.lead === null ? "나중에 정하기" : `팀장 · ${team.team.lead}`}</NativeSelectOption>
                            {candidates.map((member) => <NativeSelectOption key={keyOf(member)} value={keyOf(member)}>{member.name}</NativeSelectOption>)}
                        </NativeSelect>
                    </Field>
                    {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || name.trim() === ""}>열기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
