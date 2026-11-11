"use client";

import { Suspense, addTransitionType, startTransition, use, useEffect, useRef, useState, ViewTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

import { DeployAgentDialog } from "@/components/agents/DeployAgentDialog";
import { SearchDialog } from "@/components/search/SearchDialog";
import { channelOf, drillsDown, layerOf, sidebarSections, type Layer } from "@/lib/nav";
import { fetchNavLists, type NavLists } from "@/lib/navLists";
import { paths, sessionIdOf } from "@/lib/paths";
import type { SearchItem } from "@/lib/search";

import { CreateProjectDialog } from "../projects/_components/CreateProjectDialog";
import { CreateTeamDialog } from "../teams/_components/CreateTeamDialog";
import { DrillLayer } from "./DrillLayer";
import { HomeLayer } from "./HomeLayer";

/**
 * 사이드바. 겹이 둘이다(`@/lib/nav`): 맨 위 겹(조직의 사이드바)과, 루트 메뉴(앱 · 드라이브)에서 들어가는 2차 겹.
 *
 * ⚠ 어느 겹을 보일지는 주소가 정한다. 「←」로 맨 위 겹을 보이면 그 주소에 있는 동안만 그렇고, 다른 화면으로 가면 다시 주소의 겹이다.
 * ⚠ 주소가 바뀔 때마다 목록을 다시 읽는다. 새 세션 · 새 팀 · 새 프로젝트를 열면 그 화면으로 옮겨 가므로, 그때 다시 읽으면 방금 연 것이 선다.
 * ⚠ 검색(⌘K)은 세션과 프로젝트의 이름에서 찾는다. 창의 모양과 열쇠는 `SearchDialog` 가 갖는다.
 * ⚠ **첫 목록은 서버가 읽어 온다**(`loadNavLists`). 오기 전에는 같은 겹이 묶음마다 막대 줄로 서고, 온 뒤에 주소가 바뀌면 브라우저가 다시 읽는다.
 * ⚠ **겹을 바꿀 때 미끄러진다.** 루트 메뉴로 들어가면 새 겹이 오른쪽에서, 「←」로 나오면 왼쪽에서 들어온다(`layer-in` · `layer-out`).
 *    루트 메뉴의 링크가 `layer-in` 을 싣고, 「←」는 같은 갈래를 `startTransition` 안에서 싣는다. 다른 길로 겹이 바뀌면 엷게 바뀐다.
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

/** 첫 목록이 오기 전의 사이드바. 겹은 주소가 정하고, 목록 자리만 막대로 선다. 검색 · 팀 만들기 · 뒤로는 받을 곳이 없어 막힌 채로 선다 */
function PendingNav()
{
    const pathname = usePathname();

    return <Layers layer={layerOf(pathname)} pathname={pathname} lists={undefined} />;
}

export function SideNav({ lists }: { readonly lists: Promise<NavLists> })
{
    return (
        <Suspense fallback={<PendingNav />}>
            <LiveNav first={lists} />
        </Suspense>
    );
}

function LiveNav({ first }: { readonly first: Promise<NavLists> })
{
    const pathname = usePathname();
    const router = useRouter();
    const [lists, setLists] = useState<NavLists>(use(first));
    const fresh = useRef(true);
    const [searching, setSearching] = useState(false);
    const [creatingDm, setCreatingDm] = useState(false);
    const [creatingTeam, setCreatingTeam] = useState(false);
    const [creatingProject, setCreatingProject] = useState(false);
    const [reload, setReload] = useState(0);
    const [shown, setShown] = useState<{ readonly pathname: string; readonly layer: Layer } | null>(null);

    useEffect(() =>
    {
        // 첫 그림은 서버가 읽은 목록이다. 다시 읽는 것은 그 뒤에 주소가 바뀌거나 검색 창이 무언가를 바꿨을 때부터다
        if (fresh.current)
        {
            fresh.current = false;

            return undefined;
        }

        let current = true;

        void fetchNavLists().then((next) =>
        {
            if (current)
            {
                setLists(next);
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

            <SearchDialog open={searching} onOpenChange={setSearching} items={searchItems} onChanged={() => setReload((count) => count + 1)} onCreateProject={() => setCreatingProject(true)} />
            <DeployAgentDialog
                open={creatingDm}
                onOpenChange={setCreatingDm}
                title="에이전트 배포하기"
                description="배포한 에이전트와 다이렉트 메시지로 이야기해요. 팀과 프로젝트에도 더할 수 있어요."
                submitLabel="배포하고 DM 열기"
                onDeployed={(deployment) =>
                {
                    setReload((count) => count + 1);
                    router.push(paths.sessionsAs(deployment.id));
                }}
            />
            <CreateTeamDialog open={creatingTeam} onOpenChange={setCreatingTeam} />
            <CreateProjectDialog open={creatingProject} onOpenChange={setCreatingProject} />
        </>
    );
}
