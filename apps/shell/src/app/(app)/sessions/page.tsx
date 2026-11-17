import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Schema } from "effect";
import type { Metadata } from "next";

import { GET as projectsGet } from "@/app/api/projects/route";
import { GET as sessionsGet } from "@/app/api/sessions/route";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { homeLanding } from "@/lib/nav";
import { navProjectsOf, navSessionsOf } from "@/lib/navLists";
import { paths } from "@/lib/paths";

import { readRoute } from "../_lib/route";

export const metadata: Metadata = { title: "홈" };

/**
 * 「홈」(2026-11-17). 세션은 프로젝트 안에서만 열므로 이 주소는 화면 없이 마지막 프로젝트(없으면 프로젝트 목록)로 보낸다(`homeLanding`).
 * DM 과 첫 메시지 화면은 걷었다.
 *
 * ⚠ 목록은 요청마다 읽으므로 `<Suspense>` 안쪽에서 읽고 보낸다(`cacheComponents`). 기다리는 동안은 빈 화면이 아니라 한 줄을 세운다.
 */
export default function SessionsPage()
{
    return (
        <Suspense fallback={<EmptyState className="h-full" title="프로젝트를 여는 중이에요" />}>
            <Landing />
        </Suspense>
    );
}

async function Landing(): Promise<null>
{
    const [sessions, projects] = await Promise.all([
        readRoute(Schema.Unknown, sessionsGet, paths.sessionsApi(), { params: {} }),
        readRoute(Schema.Unknown, projectsGet, paths.projectsApi(), { params: {} }),
    ]);

    redirect(homeLanding({ sessions: sessions.ok ? navSessionsOf(sessions.value) : [], projects: projects.ok ? navProjectsOf(projects.value) : [] }));
}
