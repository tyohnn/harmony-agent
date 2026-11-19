import type { AgendaStore, PlanItem, SessionWake } from "@os-playground/agents";

import { channelValues } from "./postgres-channels";
import { actorValues, IN_TENANT, iso, toActor, type Database } from "./postgres-db";

/**
 * Postgres DB 의 채널 계획(`os.plan_item`)과 세션을 잇는 예약(`os.session_wake`, `20261106005000`). `postgres-store.ts` 가 같은 풀을 넘겨
 * 이 메서드들을 DB 에 펼친다. 규칙은 메모리 DB(`memory-agenda.ts`)와 같고 계약 테스트 한 벌로 잰다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 다른 테넌트의 채널 · 조직 밖의 고친 이 · 맡은 이는 외래 키가 막기 전에 `exists` 로 먼저 걸러 `undefined` 로 답한다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
interface PlanRow
{
    id: string;
    tenant_id: string;
    team_id: string | null;
    project_id: string | null;
    title: string;
    status: PlanItem["status"];
    active_form: string | null;
    owner_agent_instance_id: string | null;
    thread_id: string | null;
    ordinal: number;
    updated_by_user_id: string | null;
    updated_by_agent_instance_id: string | null;
    created_at: Date;
    updated_at: Date;
}

interface WakeRow
{
    id: string;
    tenant_id: string;
    session_id: string;
    agent_instance_id: string;
    prompt: string;
    at: Date;
    cron: string | null;
    timezone: string | null;
    status: SessionWake["status"];
    fired: number;
    created_at: Date;
    expires_at: Date | null;
    settled_at: Date | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isUuid = (value: string): boolean => UUID.test(value);

const toPlanItem = (row: PlanRow): PlanItem => ({
    id: row.id,
    tenantId: row.tenant_id,
    channel: row.team_id === null ? { kind: "project", projectId: row.project_id ?? "" } : { kind: "team", teamId: row.team_id },
    title: row.title,
    status: row.status,
    ...(row.active_form === null ? {} : { activeForm: row.active_form }),
    ...(row.owner_agent_instance_id === null ? {} : { ownerId: row.owner_agent_instance_id }),
    ...(row.thread_id === null ? {} : { threadId: row.thread_id }),
    ordinal: row.ordinal,
    updatedBy: toActor({ user_id: row.updated_by_user_id, agent_instance_id: row.updated_by_agent_instance_id }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

const toWake = (row: WakeRow): SessionWake => ({
    id: row.id,
    tenantId: row.tenant_id,
    sessionId: row.session_id,
    instanceId: row.agent_instance_id,
    prompt: row.prompt,
    at: iso(row.at),
    ...(row.cron === null || row.timezone === null ? {} : { schedule: { expression: row.cron, timezone: row.timezone } }),
    status: row.status,
    fired: row.fired,
    createdAt: iso(row.created_at),
    ...(row.expires_at === null ? {} : { expiresAt: iso(row.expires_at) }),
    ...(row.settled_at === null ? {} : { settledAt: iso(row.settled_at) }),
});

/** 맡은 이가 없거나 그 테넌트의 배포된 에이전트인지 묻는 조건. `$1` 이 테넌트다 */
const OWNER_HERE = (owner: string): string => `(${owner}::uuid is null or exists (select 1 from os.agent_instance where tenant_id = $1 and id = ${owner}))`;

const ORDER = "order by ordinal, created_at, id";

