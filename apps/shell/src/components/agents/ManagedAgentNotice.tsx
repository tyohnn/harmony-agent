import Link from "next/link";

import { EmptyState } from "@os-playground/blocks/empty-state";
import { Button } from "@os-playground/ui/components/button";

import { MANAGED_AGENT_NOTICE } from "@/lib/managedAgent";
import { paths } from "@/lib/paths";

/**
 * 하모니의 에이전트 정의 · 배포된 에이전트의 주소를 열었을 때의 빈 화면(2026-11-19). 하모니는 운영이 관리하는 에이전트라 상세 · 배포하기 · 도구 권한을 보이지 않는다.
 */
export function ManagedAgentNotice()
{
    return <EmptyState className="h-full" title={MANAGED_AGENT_NOTICE.title} description={MANAGED_AGENT_NOTICE.description} action={<Button nativeButton={false} render={<Link href={paths.agents()} />}>에이전트 보기</Button>} />;
}
