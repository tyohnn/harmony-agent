import type { Metadata } from "next";

import { TemplatesList } from "./_components/TemplatesList";

export const metadata: Metadata = { title: "템플릿" };

export default function TemplatesPage()
{
    return <TemplatesList />;
}
