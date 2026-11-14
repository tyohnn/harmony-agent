import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { ProjectRows, ProjectsFrame } from "./_components/ProjectList";
import { loadProjectList } from "./_lib/loadProjects";

export const metadata: Metadata = { title: "프로젝트" };

/** 프로젝트 목록. 프레임과 「새 프로젝트」는 바로 서고, 목록은 서버가 읽어 오는 동안 같은 자리에 줄 자리만 막대로 세운다 */
export default function ProjectsPage()
{
    return (
        <PageTransition>
            <ProjectsFrame>
                <Suspense fallback={<ProjectRows projects={null} />}><Projects /></Suspense>
            </ProjectsFrame>
        </PageTransition>
    );
}

async function Projects()
{
    return <ProjectRows projects={await loadProjectList()} />;
}
