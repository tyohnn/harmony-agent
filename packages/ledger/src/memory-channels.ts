import { sameChannel, type ChannelMessage, type ChannelScope, type ThreadClosure } from "@os-playground/collab";
import { inTenant, ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type ChannelLedger = Pick<Store, "addChannelMessage" | "getChannelMessage" | "listChannelMessages" | "closeThread" | "reopenThread" | "listThreadClosures">;

/**
 * 메모리 장부의 채널 메시지(10b). 덧붙이기만 하고 고치거나 지우지 않는다. 스레드가 끝났다는 기록(10c-5)은 뿌리 메시지마다 하나이고, 다시 열면 지운다.
 *
 * ⚠ 팀이나 프로젝트가 그 테넌트에 있는지, 쓴 이가 그 조직의 사람이나 배포인지만 지킨다. 누가 그 채널에 쓸 수 있는지는
 *    아직 판정하지 않는다(창의 사람 하나가 쓴다).
 */
export const memoryChannels = (state: LedgerState, save: () => void): ChannelLedger =>
{
    const channelHere = (tenantId: string, channel: ChannelScope): boolean =>
        channel.kind === "team" ? ofTenant(state.teams, tenantId, channel.teamId) !== undefined : ofTenant(state.projects, tenantId, channel.projectId) !== undefined;

    return {
        addChannelMessage: async (tenantId, message) =>
        {
            if (!channelHere(tenantId, message.channel) || !inTenant(state, tenantId, message.author))
            {
                return undefined;
            }

            const record: ChannelMessage = structuredClone({ ...message, tenantId });

            state.channelMessages = [...state.channelMessages, record];
            save();

            return structuredClone(record);
        },
        getChannelMessage: async (tenantId, id) =>
        {
            const found = state.channelMessages.find((row) => row.id === id && row.tenantId === tenantId);

            return found === undefined ? undefined : structuredClone(found);
        },
        listChannelMessages: async (tenantId, channel) =>
            state.channelMessages.filter((row) => row.tenantId === tenantId && sameChannel(row.channel, channel)).map((row) => structuredClone(row)),
        closeThread: async (tenantId, closure) =>
        {
            const root = state.channelMessages.find((row) => row.id === closure.messageId && row.tenantId === tenantId);

            if (root === undefined || !inTenant(state, tenantId, closure.by))
            {
                return undefined;
            }

            const record: ThreadClosure = structuredClone({ ...closure, tenantId });

            state.threadClosures = { ...state.threadClosures, [`${tenantId}/${closure.messageId}`]: record };
            save();

            return structuredClone(record);
        },
        reopenThread: async (tenantId, messageId) =>
        {
            const key = `${tenantId}/${messageId}`;

            if (state.threadClosures[key] === undefined)
            {
                return false;
            }

            const { [key]: _closed, ...rest } = state.threadClosures;

            state.threadClosures = rest;
            save();

            return true;
        },
        listThreadClosures: async (tenantId, messageIds) =>
            messageIds.flatMap((messageId) => state.threadClosures[`${tenantId}/${messageId}`] ?? []).map((row) => structuredClone(row)),
    };
};
