import type { LedgerState } from "./ledger";
import type { BrowserCommand, BrowserStore } from "./store-browser";

/**
 * 메모리 DB 의 사람의 브라우저(2026-11-09). 키의 해시는 하나뿐이고(Postgres 의 `unique (token_hash)`), 호스트의 키는 `<사람>/<호스트>` 다.
 * ⚠ 꺼내기는 같은 프로세스 안에서 한 번에 실행되어 명령 하나가 두 번 나가지 않는다. Postgres 구현은 `for update skip locked` 로 같은 것을 지킨다.
 */
const copy = <A extends object>(row: A): A => ({ ...row });

const byCreated = (a: { readonly createdAt: string }, b: { readonly createdAt: string }): number => a.createdAt.localeCompare(b.createdAt);

export const memoryBrowser = (state: LedgerState, save: () => void): BrowserStore =>
{
    const put = (command: BrowserCommand): void =>
    {
        state.browserCommands[command.id] = command;
        save();
    };

    return {
        addBrowserLink: async (link) =>
        {
            if (Object.values(state.browserLinks).some((row) => row.tokenHash === link.tokenHash))
            {
                return undefined;
            }

            state.browserLinks[link.id] = copy(link);
            save();

            return copy(link);
        },
        listBrowserLinks: async (userId) => Object.values(state.browserLinks).filter((row) => row.userId === userId).sort(byCreated).map(copy),
        browserLinkByHash: async (tokenHash) =>
        {
            const found = Object.values(state.browserLinks).find((row) => row.tokenHash === tokenHash);

            return found === undefined ? undefined : copy(found);
        },
        touchBrowserLink: async (linkId, now) =>
        {
            const found = state.browserLinks[linkId];

            if (found !== undefined)
            {
                state.browserLinks[linkId] = { ...found, lastSeenAt: now };
                save();
            }
        },
        revokeBrowserLink: async (userId, linkId, now) =>
        {
            const found = state.browserLinks[linkId];

            if (found === undefined || found.userId !== userId || found.revokedAt !== undefined)
            {
                return false;
            }

            state.browserLinks[linkId] = { ...found, revokedAt: now };
            save();

            return true;
        },
        addBrowserCommand: async (command) =>
        {
            if (state.sessions[command.sessionId]?.tenantId !== command.tenantId)
            {
                return false;
            }

            put(copy(command));

            return true;
        },
        takeBrowserCommand: async (linkId, now) =>
        {
            const next = Object.values(state.browserCommands)
                .filter((row) => row.linkId === linkId && row.status === "pending" && row.expiresAt > now)
                .sort(byCreated)[0];

            if (next === undefined)
            {
                return undefined;
            }

            const taken: BrowserCommand = { ...next, status: "taken", takenAt: now };

            put(taken);

            return copy(taken);
        },
        getBrowserCommand: async (tenantId, commandId) =>
        {
            const found = state.browserCommands[commandId];

            return found === undefined || found.tenantId !== tenantId ? undefined : copy(found);
        },
        finishBrowserCommand: async (linkId, commandId, result, now) =>
        {
            const found = state.browserCommands[commandId];

            if (found === undefined || found.linkId !== linkId || found.status !== "taken")
            {
                return false;
            }

            put({ ...found, status: "done", result: { ...result }, finishedAt: now });

            return true;
        },
        expireBrowserCommand: async (tenantId, commandId, now) =>
        {
            const found = state.browserCommands[commandId];

            if (found === undefined || found.tenantId !== tenantId || (found.status !== "pending" && found.status !== "taken"))
            {
                return false;
            }

            put({ ...found, status: "expired", finishedAt: now });

            return true;
        },
        rememberBrowserHost: async (userId, host, now) =>
        {
            const key = `${userId}/${host.toLowerCase()}`;

            if (state.browserHosts[key] === undefined)
            {
                state.browserHosts[key] = { userId, host: host.toLowerCase(), createdAt: now };
                save();
            }
        },
        listBrowserHosts: async (userId) => Object.values(state.browserHosts).filter((row) => row.userId === userId).sort((a, b) => a.host.localeCompare(b.host)).map(copy),
    };
};
