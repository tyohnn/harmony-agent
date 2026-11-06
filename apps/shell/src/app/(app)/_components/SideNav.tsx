"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { SearchDialog } from "@/components/search/SearchDialog";
import { channelOf, layerOf, sidebarSections, type Layer } from "@/lib/nav";
import { paths, sessionIdOf } from "@/lib/paths";
import type { SearchItem } from "@/lib/search";

import { CreateTeamDialog } from "../teams/_components/CreateTeamDialog";
import { DrillLayer } from "./DrillLayer";
import { HomeLayer } from "./HomeLayer";

/**
 * 사이드바. 겹이 둘이다(`@/lib/nav`): 맨 위 겹(조직의 사이드바)과, 루트 메뉴(에이전트 · 팀 · 앱 · 드라이브)에서 들어가는 2차 겹.
 *
 * ⚠ 어느 겹을 보일지는 주소가 정한다. 「←」로 맨 위 겹을 보이면 그 주소에 있는 동안만 그렇고, 다른 화면으로 가면 다시 주소의 겹이다.
 * ⚠ 주소가 바뀔 때마다 목록을 다시 읽는다. 새 세션 · 새 팀 · 새 프로젝트를 열면 그 화면으로 옮겨 가므로, 그때 다시 읽으면 방금 연 것이 선다.
 * ⚠ 검색(⌘K)은 세션과 프로젝트의 이름에서 찾는다. 창의 모양과 열쇠는 `SearchDialog` 가 갖는다.
 */
interface Summary
{
    readonly id: string;
    readonly title: string;
    readonly projectId?: string;
    readonly instanceId?: string;
    readonly threadId?: string;
    readonly channel?: { readonly key: string; readonly day: string };
    readonly status?: string;
    readonly pinned: boolean;
    readonly updatedAt?: string;
}

interface Named
{
    readonly id: string;
    readonly name: string;
}

type Visibility = "public" | "private";

interface TeamSummary extends Named
{
    readonly visibility?: Visibility;
}

interface ProjectSummary extends Named
{
    readonly pinned: boolean;
    readonly teamIds: ReadonlyArray<string>;
    readonly createdAt?: string;
    readonly visibility?: Visibility;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const optionalString = (value: unknown): boolean => value === undefined || typeof value === "string";

const isChannelDay = (value: unknown): boolean => value === undefined || (isRecord(value) && typeof value.key === "string" && typeof value.day === "string");

const isSummary = (value: unknown): value is Summary =>
    isRecord(value) && typeof value.id === "string" && typeof value.title === "string" && typeof value.pinned === "boolean"
    && optionalString(value.projectId) && optionalString(value.instanceId) && optionalString(value.threadId) && optionalString(value.status) && optionalString(value.updatedAt)
    && isChannelDay(value.channel);

const isNamed = (value: unknown): value is Named => isRecord(value) && typeof value.id === "string" && typeof value.name === "string";

const isVisibility = (value: unknown): boolean => value === undefined || value === "public" || value === "private";

const isTeam = (value: unknown): value is TeamSummary => isNamed(value) && isRecord(value) && isVisibility(value.visibility);

const isProject = (value: unknown): value is ProjectSummary =>
    isNamed(value) && isRecord(value) && typeof value.pinned === "boolean" && Array.isArray(value.teamIds) && value.teamIds.every((id) => typeof id === "string") && optionalString(value.createdAt)
    && isVisibility(value.visibility);

const readList = async <T,>(url: string, guard: (value: unknown) => value is T): Promise<ReadonlyArray<T>> =>
{
    try
    {
        const body: unknown = await (await fetch(url)).json();

        return Array.isArray(body) ? body.filter(guard) : [];
    }
    catch
    {
        return [];
    }
};

interface Lists
{
    readonly sessions: ReadonlyArray<Summary>;
    readonly projects: ReadonlyArray<ProjectSummary>;
    readonly teams: ReadonlyArray<TeamSummary>;
    readonly deployments: ReadonlyArray<Named>;
}

const EMPTY: Lists = { sessions: [], projects: [], teams: [], deployments: [] };

export function SideNav()
{
    const pathname = usePathname();
    const [lists, setLists] = useState<Lists>(EMPTY);
    const [searching, setSearching] = useState(false);
    const [creatingTeam, setCreatingTeam] = useState(false);
    const [reload, setReload] = useState(0);
    const [shown, setShown] = useState<{ readonly pathname: string; readonly layer: Layer } | null>(null);

    useEffect(() =>
    {
        let current = true;

        void Promise.all([
            readList(paths.sessionsApi(), isSummary),
            readList(paths.projectsApi(), isProject),
            readList(paths.teamsApi(), isTeam),
            readList(paths.instancesApi(), isNamed),
        ]).then(([sessions, projects, teams, deployments]) =>
        {
            if (current)
            {
                setLists({ sessions, projects, teams, deployments });
            }
        });

        return () =>
        {
            current = false;
        };
    }, [pathname, reload]);

    useEffect(() =>
    {
        const onKey = (event: KeyboardEvent): void =>
        {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")
            {
                event.preventDefault();
                setSearching(true);
            }
        };

        window.addEventListener("keydown", onKey);

        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const layer = shown !== null && shown.pathname === pathname ? shown.layer : layerOf(pathname);
    const { sessions, projects, teams, deployments } = lists;
    const searchItems: ReadonlyArray<SearchItem> = [
        ...sessions.map((session) => ({ kind: "session" as const, id: session.id, title: session.title, pinned: session.pinned, at: session.updatedAt ?? "" })),
        ...projects.map((project) => ({ kind: "project" as const, id: project.id, title: project.name, pinned: project.pinned, at: project.createdAt ?? "" })),
    ].sort((left, right) => right.at.localeCompare(left.at)).map(({ at: _at, ...item }) => item);

    return (
        <>
            {layer === "home"
                ? (
                    <HomeLayer
                        pathname={pathname}
                        current={channelOf(pathname)}
                        activeSession={sessionIdOf(pathname)}
                        sections={sidebarSections({ teams, projects, deployments, sessions })}
                        onSearch={() => setSearching(true)}
                        onCreateTeam={() => setCreatingTeam(true)}
                    />
                )
                : <DrillLayer root={layer} pathname={pathname} teams={teams} projects={projects} deployments={deployments} onBack={() => setShown({ pathname, layer: "home" })} />}

            <SearchDialog open={searching} onOpenChange={setSearching} items={searchItems} onChanged={() => setReload((count) => count + 1)} />
            <CreateTeamDialog open={creatingTeam} onOpenChange={setCreatingTeam} />
        </>
    );
}
