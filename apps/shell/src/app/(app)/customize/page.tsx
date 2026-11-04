import type { Metadata } from "next";

import { AgentsScreen } from "./_components/AgentsScreen";

export const metadata: Metadata = { title: "사용자 지정" };

/** 사용자 지정. 지금은 에이전트(정의와 인스턴스)를 둔다. 스킬 · 플러그인 · 커넥터는 7단계(App SDK)에서 더한다 */
export default function Page()
{
    return <AgentsScreen />;
}
