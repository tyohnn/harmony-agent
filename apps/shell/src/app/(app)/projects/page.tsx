import { Suspense } from "react";
import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { ProjectList } from "./_components/ProjectList";
import { loadProjectList } from "./_lib/loadProjects";

export const metadata: Metadata = { title: "프로젝트" };

/** 프로젝트 목록. 목록은 서버가 읽고, 오는 동안에는 같은 화면이 줄 자리만 막대로 세운다 */
export default function ProjectsPage()
{
    return <PageTransition><Suspense fallback={<ProjectList projects={null} />}><Projects /></Suspense></PageTransition>;
}

async function Projects()
{
    return <ProjectList projects={await loadProjectList()} />;
}
