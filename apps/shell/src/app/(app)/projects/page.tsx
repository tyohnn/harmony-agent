import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { ProjectList } from "./_components/ProjectList";

export const metadata: Metadata = { title: "프로젝트" };

export default function ProjectsPage()
{
    return <PageTransition><ProjectList /></PageTransition>;
}
