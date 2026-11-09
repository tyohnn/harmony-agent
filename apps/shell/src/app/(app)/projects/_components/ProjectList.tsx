"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Folder, Plus } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";
import { CreateProjectDialog } from "./CreateProjectDialog";

/**
 * 프로젝트 목록. 머리의 「새 프로젝트」는 사이드바의 「+」와 같은 만들기 창을 연다(`CreateProjectDialog`). 목록에는
 * 들어온 사람이 볼 수 있는 프로젝트만 선다. 함께할 팀과 코디네이터를 따로 고르려면 팀 화면의 「프로젝트 열기」를 쓴다.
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
    const [projects, setProjects] = useState<ReadonlyArray<ProjectRow> | null>(null);
    const [creating, setCreating] = useState(false);

    useEffect(() =>
    {
        void fetch(paths.projectsApi())
            .then(async (response) => (await response.json()) as unknown)
            .then((body) => setProjects(Array.isArray(body) ? body.filter(isRow) : []))
            .catch(() => setProjects([]));
    }, []);

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex h-12 shrink-0 items-center gap-2 px-3">
                <SidebarTrigger className="-ml-1 text-muted-foreground" aria-label="메뉴 열고 닫기" />
                <span className="font-medium">프로젝트</span>
                <Button className="ml-auto" size="sm" onClick={() => setCreating(true)}><Plus aria-hidden />새 프로젝트</Button>
            </div>
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-8">
                {projects?.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 프로젝트가 없어요. 「새 프로젝트」로 첫 프로젝트를 만들어 보세요.</p>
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
            <CreateProjectDialog open={creating} onOpenChange={setCreating} />
        </div>
    );
}
