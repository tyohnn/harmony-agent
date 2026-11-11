import type { Metadata } from "next";

import { PageTransition } from "@/components/screen/PageTransition";

import { TemplatesList } from "../../../teams/templates/_components/TemplatesList";

export const metadata: Metadata = { title: "템플릿" };

export default function TemplatesPage()
{
    return <PageTransition><TemplatesList /></PageTransition>;
}
