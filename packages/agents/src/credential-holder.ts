import { ORG_HOLDER, personHolder, type CredentialHolder } from "@os-playground/apps";

import { memoryScopeKey, memoryWriteScope } from "./audience";
import { channelKey, channelOfKey } from "./channel-memory";
import type { ChannelScope } from "./channel";
import type { Principal } from "./identity";
import { isOrgOwner, type Roster } from "./team";
import { channelVisibility, isChannelMember, type Audience } from "./visibility";

/**
 * 앱의 자격 증명의 주인(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`). 자격 증명은 사람 것도
 * 에이전트 것도 아니고 대화가 열린 자리(청중)의 것이다.
 *
 * | 청중 | 주인 | 누가 맺나 |
 * |---|---|---|
 * | 사람(DM · 최근 세션) | `person:<그 사람>` | 그 사람 |
 * | 비공개 채널 | `team:<번호>` · `project:<번호>` | 그 채널의 사람 구성원 |
 * | 공개 채널 · 조직(사람 없는 세션) | `org` | 조직 소유자 |
 *
 * ⚠ **주인의 열쇠는 기억의 범위와 같다**(`memoryWriteScope`). 기억이 적히는 자리와 앱이 부르는 자격이 같은 경계를 지난다.
 * ⚠ **사람이 맺는 줄은 자리에 붙고 에이전트(배포)에 붙지 않는다.** 같은 채널에서 멘션된 팀원 에이전트도 같은 줄을 쓰고, 채널 둘에 속한 에이전트가
 *    한 채널의 자격을 다른 채널로 들고 가지 못한다.
 * ⚠ **배포의 에이전트 계정(`agent:<배포>`, 2026-11-06)은 따로다.** 사람이 맺지 않고 조직 소유자가 앱에 등록한다(`canRegisterAgent`). 권한은 앱이 그
 *    배포에게 준 것이고, 그 배포가 채널 · 조직의 자리에서 부를 때 청중의 줄보다 먼저 실린다(`callChain`).
 */
export const credentialHolderOf = (audience: Audience, roster: Roster): CredentialHolder => memoryScopeKey(memoryWriteScope(audience, roster));

/** 채널의 차례가 쓸 주인. 비공개 채널은 그 채널이고, 공개 채널은 조직 공개다. 명부에 없는 채널이면 `undefined` 다 */
export const channelHolderOf = (channel: ChannelScope, roster: Roster): CredentialHolder | undefined =>
{
    const visibility = channelVisibility(roster, channel);

    return visibility === undefined ? undefined : visibility === "private" ? channelKey(channel) : ORG_HOLDER;
};

/**
 * 그 사람이 그 주인의 줄을 맺거나 끊을 수 있는가. 사람의 줄은 그 사람만, 조직 공개 줄은 조직 소유자만, 채널의 줄은 비공개 채널의 사람 구성원만이다.
 *
 * ⚠ 공개 채널의 줄은 맺지 못한다. 공개 채널의 차례는 조직 공개 줄을 싣기 때문에 그 줄은 쓰이지 않는다.
 * ⚠ 사람 없이 도는 길(시스템)은 아무 줄도 맺지 못한다. 연결은 사람의 동의다.
 */
export const canConnectHolder = (principal: Principal, holder: CredentialHolder, roster: Roster): boolean =>
{
    if (principal.kind !== "person")
    {
        return false;
    }

    const me = { type: "user", userId: principal.userId } as const;

    if (holder === ORG_HOLDER)
    {
        return isOrgOwner(roster, me);
    }

    if (holder === personHolder(principal.userId))
    {
        return roster.members.some((member) => member.userId === principal.userId);
    }

    const channel = channelOfKey(holder);

    return channel !== undefined && channelVisibility(roster, channel) === "private" && isChannelMember(roster, channel, me);
};

/**
 * 그 사람이 배포를 앱에 에이전트로 등록하거나 그 등록을 거둘 수 있는가(2026-11-06). 조직 소유자만이다.
 *
 * ⚠ 배포는 조직의 것이고 조직의 모든 채널에서 일한다. 구성원이 제 앱 공간에 배포를 등록할 수 있으면, 그 사람이 들지 않은 비공개 채널의 차례가 그
 *    사람의 공간에 쓰게 된다. 관리 역할이 생기면 이 함수 하나만 고친다.
 */
export const canRegisterAgent = (principal: Principal, roster: Roster): boolean =>
    principal.kind === "person" && isOrgOwner(roster, { type: "user", userId: principal.userId });

/**
 * 그 청중을 이루는 사람들. 채널의 증서가 구성원 목록을 실을 때 쓴다. 비공개 채널은 그 채널의 사람 구성원, 사람은 그 사람, 공개 채널과 조직은
 * 조직의 사람 모두다.
 *
 * ⚠ 소유자는 비공개 채널을 보지만(12b) 구성원이 아니면 넣지 않는다. 대화에 들어 있지 않은 사람의 권한으로 범위를 좁힐 까닭이 없다.
 */
export const audiencePeople = (audience: Audience, roster: Roster): ReadonlyArray<string> =>
{
    if (audience.kind === "person")
    {
        return [audience.userId];
    }

    const everyone = roster.members.map((member) => member.userId);

    if (audience.kind === "org" || channelVisibility(roster, audience.channel) !== "private")
    {
        return everyone;
    }

    return everyone.filter((userId) => isChannelMember(roster, audience.channel, { type: "user", userId }));
};
