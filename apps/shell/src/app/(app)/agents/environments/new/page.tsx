import type { Metadata } from "next";

import { EnvironmentEditor } from "../_components/EnvironmentEditor";

export const metadata: Metadata = { title: "환경 만들기" };

export default function Page()
{
    return <EnvironmentEditor />;
}
