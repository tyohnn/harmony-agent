import { randomUUID } from "node:crypto";

import { isChannelMember, mentionedPeople, mentionNotice, type ChannelScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 채널에서 사람을 부른 말의 알림(2026-11-09). 사람이 채널 본문이나 스레드 답글에 `@이름` 을 적으면, 부른 채널 구성원마다 받은편지함에 알림 하나를 올린다.
 * 누구를 부른 것인지와 글은 도메인의 `mentionedPeople` · `mentionNotice` 가 정한다.
 *
 * ⚠ 받는 사람은 지금 그 채널의 구성원 사람이다. 부른 사람 자신과 구성원이 아닌 이름은 빠진다.
 * ⚠ 알림은 받는 사람 하나에게만 서고(`recipient`), 받는 사람이 나중에 그 채널을 볼 수 없게 되면 받은편지함이 걸러 낸다(`inbox.ts`).
 * ⚠ 에이전트가 쓴 답의 `@이름` 은 이 길을 지나지 않는다(사람의 결정, 2026-11-09). 사람이 남긴 말만 부른다.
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

/** 부른 사람마다 알림을 올리고, 올린 받는 사람들을 돌려준다 */
export const notifyMentions = async (message: MentionedMessage, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<string>> =>
{
    if (!message.text.includes("@"))
    {
        return [];
    }

    const [members, instances, teams, projects] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listInstances(config.tenantId),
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
