import { Suspense } from "react";
import type { Metadata } from "next";

import { openedFrom } from "@/lib/driveOpen";
import { initialTab } from "@/lib/projectTabs";
import { paramsOf } from "@/lib/urlState";

import { PageTransition } from "@/components/screen/PageTransition";
import { ChannelScreenPending } from "@/components/channel/ChannelScreen";

import { loadChannel, loadProject } from "../../_lib/loadChannel";
import { deployments, loadProjectDialogs } from "../../_lib/loadChannelDialogs";
import { loadProjectTab } from "../_lib/loadProjectTab";
import { ProjectScreen } from "../_components/ProjectScreen";
import { ProjectWorkspace } from "../_components/ProjectWorkspace";

export const metadata: Metadata = { title: "프로젝트" };

/**
 * 프로젝트. 기본은 가운데 코디네이터 · 오른쪽 「세션」 탭(`ProjectWorkspace`, 2026-11-17)이고, `?view=channel` 이면 옛 채널 화면(`ProjectScreen`)이다.
 * 오른쪽에 연 세션은 `?session=` 이다.
 *
 * 프로젝트 채널. 본문 · 파일 · 머리(고정 · 연 때) · 참여자 · 연 창(`?people=1`) · 연 탭(`?tab=`, `loadProjectTab`)의 값은 서버가 읽어 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ `params` 는 `<Suspense>` 안의 `ProjectChannel` 이 기다린다. 페이지에서 기다리면 정적 껍데기가 막힌다.
 * ⚠ 화면에 `key` 로 번호를 단다. 다른 프로젝트로 옮기면 연 탭 · 스레드 칸 · 창이 따라오지 않는다.
 */
export default function ProjectPage({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    return (
        <PageTransition>
            <Suspense fallback={<ChannelScreenPending kind="project" />}>
                <ProjectChannel params={params} searchParams={searchParams} />
            </Suspense>
        </PageTransition>
    );
}

async function ProjectChannel({ params, searchParams }: { readonly params: Promise<{ id: string }>; readonly searchParams: Promise<Record<string, string | string[] | undefined>> })
{
    const [{ id }, search] = await Promise.all([params, searchParams]);
    const query = paramsOf(search);
    const channel = query.get("view") === "channel";
    // ⚠ 구성원과 배포된 에이전트 목록은 「앱」 탭도 읽으므로 약속을 한 번만 세워 함께 쓴다
    const projectRead = loadProject(id);
    const choicesRead = channel ? Promise.resolve([]) : deployments();
    const [view, project, dialogs, tabs, choices] = await Promise.all([
        loadChannel("project", id, openedFrom(query)),
        projectRead,
        loadProjectDialogs(id, query),
        channel ? {} : loadProjectTab(id, query, { staffing: projectRead.then((read) => read.staffing), choices: choicesRead }),
        choicesRead,
    ]);

    const session = query.get("session") ?? undefined;

    return channel
        ? <ProjectScreen key={id} id={id} view={view} header={project.header} staffing={project.staffing} dialogs={dialogs} />
        : <ProjectWorkspace key={id} id={id} view={view} header={project.header} staffing={project.staffing} dialogs={dialogs} tabs={tabs} choices={choices} session={session} initial={initialTab(query)} />;
}
