import type { ChannelMessage, ChannelScope, ThreadClosure } from "@os-playground/collab";
import type { Store } from "@os-playground/ledger";

import { actorValues, IN_TENANT, iso, toActor, type Database } from "./postgres-db";

/**
 * Postgres 장부의 채널 메시지(`collab.channel_message`, 10b). 덧붙이기만 하고, 남긴 차례(`seq`)대로 읽는다. 끝난 스레드의 기록(10c-5)은
 * `collab.thread_closure` 에 뿌리 메시지마다 하나를 두고, 다시 끝내면 바꾸며 다시 열면 지운다.
 *
 * ⚠ 다른 테넌트의 팀 · 프로젝트나 조직 밖의 쓴 이는 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 */
interface MessageRow
{
    id: string;
    tenant_id: string;
    team_id: string | null;
    project_id: string | null;
    author_user_id: string | null;
    author_instance_id: string | null;
    text: string;
    at: Date;
}

const toMessage = (row: MessageRow): ChannelMessage => ({
    id: row.id,
    tenantId: row.tenant_id,
    channel: row.team_id === null ? { kind: "project", projectId: row.project_id ?? "" } : { kind: "team", teamId: row.team_id },
    author: toActor({ user_id: row.author_user_id, instance_id: row.author_instance_id }),
    text: row.text,
    at: iso(row.at),
});

/** 질의에 넘길 채널의 두 칸. `[team_id, project_id]` 차례다 */
const channelValues = (channel: ChannelScope): readonly [string | null, string | null] => (channel.kind === "team" ? [channel.teamId, null] : [null, channel.projectId]);

const COLUMNS = "id, tenant_id, team_id, project_id, author_user_id, author_instance_id, text, at";

export type ChannelLedger = Pick<Store, "addChannelMessage" | "getChannelMessage" | "listChannelMessages" | "closeThread" | "reopenThread" | "listThreadClosures">;

interface ClosureRow
{
    message_id: string;
    tenant_id: string;
    at: Date;
    by_user_id: string | null;
    by_instance_id: string | null;
    result: string;
}

const toClosure = (row: ClosureRow): ThreadClosure => ({
    tenantId: row.tenant_id,
    messageId: row.message_id,
    at: iso(row.at),
    by: toActor({ user_id: row.by_user_id, instance_id: row.by_instance_id }),
    result: row.result,
});

const CLOSURE_COLUMNS = "message_id, tenant_id, at, by_user_id, by_instance_id, result";

export const postgresChannels = ({ rows }: Database): ChannelLedger => ({
    addChannelMessage: async (tenantId, message) =>
    {
        const [teamId, projectId] = channelValues(message.channel);
        const [userId, instanceId] = actorValues(message.author);
        const [row] = await rows<MessageRow>(
            `insert into collab.channel_message (id, tenant_id, team_id, project_id, author_user_id, author_instance_id, text, at)
             select $2, $1, $3, $4, $5, $6, $7, $8
             where (($3::uuid is not null and exists (select 1 from collab.team where tenant_id = $1 and id = $3))
                    or ($4::uuid is not null and exists (select 1 from collab.project where tenant_id = $1 and id = $4)))
               and ${IN_TENANT("$5", "$6")}
             returning ${COLUMNS}`,
            [tenantId, message.id, teamId, projectId, userId, instanceId, message.text, message.at],
        );

        return row === undefined ? undefined : toMessage(row);
    },
    getChannelMessage: async (tenantId, id) =>
    {
        const [row] = await rows<MessageRow>(`select ${COLUMNS} from collab.channel_message where tenant_id = $1 and id = $2`, [tenantId, id]);

        return row === undefined ? undefined : toMessage(row);
    },
    listChannelMessages: async (tenantId, channel) =>
    {
        const [teamId, projectId] = channelValues(channel);

        return (await rows<MessageRow>(
            `select ${COLUMNS} from collab.channel_message
             where tenant_id = $1 and (($2::uuid is not null and team_id = $2) or ($3::uuid is not null and project_id = $3))
             order by seq`,
            [tenantId, teamId, projectId],
        )).map(toMessage);
    },
    closeThread: async (tenantId, closure) =>
    {
        const [userId, instanceId] = actorValues(closure.by);
        const [row] = await rows<ClosureRow>(
            `insert into collab.thread_closure (message_id, tenant_id, at, by_user_id, by_instance_id, result)
             select $2, $1, $3, $4, $5, $6
             where exists (select 1 from collab.channel_message where tenant_id = $1 and id = $2)
               and ${IN_TENANT("$4", "$5")}
             on conflict (message_id, tenant_id) do update
                set at = excluded.at, by_user_id = excluded.by_user_id, by_instance_id = excluded.by_instance_id, result = excluded.result
             returning ${CLOSURE_COLUMNS}`,
            [tenantId, closure.messageId, closure.at, userId, instanceId, closure.result],
        );

        return row === undefined ? undefined : toClosure(row);
    },
    reopenThread: async (tenantId, messageId) =>
        (await rows<{ message_id: string }>("delete from collab.thread_closure where tenant_id = $1 and message_id = $2 returning message_id", [tenantId, messageId])).length > 0,
    listThreadClosures: async (tenantId, messageIds) =>
        messageIds.length === 0
            ? []
            : (await rows<ClosureRow>(`select ${CLOSURE_COLUMNS} from collab.thread_closure where tenant_id = $1 and message_id = any($2::uuid[])`, [tenantId, [...messageIds]])).map(toClosure),
});
