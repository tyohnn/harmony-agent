import { higgsEngine, type HiggsEngine } from "./engine";
import type { HiggsCommit, HiggsEntry, HiggsStore } from "./store";
import { applyChanges, commitId, mergeFiles, sameFiles, settlePaths, sha256, type Files, type FilesMerge } from "./tree";
import { HiggsUnavailable, type HiggsAuthor, type HiggsFile, type HiggsSession, type HiggsSpaces } from "./types";

/**
 * Higgs 의 세션(`HiggsSpaces`)을 저장 포트와 엔진으로 짓는다. 커널이 서버 안에서 바로 부른다.
 *
 * - 세션은 연 순간의 main 을 base 로 고정하고, 읽기는 늘 그 base 에서 한다.
 * - commit 은 세션 하나에 한 번이다. 그사이 main 이 움직였으면 파일 단위로 합치고, 양쪽이 같은 파일을 고쳤으면 형식 엔진이 내용으로 합친다.
 *   합치지 못한 파일이 있으면 내 commit 은 따로 남기고 main 은 그대로 둔 채 `conflicted` 로 답한다.
 * - head 는 비교 후 교체로만 옮기고, 지면 다시 읽어 합친다.
 *
 * ⚠ 누가 그 드라이브를 읽고 쓰는지는 커널이 정해 드라이브 이름으로 넘긴다. 여기서는 세션의 `access` 만 본다.
 */

/** 받는 조각의 위 끝. 엔진이 자르는 조각의 가장 큰 값보다 크다 */
const CHUNK_MAX = 4 * 1024 * 1024;
/** head 를 옮기려다 진 뒤 다시 합치는 횟수 */
const ATTEMPTS = 8;

export interface HiggsSpacesOptions
{
    readonly store: HiggsStore;
    readonly engine?: HiggsEngine;
    readonly now?: () => string;
    readonly newId?: () => string;
}

/** 세션을 로그에 찍어도 번호가 보이지 않게 한다. 번호를 아는 쪽이 같은 세션으로 commit 하는 길을 좁힌다 */
const sealed = (session: Omit<HiggsSession, "token">, token: string): HiggsSession =>
    Object.defineProperties({ ...session } as HiggsSession, {
        token: { value: token, enumerable: false },
        toJSON: { value: () => ({ ...session }), enumerable: false },
    });

