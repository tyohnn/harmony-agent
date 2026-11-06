"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";
import { SidebarTrigger } from "@os-playground/ui/components/sidebar";
import { Folder } from "@os-playground/ui/icons";

import { PurposeInput } from "@/components/channel/PurposeField";
import { VisibilityChoice } from "@/components/channel/VisibilityChoice";
import { paths } from "@/lib/paths";
import type { Visibility } from "@/lib/teamsApi";

/**
 * 프로젝트 목록과 새 프로젝트. 프로젝트를 만들면 그 프로젝트의 코디네이터 화면으로 간다. 공개 범위는 기본이 공개이고(12b), 목록에는
 * 들어온 사람이 볼 수 있는 프로젝트만 선다.
 */
interface ProjectRow
{
    readonly id: string;
    readonly name: string;
}

const isRow = (value: unknown): value is ProjectRow =>
    typeof value === "object" && value !== null && "id" in value && "name" in value && typeof value.id === "string" && typeof value.name === "string";

export function ProjectList()
{
    const router = useRouter();
    const [projects, setProjects] = useState<ReadonlyArray<ProjectRow>>([]);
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
                        void fetch(paths.projectsApi(), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, visibility, purpose }) })
                            .then(async (response) => (response.ok ? ((await response.json()) as unknown) : null))
                            .then((body) => (isRow(body) ? router.push(paths.project(body.id)) : setError("프로젝트를 만들지 못했어요.")))
                            .catch(() => setError("프로젝트를 만들지 못했어요."));
                    }}
                >
                    <div className="flex gap-2">
                        <Input aria-label="새 프로젝트 이름" placeholder="예: 11월 캠페인" value={name} onChange={(event) => setName(event.target.value)} />
                        <Button type="submit" disabled={name.trim() === ""}>만들기</Button>
                    </div>
                    <VisibilityChoice value={visibility} onChange={setVisibility} />
                    <PurposeInput value={purpose} onChange={setPurpose} />
                </form>
                {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
                {projects.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 프로젝트가 없어요. 이름을 적어 첫 프로젝트를 만들어 보세요.</p>
                    : (
                        <ul className="flex flex-col">
                            {projects.map((project) => (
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
