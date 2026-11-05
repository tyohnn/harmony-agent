import { sameChannel, type ChannelMessage, type ChannelScope } from "./channel";
import { inTenant, ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";

export type ChannelLedger = Pick<Store, "addChannelMessage" | "getChannelMessage" | "listChannelMessages">;

/**
 * 메모리 장부의 채널 메시지(10b). 덧붙이기만 하고 고치거나 지우지 않는다.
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
    };
};