export const higgsSpaces = (options: HiggsSpacesOptions): HiggsSpaces =>
{
    const { store } = options;
    const now = options.now ?? (() => new Date().toISOString());
    const newId = options.newId ?? (() => crypto.randomUUID());
    const engine = options.engine ?? higgsEngine;
    const authors = new WeakMap<HiggsSession, HiggsAuthor>();
    /** 세션마다 `put` 이 만든 파일의 해시. commit 은 이 세션이 올린 바이트만 붙인다 */
    const uploads = new WeakMap<HiggsSession, Set<string>>();

    const load = async (id: string): Promise<HiggsCommit> =>
    {
        const commit = await store.commit(id);

        if (commit === undefined)
        {
            throw new HiggsUnavailable(`commit ${id} 을 찾지 못했습니다`);
        }

        return commit;
    };

    const save = async (input: Omit<HiggsCommit, "id">): Promise<HiggsCommit> =>
    {
        const commit = { ...input, id: commitId(input) };

        if (await store.putCommit(commit) === "session_used")
        {
            throw new HiggsUnavailable("이 세션은 이미 commit 했습니다. 새 세션을 열어 주세요");
        }

        return commit;
    };

    const bytesOf = async (path: string, entry: HiggsEntry): Promise<Uint8Array> =>
    {
        const out = new Uint8Array(entry.size);
        let at = 0;

        for (const chunk of entry.chunks)
        {
            const bytes = await store.chunk(chunk.hash);

            if (bytes === undefined || bytes.length !== chunk.size || at + bytes.length > entry.size || sha256(bytes) !== chunk.hash)
            {
                throw new HiggsUnavailable(`${path} 의 조각이 해시와 맞지 않습니다`);
            }

            out.set(bytes, at);
            at += bytes.length;
        }

        if (at !== entry.size || sha256(out) !== entry.hash)
        {
            throw new HiggsUnavailable(`${path} 의 바이트가 파일의 해시와 맞지 않습니다`);
        }

        return out;
    };

    const storeBytes = async (bytes: Uint8Array): Promise<HiggsEntry> =>
    {
        const pieces: Array<{ hash: string; bytes: Uint8Array }> = [];
        let start = 0;

        for (const end of await engine.chunkEnds(bytes))
        {
            const piece = bytes.subarray(start, end);

            pieces.push({ hash: sha256(piece), bytes: piece });
            start = end;
        }

        await store.putChunks(pieces);

        return { hash: sha256(bytes), size: bytes.length, chunks: pieces.map((piece) => ({ hash: piece.hash, size: piece.bytes.length })) };
    };

    /** 양쪽이 같은 파일을 고친 것을 형식 엔진에 맡긴다. 합치지 못한 파일은 `content` 충돌이다 */
    const mergeContent = async (merge: FilesMerge): Promise<void> =>
    {
        for (const pending of merge.content)
        {
            const merged = await engine.canMerge(pending.path)
                ? await engine.merge(
                    pending.path,
                    pending.base === undefined ? undefined : await bytesOf(pending.path, pending.base),
                    await bytesOf(pending.path, pending.head),
                    await bytesOf(pending.path, pending.mine),
                )
                : { ok: false as const, reason: "이 형식은 내용으로 합치지 않습니다" };

            if (merged.ok)
            {
                merge.files[pending.path] = await storeBytes(merged.bytes);
            }
            else
            {
                merge.conflicts.push({ path: pending.path, kind: "content" });
            }
        }

        settlePaths(merge);
    };

    return {
        open: async (input) =>
        {
            let head = await store.head(input.drive);

            if (head === undefined)
            {
                const root = await save({ drive: input.drive, parents: [], files: {}, author: "system", message: "드라이브를 세움", createdAt: now() });

                await store.moveHead(input.drive, undefined, root.id, now());
                head = await store.head(input.drive);
            }

            const base = input.base ?? head;

            if (head === undefined || base === undefined || (await store.commit(base))?.drive !== input.drive || !(await store.reaches(head, base)))
            {
                return undefined;
            }

            const session = sealed({ drive: input.drive, base, access: input.access, chunkMax: CHUNK_MAX }, newId());

            authors.set(session, input.author);

            return session;
        },
        tree: async (session) =>
        {
            const files = (await load(session.base)).files;

            return Object.keys(files).sort().map((path): HiggsFile => ({ path, ...files[path]! }));
        },
        read: async (session, file) =>
        {
            // ⚠ 조각 표는 드라이브를 가리지 않으므로, 넘겨받은 파일이 이 세션의 base 에 그 해시로 있을 때만 읽는다
            const entry = (await load(session.base)).files[file.path];

            if (entry === undefined || entry.hash !== file.hash)
            {
                throw new HiggsUnavailable(`${file.path} 은(는) 이 세션의 base 에 없는 파일입니다. tree 가 준 파일만 읽어 주세요`);
            }

            return bytesOf(file.path, entry);
        },
        put: async (session, path, bytes) =>
        {
            if (session.access !== "read_write")
            {
                throw new HiggsUnavailable("읽기 세션은 올리지 못합니다");
            }

            if (!path.startsWith("/"))
            {
                throw new HiggsUnavailable("경로는 / 로 시작해야 합니다");
            }

            const stored = await storeBytes(bytes);

            uploads.set(session, (uploads.get(session) ?? new Set()).add(stored.hash));

            return { op: "put", path, ...stored };
        },
        commit: async (session, changes, message) =>
        {
            if (session.access !== "read_write")
            {
                throw new HiggsUnavailable("읽기 세션은 commit 하지 못합니다");
            }

            // ⚠ 조각 표는 드라이브를 가리지 않으므로, 이 세션이 올리지 않은 해시를 붙이면 남의 바이트가 내 드라이브에 선다
            const uploaded = uploads.get(session) ?? new Set<string>();
            const foreign = changes.find((change) => change.op === "put" && !uploaded.has(change.hash));

            if (foreign !== undefined)
            {
                throw new HiggsUnavailable(`${foreign.path} 은(는) 이 세션이 올린 파일이 아닙니다. put 이 돌려준 변경만 commit 해 주세요`);
            }

            const author = authors.get(session) ?? { actor: "system" };
            const base = await load(session.base);
            const files: Files = applyChanges(base.files, changes);

            if (sameFiles(files, base.files))
            {
                return { outcome: "unchanged", head: (await store.head(session.drive)) ?? session.base };
            }

            const stamp = { drive: session.drive, author: author.actor, ...(author.onBehalfOf === undefined ? {} : { onBehalfOf: author.onBehalfOf }), message };
            const mine = await save({ ...stamp, parents: [base.id], files, session: session.token, createdAt: now() });

            for (let attempt = 0; attempt < ATTEMPTS; attempt += 1)
            {
                const head = await load((await store.head(session.drive)) ?? base.id);
                let target = mine;

                if (head.id !== base.id)
                {
                    const merge = mergeFiles(base.files, head.files, files);

                    await mergeContent(merge);

                    if (merge.conflicts.length > 0)
                    {
                        return { outcome: "conflicted", head: head.id, mine: mine.id, conflicts: merge.conflicts };
                    }

                    target = await save({ ...stamp, parents: [head.id, mine.id], files: merge.files, createdAt: now() });
                }

                if (await store.moveHead(session.drive, head.id, target.id, now()))
                {
                    return { outcome: "committed", commit: target.id };
                }
            }

            throw new HiggsUnavailable("main 이 너무 자주 움직여 합치지 못했습니다. 잠시 뒤 다시 해 주세요");
        },
    };
};
