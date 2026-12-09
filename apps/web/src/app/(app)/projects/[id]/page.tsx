import { Suspense } from "react";
import type { Metadata } from "next";

import { openedFrom } from "@/lib/driveOpen";
import { sessionOfThread, projectSessionGroups } from "@/lib/projectSessions";
import { initialTab, TASK_PARAM } from "@/lib/projectTabs";
import { paramsOf } from "@/lib/urlState";

import { PageTransition } from "@/components/screen/PageTransition";

import { loadChannel, loadProject } from "../../_lib/loadChannel";
import { deployments } from "../../_lib/loadChannelDialogs";
import { loadProjectTab } from "../_lib/loadProjectTab";
import { ProjectWorkspace, ProjectWorkspacePending } from "../_components/ProjectWorkspace";

export const metadata: Metadata = { title: "프로젝트" };

/**
 * 프로젝트. 가운데는 코디네이터, 오른쪽은 「세션 · 에이전트 · 드라이브 · 앱 · 설정」 탭이다(`ProjectWorkspace`, 2026-11-18).
 * 오른쪽에 연 세션은 `?session=`, 탭은 `?tab=`(보드는 서버가 따로 읽지 않는다), 보드에 연 작업은 `?task=`, 연 파일은 `?file=` 이다.
 *
 * 본문 · 파일 · 머리(고정 · 연 때) · 구성원 · 연 탭(`?tab=`, `loadProjectTab`)의 값은 서버가 읽어 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ `params` 는 `<Suspense>` 안의 `ProjectLoader` 가 기다린다. 페이지에서 기다리면 정적 껍데기가 막힌다.
 * ⚠ 화면에 `key` 로 번호를 단다. 다른 프로젝트로 옮기면 연 탭 · 연 세션이 따라오지 않는다.
 * ⚠ 옛 채널 화면(`?view=channel`)은 걷었다(2026-11-18). 그 주소로 와도 이 화면이 선다.
 */
export default function ProjectPage({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    return (
        <PageTransition>
            <Suspense fallback={<ProjectWorkspacePending />}>
                <ProjectLoader params={params} searchParams={searchParams} />
            </Suspense>
        </PageTransition>
    );
}

async function ProjectLoader({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    const [{ id }, search] = await Promise.all([params, searchParams]);
    const query = paramsOf(search);
    // ⚠ 구성원과 고용한 에이전트 목록은 「앱」 탭도 읽으므로 약속을 한 번만 세워 함께 쓴다
    const projectRead = loadProject(id);
    const choicesRead = deployments();
    const [view, project, tabs, choices] = await Promise.all([
        loadChannel("project", id, openedFrom(query)),
        projectRead,
        loadProjectTab(id, query, { staffing: projectRead.then((read) => read.staffing), choices: choicesRead }),
        choicesRead,
    ]);

    // ⚠ 받은편지함의 「스레드 보기」는 `?thread=` 로 보낸다. 그 스레드의 세션을 「세션」 탭에 연다
    const session = query.get("session") ?? (view.feed.ok ? sessionOfThread(projectSessionGroups(view.feed.value.sessions), query.get("thread") ?? undefined) : undefined);

    return <ProjectWorkspace key={id} id={id} view={view} header={project.header} staffing={project.staffing} tabs={tabs} choices={choices} session={session} task={query.get(TASK_PARAM) ?? undefined} initial={initialTab(query)} />;
}
