"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { openProjectAction } from "@/app/(app)/_lib/projectActions";
import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { ErrorText } from "@/components/screen/ErrorText";
import { listInstances, type InstanceChoice } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";
import { listTeams, type TeamRow, type Visibility } from "@/lib/teamsApi";

/** 「팀 없음」의 값. 팀 번호와 겹치지 않는다 */
const NO_TEAM = "none";

/**
 * 프로젝트 만들기. 사이드바 「프로젝트」 패키지의 「+」가 여는 다이얼로그다. 이름 · 함께 열 팀 · 공개 범위(기본 공개) · 목적(비워도 된다)을 받고,
 * 만들면 그 프로젝트의 채널로 간다. 슬랙의 「채널 생성」(이름 80자)과 Claude 의 「새 프로젝트」(이름 → 하려는 일 → 닫기 · 만들기)를 따라 한 장에 둔다.
 *
 * ⚠ 선택할 수 있는 팀은 팀 코디네이터가 있는 팀뿐이다(`ProjectList` 와 같다). 다이얼로그는 열 때마다 팀을 다시 읽는다.
 * ⚠ 팀 없이도 열 수 있다(2026-11-09). 「팀 없음」을 선택하면 코디네이터로 맡을 에이전트를 꼭 선택해야 한다.
 *    하모니(DM 에서만 일한다)와 보관한 배포는 선택하지 못한다(`docs/decisions/2026-11-09-팀-없이도-프로젝트를-열-수-있다.md`).
 * ⚠ 사이드바가 연 다이얼로그는 화면을 옮겨도 남으므로 만들면 닫고 간다.
 */
export function CreateProjectDialog({ open, onOpenChange }: { readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const router = useRouter();
    const [teams, setTeams] = useState<ReadonlyArray<TeamRow> | null>(null);
    const [agents, setAgents] = useState<ReadonlyArray<InstanceChoice> | null>(null);
    const [teamId, setTeamId] = useState("");
    const [coordinatorId, setCoordinatorId] = useState("");
    const [name, setName] = useState("");
    const [visibility, setVisibility] = useState<Visibility>("public");
    const [purpose, setPurpose] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();

    useEffect(() =>
    {
        if (!open)
        {
            return;
        }

        let live = true;

        void listTeams().then((rows) =>
        {
            if (!live)
            {
                return;
            }

            // ⚠ 「전체」 팀의 팀 코디네이터는 하모니라 프로젝트를 맡지 않는다(2026-11-10). 그 팀은 선택할 팀에 세우지 않는다
            const led = (rows ?? []).filter((row) => row.lead !== null && row.everyone !== true);

            setTeams(led);
            setTeamId((current) => (led.some((row) => row.id === current) || current === NO_TEAM ? current : (led[0]?.id ?? NO_TEAM)));
        });
        void listInstances().then((rows) => (live ? setAgents(rows.filter((row) => row.harmony !== true && row.status !== "archived")) : undefined));

        return () =>
        {
            live = false;
        };
    }, [open]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader><DialogTitle>새 프로젝트</DialogTitle></DialogHeader>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();

                        startSaving(async () =>
                        {
                            setError(null);

                            const sent = await openProjectAction({ name, ...(teamId === NO_TEAM ? { coordinator: { type: "instance", instanceId: coordinatorId } } : { originTeamId: teamId }), teamIds: [], visibility, purpose });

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
                    <NativeSelect aria-label="팀" className="w-full" value={teamId} disabled={teams === null} onChange={(event) => setTeamId(event.target.value)}>
                        <NativeSelectOption value={NO_TEAM}>팀 없음</NativeSelectOption>
                        {(teams ?? []).map((team) => <NativeSelectOption key={team.id} value={team.id}>{`${team.name} · 팀 코디네이터 ${team.lead ?? ""}`}</NativeSelectOption>)}
                    </NativeSelect>
                    {teamId === NO_TEAM
                        ? (
                            <NativeSelect aria-label="코디네이터" className="w-full" value={coordinatorId} onChange={(event) => setCoordinatorId(event.target.value)}>
                                <NativeSelectOption value="">에이전트 선택</NativeSelectOption>
                                {(agents ?? []).map((agent) => <NativeSelectOption key={agent.id} value={agent.id}>{agent.name}</NativeSelectOption>)}
                            </NativeSelect>
                        )
                        : null}
                    {teamId === NO_TEAM && agents?.length === 0 ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">선택할 수 있는 에이전트가 없어요. 에이전트를 먼저 배포해 주세요.</p> : null}
                    <VisibilityChoice value={visibility} onChange={setVisibility} />
                    {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                    <DialogFooter>
                        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                        <Button type="submit" disabled={saving || name.trim() === "" || teamId === "" || (teamId === NO_TEAM && coordinatorId === "")}>만들기</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
}
