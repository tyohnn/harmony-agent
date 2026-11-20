import { randomUUID } from "node:crypto";

import { CHANNEL_MESSAGE_LIMIT, isTeamMember } from "@os-playground/agents";

import { type KernelConfig } from "./config";

/**
 * 넣은 팀원의 소개를 팀 채널에 올린다(11b). Block 의 Buzz 에서 기본 에이전트가 환영 채널에 자기를 소개하는 자리다
 * (`docs/decisions/2026-11-05-팀-템플릿-v0-의-모양.md` 의 「소개는 싣기만 하고 올리지 않는다」).
 *
 * ⚠ **소개는 그 고용한 에이전트가 쓴 본문 메시지다(`author: instance`).** 채널 표가 쓴 이로 고용한 에이전트를 받으므로 사람의 줄이나 시스템 줄로 꾸미지 않고
 *    그 고용한 에이전트의 이름과 얼굴로 선다.
 * ⚠ **받는 이를 선택하지 않고 세션도 열지 않는다.** 사람이 남긴 말은 `postToChannel` 이 받는 이(호출한 구성원 · 팀장)에게 넘기지만, 소개는
 *    팀원이 알리는 말이라 누구에게도 일을 시키지 않는다. 팀장의 소개가 팀장을 다시 호출하는 일도 없다.
 * ⚠ 그 팀의 고용한 에이전트 팀원만 올린다. 하나라도 팀원이 아니거나 글이 비었거나 너무 길면 아무것도 올리지 않는다.
 * ⚠ 줄마다 1ms 씩 늦춰 적는다. 본문은 적은 때로 늘어서므로 같은 때면 소개의 턴(팀장이 먼저)이 흔들린다.
 * ⚠ 글은 호출한 쪽이 짓는다. 넣기 창구가 넣은 결과의 소개 목록으로 짓고 넣은 직후에 호출한다. 아무 글이나 고용한 에이전트의 이름으로 올리는
 *    창구는 두지 않는다.
 */
export interface IntroductionLine
{
    readonly instanceId: string;
    readonly text: string;
}

export type Introduced =
    | { readonly kind: "introduced"; readonly ids: ReadonlyArray<string> }
    | { readonly kind: "missing" }
    | { readonly kind: "outside"; readonly instanceId: string }
    | { readonly kind: "invalid" };

const fits = (text: string): boolean => text.trim() !== "" && text.length <= CHANNEL_MESSAGE_LIMIT;

/** 팀원의 소개를 차례대로 팀 채널 본문에 그 고용한 에이전트가 쓴 메시지로 남긴다. 그 테넌트에 없는 팀이면 `missing` 이다 */
export const introduceMembers = async (teamId: string, lines: ReadonlyArray<IntroductionLine>, config: KernelConfig, now: Date = new Date()): Promise<Introduced> =>
{
    const team = await config.store.getTeam(config.tenantId, teamId);

    if (team === undefined)
    {
        return { kind: "missing" };
    }

    const outsider = lines.find((line) => !isTeamMember(team, { type: "instance", instanceId: line.instanceId }));

    if (outsider !== undefined)
    {
        return { kind: "outside", instanceId: outsider.instanceId };
    }

    if (!lines.every((line) => fits(line.text)))
    {
        return { kind: "invalid" };
    }

    const ids: Array<string> = [];

    for (const [index, line] of lines.entries())
    {
        const posted = await config.store.addChannelMessage(config.tenantId, {
            id: randomUUID(),
            channel: { kind: "team", teamId },
            author: { type: "instance", instanceId: line.instanceId },
            text: line.text.trim(),
            at: new Date(now.getTime() + index).toISOString(),
        });

        if (posted !== undefined)
        {
            ids.push(posted.id);
        }
    }

    return { kind: "introduced", ids };
};
