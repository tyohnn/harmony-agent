import type { Metadata } from "next";

import { CreateAgent } from "../_components/CreateAgent";

export const metadata: Metadata = { title: "에이전트 만들기" };

export default function Page()
{
    return <CreateAgent />;
}
