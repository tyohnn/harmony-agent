"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Folder } from "@os-playground/ui/icons";

import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { paths } from "@/lib/paths";
import { listTeams, openProject, type TeamRow, type Visibility } from "@/lib/teamsApi";
import { ErrorText } from "@/components/screen/ErrorText";

/**
 * 프로젝트 목록과 새 프로젝트. 프로젝트를 만들면 그 프로젝트의 채널로 간다. 공개 범위는 기본이 공개이고(12b), 목록에는
 * 들어온 사람이 볼 수 있는 프로젝트만 선다.
 *
 * ⚠ 프로젝트는 팀과 함께 열고 그 팀의 팀 코디네이터가 코디네이터를 맡는다. 그래서 고를 수 있는 팀은 팀 코디네이터가 있는 팀뿐이다
 *    (`docs/decisions/2026-11-06-프로젝트의-코디네이터는-에이전트만-맡는다.md`). 함께할 팀과 코디네이터를 따로 고르려면 팀 화면의 「프로젝트 열기」를 쓴다.
 */
interface ProjectRow
{
    readonly id: string;
    readonly name: string;
}

const isRow = (value: unknown): value is ProjectRow =>
    typeof value === "object" && value !== null && "id" in value && "name" in value && typeof value.id === "string" && typeof value.name === "string";

/** 프로젝트 목록이 오기 전에 서는 줄의 글자 수 */
const PENDING = [8, 6, 10] as const;

export function ProjectList()
{
    const router = useRouter();
    const [projects, setProjects] = useState<ReadonlyArray<ProjectRow> | null>(null);
    const [teams, setTeams] = useState<ReadonlyArray<TeamRow> | null>(null);
    const [teamId, setTeamId] = useState("");
    const [name, setName] = useState("");
    const [visibility, setVisibility] = useState<Visibility>("public");
    const [purpose, setPurpose] = useState("");
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        void fetch(paths.projectsApi())
            .then(async (response) => (await response.json()) as unknown)
            .then((body) => setProjects(Array.isArray(body) ? body.filter(isRow) : []))
            .catch(() => setProjects([]));
        void listTeams().then((rows) =>
        {
            const led = (rows ?? []).filter((row) => row.lead !== null);

            setTeams(led);
            setTeamId((current) => (current === "" ? (led[0]?.id ?? "") : current));
        });
    }, []);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">프로젝트</span>
            </div>
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8">
                <form
                    className="flex flex-col gap-2"
                    onSubmit={(event) =>
                    {
                        event.preventDefault();
                        setError(null);
                        void openProject({ name, originTeamId: teamId, teamIds: [], visibility, purpose })
                            .then((sent) => (sent.ok ? router.push(paths.project(sent.value.id)) : setError(sent.error)));
                    }}
                >
                    <div className="flex gap-2">
                        <Input aria-label="새 프로젝트 이름" placeholder="예: 11월 캠페인" value={name} onChange={(event) => setName(event.target.value)} />
                        <Button type="submit" disabled={name.trim() === "" || teamId === ""}>만들기</Button>
                    </div>
                    {teams === null || teams.length > 0
                        ? (
                            <NativeSelect aria-label="팀" className="w-full" value={teamId} onChange={(event) => setTeamId(event.target.value)}>
                                {(teams ?? []).map((team) => <NativeSelectOption key={team.id} value={team.id}>{`${team.name} · 팀 코디네이터 ${team.lead ?? ""}`}</NativeSelectOption>)}
                            </NativeSelect>
                        )
                        : (
                            <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">
                                <Link href={paths.teams()} className="underline">팀</Link>에서 팀 코디네이터를 정하면 프로젝트를 만들 수 있어요.
                            </p>
                        )}
                    <VisibilityChoice value={visibility} onChange={setVisibility} />
                    <PurposeInput value={purpose} onChange={setPurpose} />
                </form>
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                {projects?.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 프로젝트가 없어요. 이름을 적어 첫 프로젝트를 만들어 보세요.</p>
                    : (
                        <ul className="flex flex-col" aria-busy={projects === null || undefined} data-reveal={projects === null ? undefined : ""}>
                            {projects === null ? PENDING.map((length) => (
                                <li key={length} aria-hidden className="flex items-center gap-2 px-2 py-2">
                                    <Folder className="size-4 text-muted-foreground" aria-hidden />
                                    <PendingText length={length} />
                                </li>
                            )) : projects.map((project) => (
                                <li key={project.id}>
                                    <Link href={paths.project(project.id)} className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-muted/60">
                                        <Folder className="size-4 text-muted-foreground" aria-hidden />
                                        {project.name}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    )}
            </div>
        </div>
    );
}
