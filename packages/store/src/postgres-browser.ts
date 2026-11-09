import type { BrowserCommand, BrowserCommandStatus, BrowserLink, BrowserStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 사람의 브라우저(`os.browser_link` · `os.browser_command` · `os.browser_host`, `20261109000000`). `postgres-store.ts` 가 같은 풀을 넘긴다.
 *
 * ⚠ 열쇠는 사람의 것이라 조직으로 좁히지 않는다. 명령을 조직으로 읽는 질의(`getBrowserCommand` · `expireBrowserCommand`)는 tenant_id 로 좁힌다.
 *    RLS 는 모두 거절이라 누가 무엇을 보는지는 여기와 커널이 정한다.
 * ⚠ 꺼내기는 `for update skip locked` 로 명령 하나를 한 요청에만 내준다. 확장이 여러 인스턴스에 함께 물어도 같은 명령이 두 번 나가지 않는다.
 * ⚠ 답과 끝내기는 지금 상태를 조건으로 건 update 한 번이라 두 번째 답은 줄을 고치지 못한다.
 */
interface LinkRow
{
    id: string;
    user_id: string;
    label: string;
    token_hash: string;
    created_at: Date;
    last_seen_at: Date | null;
    revoked_at: Date | null;
}

interface CommandRow
{
    id: string;
    tenant_id: string;
    session_id: string;
    user_id: string;
    link_id: string;
    kind: string;
    input: Record<string, unknown>;
    status: BrowserCommandStatus;
    result: Record<string, unknown> | null;
    created_at: Date;
    taken_at: Date | null;
    finished_at: Date | null;
    expires_at: Date;
}

const toLink = (row: LinkRow): BrowserLink => ({
    id: row.id,
    userId: row.user_id,
    label: row.label,
    tokenHash: row.token_hash,
    createdAt: iso(row.created_at),
    ...(row.last_seen_at === null ? {} : { lastSeenAt: iso(row.last_seen_at) }),
    ...(row.revoked_at === null ? {} : { revokedAt: iso(row.revoked_at) }),
});

const toCommand = (row: CommandRow): BrowserCommand => ({
    id: row.id,
    tenantId: row.tenant_id,
    sessionId: row.session_id,
    userId: row.user_id,
    linkId: row.link_id,
    kind: row.kind,
    input: row.input,
    status: row.status,
    ...(row.result === null ? {} : { result: row.result }),
    createdAt: iso(row.created_at),
    ...(row.taken_at === null ? {} : { takenAt: iso(row.taken_at) }),
    ...(row.finished_at === null ? {} : { finishedAt: iso(row.finished_at) }),
    expiresAt: iso(row.expires_at),
});

export const postgresBrowser = ({ rows }: Database): BrowserStore => ({
    addBrowserLink: async (link) =>
    {
        const added = await rows<LinkRow>(
            `insert into os.browser_link (id, user_id, label, token_hash, created_at, last_seen_at, revoked_at)
             values ($1, $2, $3, $4, $5, $6, $7)
             on conflict (token_hash) do nothing
             returning *`,
            [link.id, link.userId, link.label, link.tokenHash, link.createdAt, link.lastSeenAt ?? null, link.revokedAt ?? null],
        );

        return added[0] === undefined ? undefined : toLink(added[0]);
    },
    listBrowserLinks: async (userId) =>
        (await rows<LinkRow>("select * from os.browser_link where user_id = $1 order by created_at, id", [userId])).map(toLink),
    browserLinkByHash: async (tokenHash) =>
    {
        const found = await rows<LinkRow>("select * from os.browser_link where token_hash = $1", [tokenHash]);

        return found[0] === undefined ? undefined : toLink(found[0]);
    },
    touchBrowserLink: async (linkId, now) =>
    {
        await rows("update os.browser_link set last_seen_at = $2 where id = $1", [linkId, now]);
    },
    revokeBrowserLink: async (userId, linkId, now) =>
        (await rows<{ id: string }>("update os.browser_link set revoked_at = $3 where id = $1 and user_id = $2 and revoked_at is null returning id", [linkId, userId, now])).length > 0,
    addBrowserCommand: async (command) =>
        (await rows<{ id: string }>(
            `insert into os.browser_command (id, tenant_id, session_id, user_id, link_id, kind, input, status, result, created_at, taken_at, finished_at, expires_at)
             select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
             where exists (select 1 from os.session where id = $3 and tenant_id = $2)
             returning id`,
            [
                command.id, command.tenantId, command.sessionId, command.userId, command.linkId, command.kind, JSON.stringify(command.input), command.status,
                command.result === undefined ? null : JSON.stringify(command.result), command.createdAt, command.takenAt ?? null, command.finishedAt ?? null, command.expiresAt,
            ],
        )).length > 0,
    takeBrowserCommand: async (linkId, now) =>
    {
        const taken = await rows<CommandRow>(
            `update os.browser_command set status = 'taken', taken_at = $2
             where id = (
                 select id from os.browser_command
                 where link_id = $1 and status = 'pending' and expires_at > $2
                 order by created_at, id
                 limit 1
                 for update skip locked
             )
             returning *`,
            [linkId, now],
        );

        return taken[0] === undefined ? undefined : toCommand(taken[0]);
    },
    getBrowserCommand: async (tenantId, commandId) =>
    {
        const found = await rows<CommandRow>("select * from os.browser_command where tenant_id = $1 and id = $2", [tenantId, commandId]);

        return found[0] === undefined ? undefined : toCommand(found[0]);
    },
    finishBrowserCommand: async (linkId, commandId, result, now) =>
        (await rows<{ id: string }>(
            "update os.browser_command set status = 'done', result = $3, finished_at = $4 where id = $1 and link_id = $2 and status = 'taken' returning id",
            [commandId, linkId, JSON.stringify(result), now],
        )).length > 0,
    expireBrowserCommand: async (tenantId, commandId, now) =>
        (await rows<{ id: string }>(
            "update os.browser_command set status = 'expired', finished_at = $3 where tenant_id = $1 and id = $2 and status in ('pending', 'taken') returning id",
            [tenantId, commandId, now],
        )).length > 0,
    rememberBrowserHost: async (userId, host, now) =>
    {
        await rows("insert into os.browser_host (user_id, host, created_at) values ($1, $2, $3) on conflict (user_id, host) do nothing", [userId, host.toLowerCase(), now]);
    },
    listBrowserHosts: async (userId) =>
        (await rows<{ user_id: string; host: string; created_at: Date }>("select * from os.browser_host where user_id = $1 order by host", [userId]))
            .map((row) => ({ userId: row.user_id, host: row.host, createdAt: iso(row.created_at) })),
});
