import type { ChannelMessage, ChannelScope, Store } from "@os-playground/agents";

import { actorValues, IN_TENANT, iso, toActor, type Database } from "./postgres-db";

/**
 * Postgres DB 의 채널 메시지(`os.channel_message`, 10b). 덧붙이기만 하고, 남긴 턴(`seq`)대로 읽는다. 끝난 스레드의 기록은
 * 세션이 든다(`os.session.closed_at`, 뿌리 메시지의 끝남 표 `os.thread_closure` 는 `20261209002000` 이 지웠다).
 *
 * ⚠ 다른 테넌트의 프로젝트나 조직 밖의 쓴 이는 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 */
interface MessageRow
{
    id: string;
    tenant_id: string;
    project_id: string | null;
    author_user_id: string | null;
    author_agent_instance_id: string | null;
    text: string;
    at: Date;
}

const toMessage = (row: MessageRow): ChannelMessage => ({
    id: row.id,
    tenantId: row.tenant_id,
    channel: { kind: "project", projectId: row.project_id ?? "" },
    author: toActor({ user_id: row.author_user_id, agent_instance_id: row.author_agent_instance_id }),
    text: row.text,
    at: iso(row.at),
});

/** 질의에 넘길 채널의 프로젝트 번호. 채널은 프로젝트 채널뿐이다(팀 채널의 칸과 줄은 `20261123001000` 이 지웠다) */
export const channelProject = (channel: ChannelScope): string => channel.projectId;

const COLUMNS = "id, tenant_id, project_id, author_user_id, author_agent_instance_id, text, at";

export type ChannelLedger = Pick<Store, "addChannelMessage" | "getChannelMessage" | "listChannelMessages">;

export const postgresChannels = ({ rows }: Database): ChannelLedger => ({
    addChannelMessage: async (tenantId, message) =>
    {
        const projectId = channelProject(message.channel);
        const [userId, instanceId] = actorValues(message.author);
        const [row] = await rows<MessageRow>(
            `insert into os.channel_message (id, tenant_id, project_id, author_user_id, author_agent_instance_id, text, at)
             select $2, $1, $3, $4, $5, $6, $7
             where exists (select 1 from os.project where tenant_id = $1 and id = $3::uuid)
               and ${IN_TENANT("$4", "$5")}
             returning ${COLUMNS}`,
            [tenantId, message.id, projectId, userId, instanceId, message.text, message.at],
        );

        return row === undefined ? undefined : toMessage(row);
    },
    getChannelMessage: async (tenantId, id) =>
    {
        const [row] = await rows<MessageRow>(`select ${COLUMNS} from os.channel_message where tenant_id = $1 and id = $2`, [tenantId, id]);

        return row === undefined ? undefined : toMessage(row);
    },
    listChannelMessages: async (tenantId, channel) =>
    {
        return (await rows<MessageRow>(
            `select ${COLUMNS} from os.channel_message
             where tenant_id = $1 and project_id = $2::uuid
             order by seq`,
            [tenantId, channelProject(channel)],
        )).map(toMessage);
    },
});
