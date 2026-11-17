"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";

import { PendingText } from "@os-playground/blocks/pending";
import { Button } from "@os-playground/ui/components/button";
import { Folder, Plus } from "@os-playground/ui/icons";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";

import type { ProjectRow } from "../_lib/loadProjects";
import { CreateProjectDialog } from "./CreateProjectDialog";

/**
 * 프로젝트 목록. 위쪽 헤더 줄 없이 `ScreenFrame` 의 제목과 버튼으로 선다(2026-11-11). 헤더의 「새 프로젝트」는 사이드바의 「+」와 같은 만들기 다이얼로그를 연다(`CreateProjectDialog`). 목록에는
 * 들어온 사람이 볼 수 있는 프로젝트만 선다. 함께할 팀과 코디네이터를 따로 선택하려면 팀 화면의 「프로젝트 열기」를 쓴다.
 */
/** 프로젝트 목록이 오기 전에 서는 줄의 글자 수 */
const PENDING = [8, 6, 10] as const;

/**
 * 화면의 프레임과 「새 프로젝트」. 목록(`ProjectRows`)은 페이지의 `<Suspense>` 안에서 서고, 이 프레임은 그 밖에 선다.
 *
 * ⚠ 만들기 다이얼로그의 상태를 `<Suspense>` 밖에 둔다. 기다리는 얼굴과 채운 목록이 같은 버튼을 따로 들면, 목록이 오기 전에 누른 다이얼로그가 목록이 오며 닫혔다.
 */
export function ProjectsFrame({ children }: { readonly children: ReactNode })
{
    const [creating, setCreating] = useState(false);

    return (
        <ScreenFrame title="프로젝트" actions={<Button onClick={() => setCreating(true)}><Plus data-icon="inline-start" aria-hidden />새 프로젝트</Button>}>
            {children}
            <CreateProjectDialog open={creating} onOpenChange={setCreating} />
        </ScreenFrame>
    );
}

/** ⚠ 목록은 서버가 읽어 넘긴다. 오기 전(`null`, 페이지의 `<Suspense>` 가 그리는 얼굴)에는 같은 위치에 줄 영역만 막대로 선다 */
export function ProjectRows({ projects }: { readonly projects: ReadonlyArray<ProjectRow> | null })
{
    return projects?.length === 0
        ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 프로젝트가 없어요.</p>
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
        );
}
