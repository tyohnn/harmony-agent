import type { HiggsCommit, HiggsStore } from "./store";

/** 메모리의 저장 포트. 테스트와 DB 없이 띄운 창이 쓴다 */
export const memoryHiggsStore = (): HiggsStore =>
{
    const chunks = new Map<string, Uint8Array>();
    const commits = new Map<string, HiggsCommit>();
    const sessions = new Set<string>();
    const heads = new Map<string, string>();

    return {
        putChunks: async (list) =>
        {
            for (const { hash, bytes } of list)
            {
                if (!chunks.has(hash))
                {
                    chunks.set(hash, bytes.slice());
                }
            }
        },
        chunk: async (hash) => chunks.get(hash)?.slice(),
        putCommit: async (commit) =>
        {
            if (commits.has(commit.id))
            {
                return "stored";
            }

            if (commit.session !== undefined)
            {
                if (sessions.has(commit.session))
                {
                    return "session_used";
                }

                sessions.add(commit.session);
            }

            commits.set(commit.id, commit);

            return "stored";
        },
        commit: async (id) => commits.get(id),
        head: async (drive) => heads.get(drive),
        moveHead: async (drive, expected, next) =>
        {
            if (heads.get(drive) !== expected)
            {
                return false;
            }

            heads.set(drive, next);

            return true;
        },
        reaches: async (of, ancestor) =>
        {
            const seen = new Set<string>();
            const queue = [of];

            for (let id = queue.shift(); id !== undefined; id = queue.shift())
            {
                if (id === ancestor)
                {
                    return true;
                }

                if (!seen.has(id))
                {
                    seen.add(id);
                    queue.push(...(commits.get(id)?.parents ?? []));
                }
            }

            return false;
        },
    };
};
