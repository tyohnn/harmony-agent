"use client";

import { Suspense, addTransitionType, startTransition, use, useEffect, useState, ViewTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

import { DeployAgentDialog } from "@/components/agents/DeployAgentDialog";
import { SearchDialog } from "@/components/search/SearchDialog";
import { channelOf, drillsDown, layerOf, sidebarSections, type Layer } from "@/lib/nav";
import type { NavLists } from "@/lib/navLists";
import { paths, sessionIdOf } from "@/lib/paths";
import type { SearchItem } from "@/lib/search";
import type { ShellSnapshot } from "@/lib/shellView";

import { CreateProjectDialog } from "../projects/_components/CreateProjectDialog";
import { CreateTeamDialog } from "../teams/_components/CreateTeamDialog";
import { DrillLayer } from "./DrillLayer";
import { HomeLayer } from "./HomeLayer";

/**
 * 사이드바. 겹이 둘이다(`@/lib/nav`): 맨 위 겹(조직의 사이드바)과, 루트 메뉴(드라이브)에서 들어가는 2차 겹.
 *
 * ⚠ 어느 겹을 보일지는 주소가 정한다. 「←」로 맨 위 겹을 보이면 그 주소에 있는 동안만 그렇고, 다른 화면으로 가면 다시 주소의 겹이다.
 * ⚠ **목록은 서버가 읽어 오고 브라우저가 다시 읽지 않는다.** 새 세션 · 새 팀 · 새 프로젝트 · 고정 · 이름 바꾸기가 DB 에 닿으면 바뀌었다는 신호(`ShellLive`)가 오고,
 *    서버가 셸을 다시 그려 목록이 맞춰진다. 주소가 바뀌어도 다시 읽지 않는다.
 * ⚠ 검색(⌘K)은 세션과 프로젝트의 이름에서 찾는다. 다이얼로그의 모양과 키는 `SearchDialog` 가 갖는다.
 * ⚠ **목록은 서버가 읽어 온다**(`loadShell`). 오기 전에는 같은 겹이 그룹마다 막대 줄로 서고, 신호가 와서 다시 읽는 동안에도 선 목록은 그대로다(transition).
 * ⚠ **겹을 바꿀 때 미끄러진다.** 루트 메뉴로 들어가면 새 겹이 오른쪽에서, 「←」로 나오면 왼쪽에서 들어온다(`layer-in` · `layer-out`).
 *    루트 메뉴의 링크가 `layer-in` 을 붙이고, 「←」는 같은 종류를 `startTransition` 안에서 붙인다. 다른 경로로 겹이 바뀌면 엷게 바뀐다.
 *    모양은 `transitions.css` 가 갖는다.
 */
const LAYER_ENTER = { "layer-in": "layer-from-right", "layer-out": "layer-from-left", default: "layer-fade-in" } as const;
const LAYER_EXIT = { "layer-in": "layer-to-left", "layer-out": "layer-to-right", default: "layer-fade-out" } as const;

/** 지금 겹 하나. 겹이 바뀌면 `key` 가 바뀌어 옛 겹은 나가고 새 겹이 들어온다 */
function Layers({ layer, pathname, lists, onSearch, onCreateDm, onCreateTeam, onCreateProject, onBack }: {
    readonly layer: Layer;
    readonly pathname: string;
    readonly lists: NavLists | undefined;
    readonly onSearch?: () => void;
    readonly onCreateDm?: () => void;
    readonly onCreateTeam?: () => void;
    readonly onCreateProject?: () => void;
    readonly onBack?: () => void;
})
{
    return (
        <ViewTransition key={drillsDown(layer) ? layer : "home"} enter={LAYER_ENTER} exit={LAYER_EXIT} default="none">
            {!drillsDown(layer)
                ? (
                    <HomeLayer
                        current={channelOf(pathname)}
                        activeSession={sessionIdOf(pathname)}
                        sections={lists === undefined ? undefined : sidebarSections(lists)}
                        {...(onSearch === undefined ? {} : { onSearch })}
                        {...(onCreateDm === undefined ? {} : { onCreateDm })}
                        {...(onCreateTeam === undefined ? {} : { onCreateTeam })}
                        {...(onCreateProject === undefined ? {} : { onCreateProject })}
                    />
                )
                : <DrillLayer root={layer} pathname={pathname} lists={lists} {...(onBack === undefined ? {} : { onBack })} />}
        </ViewTransition>
    );
}

/** 첫 목록이 오기 전의 사이드바. 겹은 주소가 정하고, 목록 영역만 막대로 선다. 검색 · 팀 만들기 · 뒤로는 받을 곳이 없어 막힌 채로 선다 */
function PendingNav()
{
    const pathname = usePathname();

    return <Layers layer={layerOf(pathname)} pathname={pathname} lists={undefined} />;
}

export function SideNav({ shell }: { readonly shell: Promise<ShellSnapshot> })
{
    return (
        <Suspense fallback={<PendingNav />}>
            <LiveNav shell={shell} />
        </Suspense>
    );
}

function LiveNav({ shell }: { readonly shell: Promise<ShellSnapshot> })
{
    const pathname = usePathname();
    const router = useRouter();
    const { lists } = use(shell);
    const [searching, setSearching] = useState(false);
    const [creatingDm, setCreatingDm] = useState(false);
    const [creatingTeam, setCreatingTeam] = useState(false);
    const [creatingProject, setCreatingProject] = useState(false);
    const [shown, setShown] = useState<{ readonly pathname: string; readonly layer: Layer } | null>(null);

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

        return () =>
        {
            window.removeEventListener("keydown", onKey);
        };
    }, []);

    const layer = shown !== null && shown.pathname === pathname ? shown.layer : layerOf(pathname);
    const { sessions, projects } = lists;
    const searchItems: ReadonlyArray<SearchItem> = [
        ...sessions.map((session) => ({ kind: "session" as const, id: session.id, title: session.title, pinned: session.pinned, at: session.updatedAt ?? "" })),
        ...projects.map((project) => ({ kind: "project" as const, id: project.id, title: project.name, pinned: project.pinned, at: project.createdAt ?? "" })),
    ].sort((left, right) => right.at.localeCompare(left.at)).map(({ at: _at, ...item }) => item);

    return (
        <>
            <Layers
                layer={layer}
                pathname={pathname}
                lists={lists}
                onSearch={() => setSearching(true)}
                onCreateDm={() => setCreatingDm(true)}
                onCreateTeam={() => setCreatingTeam(true)}
                onCreateProject={() => setCreatingProject(true)}
                onBack={() => startTransition(() =>
                {
                    addTransitionType("layer-out");
                    setShown({ pathname, layer: "home" });
                })}
            />

            <SearchDialog open={searching} onOpenChange={setSearching} items={searchItems} onCreateProject={() => setCreatingProject(true)} />
            <DeployAgentDialog
                open={creatingDm}
                onOpenChange={setCreatingDm}
                title="에이전트 배포하기"
                submitLabel="배포하고 DM 열기"
                onDeployed={(deployment) => router.push(paths.sessionsAs(deployment.id))}
            />
            <CreateTeamDialog open={creatingTeam} onOpenChange={setCreatingTeam} />
            <CreateProjectDialog open={creatingProject} onOpenChange={setCreatingProject} />
        </>
    );
}