export const postgresAgenda = ({ rows }: Database): AgendaStore => ({
    addPlanItem: async (tenantId, item) =>
    {
        const [teamId, projectId] = channelValues(item.channel);
        const [userId, instanceId] = actorValues(item.updatedBy);
        const ids = [item.id, teamId ?? projectId ?? "", item.ownerId, userId ?? instanceId ?? ""];

        if (ids.some((value) => value !== undefined && !isUuid(value)))
        {
            return undefined;
        }

        const [row] = await rows<PlanRow>(
            `insert into os.plan_item (id, tenant_id, team_id, project_id, title, status, active_form, owner_agent_instance_id, thread_id, ordinal, updated_by_user_id, updated_by_agent_instance_id, created_at, updated_at)
             select $2, $1, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13
             where (($3::uuid is not null and exists (select 1 from os.team where tenant_id = $1 and id = $3))
                    or ($4::uuid is not null and exists (select 1 from os.project where tenant_id = $1 and id = $4)))
               and ${IN_TENANT("$11", "$12")}
               and ${OWNER_HERE("$8")}
             on conflict (id) do nothing
             returning *`,
            [tenantId, item.id, teamId, projectId, item.title, item.status, item.activeForm ?? null, item.ownerId ?? null, item.threadId ?? null, item.ordinal, userId, instanceId, item.createdAt],
        );

        return row === undefined ? undefined : toPlanItem(row);
    },
    updatePlanItem: async (tenantId, id, patch) =>
    {
        const [userId, instanceId] = actorValues(patch.updatedBy);

        if (!isUuid(id) || !isUuid(userId ?? instanceId ?? "") || (typeof patch.ownerId === "string" && !isUuid(patch.ownerId)) || (typeof patch.threadId === "string" && !isUuid(patch.threadId)))
        {
            return undefined;
        }

        // ⚠ 칸마다 「그대로」와 「삭제한다」를 나눈다. `$n_set` 이 거짓이면 그 칸을 그대로 둔다
        const [row] = await rows<PlanRow>(
            `update os.plan_item set
                 title = coalesce($3, title),
                 status = coalesce($4, status),
                 ordinal = coalesce($5, ordinal),
                 active_form = case when $6 then $7 else active_form end,
                 owner_agent_instance_id = case when $8 then $9::uuid else owner_agent_instance_id end,
                 thread_id = case when $10 then $11::uuid else thread_id end,
                 updated_by_user_id = $12,
                 updated_by_agent_instance_id = $13,
                 updated_at = $14
             where tenant_id = $1 and id = $2
               and ${IN_TENANT("$12", "$13")}
               and ${OWNER_HERE("$9")}
             returning *`,
            [
                tenantId,
                id,
                patch.title ?? null,
                patch.status ?? null,
                patch.ordinal ?? null,
                patch.activeForm !== undefined,
                patch.activeForm ?? null,
                patch.ownerId !== undefined,
                patch.ownerId ?? null,
                patch.threadId !== undefined,
                patch.threadId ?? null,
                userId,
                instanceId,
                patch.now,
            ],
        );

        return row === undefined ? undefined : toPlanItem(row);
    },
    removePlanItem: async (tenantId, id) =>
        isUuid(id) && (await rows<{ id: string }>("delete from os.plan_item where tenant_id = $1 and id = $2 returning id", [tenantId, id])).length > 0,
    getPlanItem: async (tenantId, id) =>
    {
        if (!isUuid(id))
        {
            return undefined;
        }

        const [row] = await rows<PlanRow>("select * from os.plan_item where tenant_id = $1 and id = $2", [tenantId, id]);

        return row === undefined ? undefined : toPlanItem(row);
    },
    listPlanItems: async (tenantId, channel) =>
    {
        const [teamId, projectId] = channelValues(channel);

        if (!isUuid(teamId ?? projectId ?? ""))
        {
            return [];
        }

        const found = teamId === null
            ? await rows<PlanRow>(`select * from os.plan_item where tenant_id = $1 and project_id = $2 ${ORDER}`, [tenantId, projectId])
            : await rows<PlanRow>(`select * from os.plan_item where tenant_id = $1 and team_id = $2 ${ORDER}`, [tenantId, teamId]);

        return found.map(toPlanItem);
    },
    planItemsOfThread: async (tenantId, threadId) =>
        isUuid(threadId) ? (await rows<PlanRow>(`select * from os.plan_item where tenant_id = $1 and thread_id = $2 ${ORDER}`, [tenantId, threadId])).map(toPlanItem) : [],

    scheduleSessionWake: async (tenantId, wake) =>
    {
        if (![wake.id, wake.sessionId, wake.instanceId].every(isUuid))
        {
            return undefined;
        }

        const [row] = await rows<WakeRow>(
            `insert into os.session_wake (id, tenant_id, session_id, agent_instance_id, prompt, at, cron, timezone, status, fired, created_at, expires_at)
             select $2, $1, $3, $4, $5, $6, $7, $8, 'pending', 0, $9, $10
             where exists (select 1 from os.session where tenant_id = $1 and id = $3)
               and exists (select 1 from os.agent_instance where tenant_id = $1 and id = $4)
             on conflict (id) do nothing
             returning *`,
            [tenantId, wake.id, wake.sessionId, wake.instanceId, wake.prompt, wake.at, wake.schedule?.expression ?? null, wake.schedule?.timezone ?? null, wake.createdAt, wake.expiresAt ?? null],
        );

        return row === undefined ? undefined : toWake(row);
    },
    listSessionWakes: async (tenantId, filter = {}) =>
    {
        if (filter.sessionId !== undefined && !isUuid(filter.sessionId))
        {
            return [];
        }

        return (await rows<WakeRow>(
            `select * from os.session_wake
             where tenant_id = $1 and ($2::uuid is null or session_id = $2) and ($3::text is null or status = $3)
             order by at, id`,
            [tenantId, filter.sessionId ?? null, filter.status ?? null],
        )).map(toWake);
    },
    dueSessionWakes: async (tenantId, now) =>
        (await rows<WakeRow>("select * from os.session_wake where tenant_id = $1 and status = 'pending' and at <= $2 order by at, id", [tenantId, now])).map(toWake),
    advanceSessionWake: async (tenantId, id, step) =>
    {
        if (!isUuid(id))
        {
            return undefined;
        }

        const [row] = step.next === undefined
            ? await rows<WakeRow>(
                `update os.session_wake set status = $4, fired = fired + (case when $4 = 'fired' then 1 else 0 end), settled_at = $5
                 where tenant_id = $1 and id = $2 and status = 'pending' and at = $3
                 returning *`,
                [tenantId, id, step.from, step.status, step.now],
            )
            : await rows<WakeRow>(
                `update os.session_wake set at = $4, fired = fired + 1
                 where tenant_id = $1 and id = $2 and status = 'pending' and at = $3
                 returning *`,
                [tenantId, id, step.from, step.next],
            );

        return row === undefined ? undefined : toWake(row);
    },
    cancelSessionWake: async (tenantId, sessionId, id, now) =>
    {
        if (!isUuid(id) || !isUuid(sessionId))
        {
            return undefined;
        }

        const [row] = await rows<WakeRow>(
            "update os.session_wake set status = 'cancelled', settled_at = $4 where tenant_id = $1 and session_id = $2 and id = $3 and status = 'pending' returning *",
            [tenantId, sessionId, id, now],
        );

        return row === undefined ? undefined : toWake(row);
    },
});
