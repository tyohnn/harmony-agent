import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Schema } from "effect";
import type { Metadata } from "next";

import { GET as projectsGet } from "@/app/api/projects/route";
import { EmptyState } from "@os-playground/blocks/empty-state";
import { LAST_PROJECT_COOKIE } from "@/lib/lastProject";
import { homeLanding } from "@/lib/nav";
import { navProjectsOf } from "@/lib/navLists";
import { paths } from "@/lib/paths";

import { loadMe } from "../_lib/loadShell";
import { readRoute } from "../_lib/route";

export const metadata: Metadata = { title: "홈" };

/**
 * 「홈」(2026-11-17). 세션은 프로젝트 안에서만 열므로 이 주소는 화면 없이 마지막에 연 프로젝트로, 없으면 그 사람의 기본 프로젝트로 보낸다
 * (`homeLanding`, 2026-11-20). 마지막에 연 프로젝트는 프록시가 적는 쿠키다(`lib/lastProject.ts`). DM 과 첫 메시지 화면은 걷었다.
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
    const [jar, me, projects] = await Promise.all([
        cookies(),
        loadMe(),
        readRoute(Schema.Unknown, projectsGet, paths.projectsApi(), { params: {} }),
    ]);
    const last = jar.get(LAST_PROJECT_COOKIE)?.value;

    redirect(homeLanding({
        ...(last === undefined ? {} : { lastProjectId: last }),
        ...(me === undefined ? {} : { me: me.user.id }),
        projects: projects.ok ? navProjectsOf(projects.value) : [],
    }));
}
