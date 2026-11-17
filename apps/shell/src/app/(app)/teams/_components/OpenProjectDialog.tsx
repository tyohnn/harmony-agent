"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { openProjectAction } from "@/app/(app)/_lib/projectActions";
import { paths } from "@/lib/paths";
import { actorKey, listTeams, teamDetail, type TeamDetail, type TeamRow, type Visibility } from "@/lib/teamsApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 팀 › 프로젝트 열기. 이름 · 함께할 다른 팀 · 코디네이터를 선택하고 열면 그 프로젝트의 화면으로 간다.
 *
 * ⚠ 이 팀이 연 팀이 되어 참여한 팀의 맨 앞에 선다. 함께하는 팀들은 같은 자격으로 프로젝트 공간을 읽고 쓴다.
 * ⚠ 코디네이터는 에이전트만 맡는다. 선택하지 않으면 이 팀의 팀 코디네이터가 맡고, 팀 코디네이터가 없으면 선택해야 연다. 선택할 수 있는 이는 이 팀과 선택한 팀의
 *    에이전트 팀원이다(`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`).
 */
type Member = TeamDetail["members"][number];

type AgentMember = Extract<Member, { readonly type: "instance" }>;

const isAgent = (member: Member): member is AgentMember => member.type === "instance";

const keyOf = (member: AgentMember): string => actorKey({ type: "instance", instanceId: member.instanceId });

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
    const [saving, startSaving] = useTransition();

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        void listTeams().then((teams) => setOthers((teams ?? []).filter((row) => row.id !== team.team.id)));
    }, [open, team.team.id]);

    /** 팀을 선택할 때 그 팀의 명단만 읽는다. 코디네이터 후보는 선택한 팀의 에이전트뿐이라 선택하지 않은 팀은 읽지 않는다 */
    const pick = (id: string, checked: boolean): void =>
    {
        setPicked((current) => (checked ? new Set([...current, id]) : new Set([...current].filter((each) => each !== id))));

        if (checked && rosters[id] === undefined)
        {
            void teamDetail(id).then((sent) =>
            {
                if (sent.ok)
                {
                    setRosters((current) => ({ ...current, [id]: sent.value.members }));
                }
            });
        }
    };

    const candidates = [...team.members, ...[...picked].flatMap((id) => rosters[id] ?? [])]
        .filter(isAgent)
        .filter((member, index, all) => all.findIndex((other) => keyOf(other) === keyOf(member)) === index);
    const chosen = candidates.find((member) => keyOf(member) === coordinator);
    const lead = team.team.lead;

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
                                ...(chosen === undefined ? {} : { coordinator: { type: "instance", instanceId: chosen.instanceId } }),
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
                                {/* ⚠ 팀이 많으면 다이얼로그가 화면보다 길어져 「열기」가 화면 밖으로 밀린다. 팀 목록만 그 안에서 넘긴다 */}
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
                    <Field>
                        <FieldLabel htmlFor="project-coordinator">코디네이터</FieldLabel>
                        <NativeSelect id="project-coordinator" className="w-full" value={chosen === undefined ? "" : coordinator} onChange={(event) => setCoordinator(event.target.value)}>
                            <NativeSelectOption value="" disabled={lead === null}>{lead === null ? "에이전트 선택" : `팀 코디네이터 · ${lead}`}</NativeSelectOption>
                            {candidates.map((member) => <NativeSelectOption key={keyOf(member)} value={keyOf(member)}>{member.name}</NativeSelectOption>)}
                        </NativeSelect>
                        {lead === null && candidates.length === 0 ? <FieldDescription>에이전트를 팀원으로 추가하면 코디네이터로 선택할 수 있어요.</FieldDescription> : null}
                    </Field>
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || name.trim() === "" || (lead === null && chosen === undefined)}>만들기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
