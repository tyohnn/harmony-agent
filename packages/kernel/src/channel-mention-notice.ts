import { randomUUID } from "node:crypto";

import { isChannelMember, mentionedPeople, mentionNotice, type ChannelScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 채널에서 사람을 멘션한 말의 알림(2026-11-09). 사람이 채널 본문이나 스레드 답글에 `@이름` 을 적으면, 멘션한 채널 구성원마다 받은편지함에 알림 하나를 올린다.
 * 누구를 호출한 것인지와 글은 도메인의 `mentionedPeople` · `mentionNotice` 가 정한다.
 *
 * ⚠ 받는 사람은 지금 그 채널의 구성원 사람이다. 호출한 사람 자신과 구성원이 아닌 이름은 빠진다.
 * ⚠ 알림은 받는 사람 하나에게만 서고(`recipient`), 받는 사람이 나중에 그 채널을 볼 수 없게 되면 받은편지함이 걸러 낸다(`inbox.ts`).
 * ⚠ 에이전트가 쓴 답의 `@이름` 은 이 길을 지나지 않는다(사람의 결정, 2026-11-09). 사람이 남긴 말만 호출한다.
 * ⚠ **알림이 실패해도 말은 남는다**(사람의 결정, 2026-11-09). 메시지는 이미 DB 에 적혔으므로 `notifyMentionsAfter` 는 실패를 서버 기록에만 남기고 빈 목록을 돌려준다.
 *    보내기가 오류로 끝나면 사람이 같은 말을 다시 보내 메시지가 두 번 남는다.
 */
export interface MentionedMessage
{
    readonly channel: ChannelScope;
    /** 알림이 가리킬 메시지. 본문이면 그 메시지, 스레드 답글이면 뿌리 메시지다 */
    readonly messageId: string;
    readonly channelName: string;
    readonly text: string;
    readonly by: { readonly userId: string; readonly name: string };
}

/** 호출한 사람마다 알림을 올리고, 올린 받는 사람들을 돌려준다 */
export const notifyMentions = async (message: MentionedMessage, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<string>> =>
{
    if (!message.text.includes("@"))
    {
        return [];
    }

    const [members, instances, teams, projects] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listAgentInstances(config.tenantId),
        config.store.listTeams(config.tenantId),
        config.store.listProjects(config.tenantId),
    ]);
    const roster = { members, instanceIds: instances.map((instance) => instance.id), teams, projects };
    const people = members
        .filter((member) => isChannelMember(roster, message.channel, { type: "user", userId: member.userId }))
        .map((member) => ({ userId: member.userId, name: member.name ?? "" }));
    const recipients = mentionedPeople(message.text, people, message.by.userId);
    const { title, body } = mentionNotice({ by: message.by.name, channelName: message.channelName, text: message.text });

    await Promise.all(recipients.map((recipient) => config.store.addNotification(config.tenantId, {
        id: randomUUID(),
        title,
        body,
        source: { type: "channel_mention", channel: message.channel, messageId: message.messageId, by: message.by },
        recipient,
        createdAt: now.toISOString(),
    })));

    return recipients;
};

/** 메시지를 적은 뒤에 호출한다. 알림이 실패하면 서버 기록에 남기고 빈 목록을 돌려준다(보내기는 그대로 성공이다) */
export const notifyMentionsAfter = async (message: MentionedMessage, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<string>> =>
{
    try
    {
        return await notifyMentions(message, config, now);
    }
    catch (error: unknown)
    {
        console.error(`[kernel] 멘션 알림을 올리지 못했어요(${message.messageId})`, error);

        return [];
    }
};
