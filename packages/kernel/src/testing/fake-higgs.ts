import { randomUUID } from "node:crypto";

import { HiggsUnavailable, sha256, type HiggsChange, type HiggsConflict, type HiggsFile, type HiggsOutcome, type HiggsSession, type HiggsSpaces } from "../higgs";

/**
 * 시험용 Higgs. 커널에서 보면 Higgs 는 바깥 시스템이라 여기서 흉내 낸다(진짜 세션과 엔진은 `@os-playground/higgs` 가 갖고 그 패키지의 시험이 잰다).
 * 파일 단위 3-way 를 하고, 같은 파일을 양쪽이 고쳤으면 시험이 준 `merge` 로 내용을 합친다. `merge` 가 없거나 합치지 못하면 충돌이다.
 */
interface Commit
{
    readonly id: string;
    readonly parents: ReadonlyArray<string>;
    readonly files: ReadonlyMap<string, HiggsFile>;
}

export interface FakeHiggs extends HiggsSpaces
{
    /** 다음 부름부터 닿지 않는다(`HiggsUnavailable`) */
    readonly down: (value: boolean) => void;
    /** 드라이브의 지금 main 의 파일 */
    readonly mainOf: (drive: string) => ReadonlyMap<string, string>;
}

/** 같은 파일의 세 판(base · main · 내 것)을 합친 바이트. 합치지 못하면 `undefined` 다 */
export type FakeMerge = (path: string, base: Uint8Array, head: Uint8Array, mine: Uint8Array) => Uint8Array | undefined;

