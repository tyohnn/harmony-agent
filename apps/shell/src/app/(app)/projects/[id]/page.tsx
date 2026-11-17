import { Suspense } from "react";
import type { Metadata } from "next";

import { openedFrom } from "@/lib/driveOpen";
import { paramsOf } from "@/lib/urlState";

import { PageTransition } from "@/components/screen/PageTransition";
import { ChannelScreenPending } from "@/components/channel/ChannelScreen";

import { loadChannel, loadProject } from "../../_lib/loadChannel";
import { loadProjectDialogs } from "../../_lib/loadChannelDialogs";
import { ProjectScreen } from "../_components/ProjectScreen";

export const metadata: Metadata = { title: "프로젝트" };

/**
 * 프로젝트 채널. 본문 · 파일 · 헤더(고정 · 연 때) · 참여자 · 열린 다이얼로그(`?people=1` · `?settings=1` · `?connections=1`)의 값은 서버가 읽어 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ `params` 는 `<Suspense>` 안의 `ProjectChannel` 이 기다린다. 페이지에서 기다리면 정적 껍데기가 막힌다.
 * ⚠ 화면에 `key` 로 번호를 단다. 다른 프로젝트로 옮기면 연 탭 · 스레드 칸 · 다이얼로그가 따라오지 않는다.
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
    const [view, project, dialogs] = await Promise.all([loadChannel("project", id, openedFrom(query)), loadProject(id), loadProjectDialogs(id, query)]);

    return <ProjectScreen key={id} id={id} view={view} header={project.header} staffing={project.staffing} dialogs={dialogs} />;
}
