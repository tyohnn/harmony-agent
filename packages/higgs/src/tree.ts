import { createHash } from "node:crypto";

import type { HiggsCommit, HiggsEntry } from "./store";
import type { HiggsChange, HiggsConflict } from "./types";

/**
 * 파일 목록(경로 → 파일)의 계산. 변경 넣기 · 세 갈래 합치기 · commit 의 이름. 바이트는 다루지 않는다.
 *
 * ⚠ 세 갈래 합치기는 파일 단위다. 한쪽만 바꾼 파일은 그쪽을 쓰고, 양쪽이 같은 파일을 다르게 바꿨으면 `content` 로 돌려 바이트가 있는 쪽이
 *    형식 엔진에 맡긴다. 한쪽은 지우고 한쪽은 고쳤으면 `delete_modify` 충돌이다(`engine/crates/higgs-core/src/merge.rs` 와 같은 규칙).
 */
export type Files = Readonly<Record<string, HiggsEntry>>;

export const sha256 = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");

const sameEntry = (left: HiggsEntry | undefined, right: HiggsEntry | undefined): boolean =>
    left?.hash === right?.hash && left?.size === right?.size;

export const sameFiles = (left: Files, right: Files): boolean =>
{
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);

    return [...keys].every((path) => sameEntry(left[path], right[path]));
};

export const applyChanges = (files: Files, changes: ReadonlyArray<HiggsChange>): Files =>
{
    const next: Record<string, HiggsEntry> = { ...files };

    for (const change of changes)
    {
        if (change.op === "delete")
        {
            delete next[change.path];
        }
        else
        {
            next[change.path] = { hash: change.hash, size: change.size, chunks: change.chunks };
        }
    }

    return next;
};

export interface ContentMerge
{
    readonly path: string;
    readonly base: HiggsEntry | undefined;
    readonly head: HiggsEntry;
    readonly mine: HiggsEntry;
}

export interface FilesMerge
{
    readonly files: Record<string, HiggsEntry>;
    readonly content: ReadonlyArray<ContentMerge>;
    readonly conflicts: Array<HiggsConflict>;
}

/** base 에서 갈라진 head(main 의 지금)와 mine(이 세션의 결과)을 파일 단위로 합친다 */
export const mergeFiles = (base: Files, head: Files, mine: Files): FilesMerge =>
{
    const paths = [...new Set([...Object.keys(base), ...Object.keys(head), ...Object.keys(mine)])].sort();
    const merge: { files: Record<string, HiggsEntry>; content: Array<ContentMerge>; conflicts: Array<HiggsConflict> } = { files: {}, content: [], conflicts: [] };

    for (const path of paths)
    {
        const [b, h, m] = [base[path], head[path], mine[path]];
        const resolved = sameEntry(h, m) ? { entry: h } : sameEntry(b, h) ? { entry: m } : sameEntry(b, m) ? { entry: h } : undefined;

        if (resolved !== undefined)
        {
            if (resolved.entry !== undefined)
            {
                merge.files[path] = resolved.entry;
            }
        }
        else if (h !== undefined && m !== undefined)
        {
            merge.content.push({ path, base: b, head: h, mine: m });
        }
        else
        {
            merge.conflicts.push({ path, kind: "delete_modify" });
        }
    }

    return merge;
};

/** 합친 목록에서 파일이 다른 파일의 폴더 자리와 겹치면 그 파일을 빼고 `path` 충돌로 옮긴다 */
export const settlePaths = (merge: FilesMerge): void =>
{
    const paths = Object.keys(merge.files);

    for (const path of paths)
    {
        if (paths.some((other) => other.startsWith(`${path}/`)))
        {
            delete merge.files[path];
            merge.conflicts.push({ path, kind: "path" });
        }
    }
};

/** commit 의 이름. 이름을 뺀 내용을 키 차례로 적은 글의 SHA-256 이다 */
export const commitId = (commit: Omit<HiggsCommit, "id">): string =>
{
    const files = Object.fromEntries(Object.keys(commit.files).sort().map((path) => [path, commit.files[path]]));

    return sha256(JSON.stringify([commit.drive, commit.parents, files, commit.author, commit.onBehalfOf ?? null, commit.message, commit.session ?? null, commit.createdAt]));
};