export const fakeHiggs = (options: { readonly merge?: FakeMerge } = {}): FakeHiggs =>
{
    const commits = new Map<string, Commit>();
    const heads = new Map<string, string>();
    const chunks = new Map<string, Uint8Array>();
    const tokens = new Map<string, { drive: string; base: string; access: string; spent: boolean }>();
    let offline = false;

    const guard = (): void =>
    {
        if (offline)
        {
            throw new HiggsUnavailable("Higgs 에 닿지 못했어요");
        }
    };

    const commitOf = (id: string): Commit =>
    {
        const found = commits.get(id);
        if (found === undefined)
        {
            throw new Error(`없는 commit: ${id}`);
        }
        return found;
    };

    const reaches = (head: string, target: string): boolean =>
    {
        const stack = [head];
        const seen = new Set<string>();
        while (stack.length > 0)
        {
            const id = stack.pop() ?? "";
            if (id === target)
            {
                return true;
            }
            if (!seen.has(id))
            {
                seen.add(id);
                stack.push(...commitOf(id).parents);
            }
        }
        return false;
    };

    const store = (parents: ReadonlyArray<string>, files: ReadonlyMap<string, HiggsFile>): string =>
    {
        const id = sha256(new TextEncoder().encode(JSON.stringify([parents, [...files.values()].map((f) => [f.path, f.hash])])));
        commits.set(id, { id, parents, files });
        return id;
    };

    const session = (token: string): { drive: string; base: string; access: string; spent: boolean } =>
    {
        const found = tokens.get(token);
        if (found === undefined)
        {
            throw new Error("모르는 토큰");
        }
        return found;
    };

    const bytesOf = (file: HiggsFile): Uint8Array => Buffer.concat(file.chunks.map((c) => chunks.get(c.hash) ?? new Uint8Array()));

    /** 바이트를 조각 하나로 넣고 그 파일을 돌려준다 */
    const keep = (path: string, bytes: Uint8Array): HiggsFile =>
    {
        const hash = sha256(bytes);
        chunks.set(hash, bytes);
        return { path, hash, size: bytes.length, chunks: [{ hash, size: bytes.length }] };
    };

    /** 양쪽이 고친 파일을 `merge` 로 합친다 */
    const mergeContent = (path: string, b: HiggsFile | undefined, h: HiggsFile | undefined, m: HiggsFile | undefined): HiggsFile | undefined =>
    {
        if (options.merge === undefined || b === undefined || h === undefined || m === undefined)
        {
            return undefined;
        }
        const merged = options.merge(path, bytesOf(b), bytesOf(h), bytesOf(m));
        return merged === undefined ? undefined : keep(path, merged);
    };

    const apply = (files: ReadonlyMap<string, HiggsFile>, changes: ReadonlyArray<HiggsChange>): Map<string, HiggsFile> =>
    {
        const next = new Map(files);
        for (const change of changes)
        {
            if (change.op === "put")
            {
                next.set(change.path, { path: change.path, hash: change.hash, size: change.size, chunks: change.chunks });
            }
            else
            {
                next.delete(change.path);
            }
        }
        return next;
    };

    return {
        down: (value) =>
        {
            offline = value;
        },
        mainOf: (drive) =>
        {
            const head = heads.get(drive);
            const out = new Map<string, string>();
            for (const file of head === undefined ? [] : commitOf(head).files.values())
            {
                out.set(file.path, new TextDecoder().decode(Buffer.concat(file.chunks.map((c) => chunks.get(c.hash) ?? new Uint8Array()))));
            }
            return out;
        },
        open: async (input) =>
        {
            guard();
            let head = heads.get(input.drive);
            if (head === undefined)
            {
                head = store([], new Map());
                heads.set(input.drive, head);
            }
            const base = input.base ?? head;
            if (!commits.has(base) || !reaches(head, base))
            {
                return undefined;
            }
            const token = randomUUID();
            tokens.set(token, { drive: input.drive, base, access: input.access, spent: false });
            const opened = { drive: input.drive, base, access: input.access, chunkMax: 64 * 1024 };

            return Object.defineProperties({ ...opened } as HiggsSession, { token: { value: token, enumerable: false }, toJSON: { value: () => opened, enumerable: false } });
        },
        tree: async (opened) =>
        {
            guard();
            return [...commitOf(session(opened.token).base).files.values()].sort((a, b) => a.path.localeCompare(b.path));
        },
        read: async (opened, file) =>
        {
            guard();
            session(opened.token);
            return Buffer.concat(file.chunks.map((c) => chunks.get(c.hash) ?? new Uint8Array()));
        },
        put: async (opened, path, bytes) =>
        {
            guard();
            if (session(opened.token).access !== "read_write")
            {
                throw new HiggsUnavailable("Higgs 가 403 으로 답했어요");
            }
            const parts = [];
            for (let at = 0; at < bytes.length; at += opened.chunkMax)
            {
                const piece = bytes.slice(at, at + opened.chunkMax);
                chunks.set(sha256(piece), piece);
                parts.push({ hash: sha256(piece), size: piece.length });
            }
            return { op: "put", path, hash: sha256(bytes), size: bytes.length, chunks: parts };
        },
        commit: async (opened, changes, message): Promise<HiggsOutcome> =>
        {
            guard();
            void message;
            const state = session(opened.token);
            if (state.access !== "read_write" || state.spent)
            {
                throw new HiggsUnavailable(state.spent ? "Higgs 가 409 로 답했어요" : "Higgs 가 403 으로 답했어요");
            }
            const base = commitOf(state.base).files;
            const mine = apply(base, changes);
            const changed = [...new Set([...base.keys(), ...mine.keys()])].filter((path) => base.get(path)?.hash !== mine.get(path)?.hash);
            const head = heads.get(state.drive) ?? state.base;
            if (changed.length === 0)
            {
                return { outcome: "unchanged", head };
            }
            state.spent = true;
            const mineId = store([state.base], mine);
            if (head === state.base)
            {
                heads.set(state.drive, mineId);
                return { outcome: "committed", commit: mineId };
            }
            const theirs = commitOf(head).files;
            const merged = new Map(theirs);
            const conflicts: HiggsConflict[] = [];
            for (const path of changed)
            {
                const [b, h, m] = [base.get(path)?.hash, theirs.get(path)?.hash, mine.get(path)?.hash];
                if (h === b || h === m)
                {
                    const value = mine.get(path);
                    if (value === undefined)
                    {
                        merged.delete(path);
                    }
                    else
                    {
                        merged.set(path, value);
                    }
                }
                else
                {
                    const content = mergeContent(path, base.get(path), theirs.get(path), mine.get(path));
                    if (content === undefined)
                    {
                        conflicts.push({ path, kind: h === undefined || m === undefined ? "delete_modify" : "content" });
                    }
                    else
                    {
                        merged.set(path, content);
                    }
                }
            }
            if (conflicts.length > 0)
            {
                return { outcome: "conflicted", head, mine: mineId, conflicts };
            }
            const id = store([head, mineId], merged);
            heads.set(state.drive, id);
            return { outcome: "committed", commit: id };
        },
    };
};
