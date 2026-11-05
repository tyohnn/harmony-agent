import type { ChannelScope } from "./channel";
import type { Principal } from "./identity";
import type { SessionRecord } from "./store";

/**
 * 조직 안에서 누가 무엇을 보는가(12단계). 채널 · 스레드 · 세션을 볼 수 있는지는 이 두 함수만 판정하고, 커널의 목록과 상세가 모두 이
 * 판정을 지난다.
 *
 * ⚠ **조직 사이의 격리는 여기서 하지 않는다.** 장부가 모든 읽기를 조직으로 좁히고, 다른 조직의 행은 없는 것으로 답한다. 이 함수들은
 *    이미 같은 조직의 행만 받는다.
 * ⚠ 12단계는 같은 조직의 사람과 시스템이 그 조직의 채널과 세션을 모두 본다. 채널의 공개 여부와 DM 의 소유자(세션을 연 사람
 *    `openedBy`)는 다음 단계가 이 두 함수에 더한다. 그때 바꾸는 자리는 여기뿐이다.
 * ⚠ 스레드는 채널의 메시지 하나라서 채널을 볼 수 있으면 스레드도 본다. 스레드의 세션은 `canSeeSession` 이 따로 판정한다.
 */
export const canSeeChannel = (principal: Principal, _channel: ChannelScope): boolean =>
{
    switch (principal.kind)
    {
        case "system":
            return true;
        case "person":
            // 12단계: 같은 조직의 사람은 모든 채널을 본다. 공개 · 비공개 채널은 다음 단계가 여기에 더한다
            return true;
    }
};

export const canSeeSession = (principal: Principal, _session: Pick<SessionRecord, "openedBy" | "threadId" | "projectId" | "instanceId">): boolean =>
{
    switch (principal.kind)
    {
        case "system":
            return true;
        case "person":
            // 12단계: 같은 조직의 사람은 모든 세션을 본다. DM 의 소유자(`openedBy`)와 채널의 공개 여부는 다음 단계가 여기에 더한다
            return true;
    }
};
