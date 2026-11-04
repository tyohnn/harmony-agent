"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@os-playground/ui/components/collapsible";
import { SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@os-playground/ui/components/sidebar";
import { Bot, ChevronDown, Clock, Folder, Layers, Plus, Search } from "@os-playground/ui/icons";

import { SearchDialog } from "@/components/search/SearchDialog";
import { paths, projectIdOf, sessionIdOf } from "@/lib/paths";
import type { SearchItem } from "@/lib/search";

/**
 * 사이드바. 실물 클로드 코드 앱의 사이드바를 따른다(화면 사진, 2026-11-04).
 *
 * 위: 새로 만들기 · 검색 · 프로젝트(베타) · 예약됨 · 에이전트. 실물의 「아티팩트」는 이 창에서 뺐고, 「사용자 지정」 자리는
 *    정의와 인스턴스를 다루는 「에이전트」로 바꿨다(사람의 요청).
 * 가운데: 고정됨 ▾(고정한 프로젝트와 세션) · 최근 항목 ▾(프로젝트에 속하지 않은 세션)
 *
 * ⚠ 주소가 바뀔 때마다 목록을 다시 읽는다. 새 세션을 열면 그 세션의 화면으로 옮겨 가므로, 그때 다시 읽으면 방금 연 세션이 선다.
 * ⚠ 검색(⌘K)은 세션과 프로젝트의 이름에서 찾는다. 창의 모양과 열쇠는 `SearchDialog` 가 갖는다.
 */
interface Summary
{
    readonly id: string;
    readonly title: string;
    readonly projectId?: string;
    readonly pinned: boolean;
    readonly updatedAt?: string;
}

interface ProjectSummary
{
    readonly id: string;
    readonly name: string;
    readonly pinned: boolean;
    readonly createdAt?: string;
}

const isSummary = (value: unknown): value is Summary =>
    typeof value === "object" && value !== null && "id" in value && "title" in value && typeof value.id === "string" && typeof value.title === "string";

const isProject = (value: unknown): value is ProjectSummary =>
    typeof value === "object" && value !== null && "id" in value && "name" in value && typeof value.id === "string" && typeof value.name === "string";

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

const TOP = [
    { label: "프로젝트", note: "베타", href: paths.projects(), icon: Layers },
    { label: "예약됨", href: paths.scheduled(), icon: Clock },
    { label: "에이전트", href: paths.agents(), icon: Bot },
] as const;

function Section({ label, children }: { readonly label: string; readonly children: React.ReactNode })
{
    return (
        <Collapsible defaultOpen className="mt-3">
            <CollapsibleTrigger render={<SidebarGroupLabel className="w-full cursor-pointer gap-1" />}>
                {label}
                <ChevronDown className="size-3" aria-hidden />
            </CollapsibleTrigger>
            <CollapsibleContent>
                <SidebarMenu>{children}</SidebarMenu>
            </CollapsibleContent>
        </Collapsible>
    );
}

export function SessionNav()
{
    const pathname = usePathname();
    const [sessions, setSessions] = useState<ReadonlyArray<Summary>>([]);
    const [projects, setProjects] = useState<ReadonlyArray<ProjectSummary>>([]);
    const [searching, setSearching] = useState(false);
    const [reload, setReload] = useState(0);

    useEffect(() =>
    {
        let current = true;

        void Promise.all([readList(paths.sessionsApi(), isSummary), readList(paths.projectsApi(), isProject)]).then(([nextSessions, nextProjects]) =>
        {
            if (current)
            {
                setSessions(nextSessions);
                setProjects(nextProjects);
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

    const activeSession = sessionIdOf(pathname);
    const activeProject = projectIdOf(pathname);
    const pinnedProjects = projects.filter((project) => project.pinned);
    const pinnedSessions = sessions.filter((session) => session.pinned);
    const recent = sessions.filter((session) => !session.pinned && session.projectId === undefined);
    const searchItems: ReadonlyArray<SearchItem> = [
        ...sessions.map((session) => ({ kind: "session" as const, id: session.id, title: session.title, pinned: session.pinned, at: session.updatedAt ?? "" })),
        ...projects.map((project) => ({ kind: "project" as const, id: project.id, title: project.name, pinned: project.pinned, at: project.createdAt ?? "" })),
    ].sort((left, right) => right.at.localeCompare(left.at)).map(({ at: _at, ...item }) => item);

    return (
        <>
            <SidebarMenu>
                <SidebarMenuItem>
                    <SidebarMenuButton render={<Link href={paths.sessions()} />} isActive={pathname === paths.sessions()}>
                        <Plus aria-hidden />
                        <span>새로 만들기</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
                <SidebarMenuItem>
                    <SidebarMenuButton onClick={() => setSearching(true)}>
                        <Search aria-hidden />
                        <span>검색</span>
                    </SidebarMenuButton>
                </SidebarMenuItem>
                {TOP.map((item) => (
                    <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton render={<Link href={item.href} />} isActive={pathname.startsWith(item.href) && activeProject === undefined}>
                            <item.icon aria-hidden />
                            <span>{item.label}</span>
                            {"note" in item ? <span className="rounded-full border border-sidebar-border px-1.5 text-[length:var(--ui-text-xs)] text-muted-foreground">{item.note}</span> : null}
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                ))}
            </SidebarMenu>

            {pinnedProjects.length + pinnedSessions.length === 0
                ? null
                : (
                    <Section label="고정됨">
                        {pinnedProjects.map((project) => (
                            <SidebarMenuItem key={project.id}>
                                <SidebarMenuButton render={<Link href={paths.project(project.id)} />} isActive={project.id === activeProject}>
                                    <Folder aria-hidden />
                                    <span className="truncate">{project.name}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                        {pinnedSessions.map((session) => (
                            <SidebarMenuItem key={session.id}>
                                <SidebarMenuButton render={<Link href={paths.session(session.id)} />} isActive={session.id === activeSession}>
                                    <span className="truncate">{session.title}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                    </Section>
                )}

            {recent.length === 0
                ? null
                : (
                    <Section label="최근 항목">
                        {recent.map((session) => (
                            <SidebarMenuItem key={session.id}>
                                <SidebarMenuButton render={<Link href={paths.session(session.id)} />} isActive={session.id === activeSession} tooltip={session.title}>
                                    <span className="truncate">{session.title}</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        ))}
                    </Section>
                )}

            <SearchDialog open={searching} onOpenChange={setSearching} items={searchItems} onChanged={() => setReload((count) => count + 1)} />
        </>
    );
}
