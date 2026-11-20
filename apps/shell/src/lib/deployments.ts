import type { ChannelScope } from "@os-playground/agents";

import { coordinatorRole } from "./channel";

/** 고용한 에이전트가 코디네이터를 맡은 채널 하나(커널의 `CoordinatedChannel`) */
export interface CoordinatedChannel
{
    readonly scope: ChannelScope;
    readonly name: string;
}

/** 하모니의 에이전트 정의 · 고용한 에이전트를 바꾸거나 실행하는 길을 열려 할 때의 거절 글. 하모니는 운영이 관리한다(2026-11-08) */
export const MANAGED_DEPLOYMENT = "하모니는 바꿀 수 없어요.";

/** 조직이 에이전트 정의에 관리 표시를 붙이려 할 때의 거절 글. 그 표시는 하모니만 단다 */
export const MANAGED_MARK = "하모니만 쓰는 표시는 붙일 수 없어요.";

/**
 * 코디네이터인 고용한 에이전트를 보관하려 할 때의 거절 글(2026-11-06). 맡은 채널을 「이름」과 역할로 늘어놓고, 할 수 있는 길(코디네이터 바꾸기)을 알린다.
 * 팀 채널의 역할은 「팀 코디네이터」, 프로젝트 채널은 「코디네이터」다. 둘 다 받침이 없어 「예요」로 맺는다.
 */
export const archiveRefusal = (channels: ReadonlyArray<CoordinatedChannel>, hidden = 0): string =>
{
    // ⚠ 볼 수 없는 채널은 이름 없이 수로만 알린다(보안 리뷰 2026-11-06)
    const roles = [...channels.map((channel) => `「${channel.name}」 ${coordinatorRole(channel.scope.kind)}`), ...(hidden > 0 ? [`볼 수 없는 채널 ${hidden}곳의 코디네이터`] : [])];

    return `이 고용한 에이전트는 ${roles.join(" · ")}예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.`;
};
