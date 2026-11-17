import Link from "next/link";

import { Button } from "@os-playground/ui/components/button";
import { Bot } from "@os-playground/ui/icons";

import { coordinatorRole } from "@/lib/channel";
import type { ChannelKind } from "@/lib/channelApi";
import { paths } from "@/lib/paths";

/**
 * 코디네이터의 채널 세션(10c-5)으로 가는 링크. 채널 헤더에 그 채널의 역할 이름으로 「팀 코디네이터」 · 「코디네이터」가 서고, 누르면 그 채널의 채널 세션
 * 하나로 간다. 채널 세션은 채널마다 하나라 메뉴가 없다. 보이는 문구는 역할 이름뿐이라 읽어 주는 이름에는 「세션 열기」를 붙인다.
 *
 * ⚠ 채널 세션은 스레드가 아니고 「최근 세션」 · DM 에도 서지 않는다. 사람이 그 세션 전체를 여는 방법은 이 링크와 스레드 칸의 「세션 열기」다.
 * ⚠ 채널 세션이 아직 없으면 서지 않는다. 사람이 채널에서 팀 코디네이터에게 말을 남기거나 스레드가 끝나 알림이 가면 선다.
 */
export function ChannelSessionLink({ kind, sessionId }: { readonly kind: ChannelKind; readonly sessionId?: string })
{
    if (sessionId === undefined)
    {
        return null;
    }

    return (
        <Button variant="ghost" size="sm" aria-label={`${coordinatorRole(kind)} 세션 열기`} nativeButton={false} render={<Link href={paths.session(sessionId)} />}>
            <Bot data-icon="inline-start" aria-hidden />
            {coordinatorRole(kind)}
        </Button>
    );
}
