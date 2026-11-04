import type { Metadata } from "next";

import { ProjectList } from "./_components/ProjectList";

export const metadata: Metadata = { title: "프로젝트" };

export default function ProjectsPage()
{
    return <ProjectList />;
}
