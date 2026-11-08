import { structuredPatch } from "diff";

import { DRIVE_TEXT_LIMIT } from "@os-playground/agents";
import type { ChangedFile, SessionEvent } from "@os-playground/session";

/**
 * 차례 끝에 드라이브에 새 판으로 올린 파일의 변경 사항(2026-11-08). 「변경 사항」 곁칸과 대화의 「바뀐 파일」 카드가 `files.changed` 로 그린다.
 *
 * ⚠ **견주는 것은 실행기가 받아 간 기준 판과 이번에 쓴 판이다.** 새 파일과 사본은 빈 파일과 견준다. 작업 폴더의 git 은 보지 않는다. 샌드박스 안에서
 *    개발까지 하게 되면 그때 git 의 변경도 함께 싣는다.
 * ⚠ 경로는 사람이 보는 공간 이름으로 시작한다(`캠페인 공간/메모.md`). 패치는 `git diff` 와 같은 꼴이라 창의 `parsePatch` 가 그대로 읽는다.
 * ⚠ 글이 아니거나(UTF-8 이 아니거나 NUL 이 든 바이트) 1MB 를 넘는 파일은 줄 없이 이름만 싣는다. 패치는 200,000자에서 자른다.
 */
const MAX_PATCH = 200_000;
const CONTEXT = 3;

export interface SavedFile
{
    /** 공간 이름으로 시작하는 경로 */
    readonly path: string;
    /** 기준 판의 바이트. 새 파일 · 사본이면 `null` 이다 */
    readonly before: Uint8Array | null;
    readonly after: Uint8Array;
}

const textOf = (bytes: Uint8Array | null): string | null | undefined =>
{
    if (bytes === null)
    {
        return "";
    }

    if (bytes.length > DRIVE_TEXT_LIMIT || bytes.includes(0))
    {
        return undefined;
    }

    try
    {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    }
    catch
    {
        return undefined;
    }
};

const fileChange = (saved: SavedFile): { readonly file: ChangedFile; readonly patch: string } =>
{
    const head = `diff --git a/${saved.path} b/${saved.path}`;
    const before = textOf(saved.before);
    const after = textOf(saved.after);

    if (typeof before !== "string" || typeof after !== "string")
    {
        return { file: { path: saved.path, added: 0, removed: 0 }, patch: `${head}\nBinary files differ` };
    }

    const hunks = structuredPatch(saved.path, saved.path, before, after, "", "", { context: CONTEXT }).hunks;
    const lines = hunks.flatMap((hunk) => [`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`, ...hunk.lines]);
    const count = (mark: string): number => hunks.reduce((sum, hunk) => sum + hunk.lines.filter((line) => line.startsWith(mark)).length, 0);

    return {
        file: { path: saved.path, added: count("+"), removed: count("-") },
        patch: [head, `--- ${saved.before === null ? "/dev/null" : `a/${saved.path}`}`, `+++ b/${saved.path}`, ...lines].join("\n"),
    };
};

/** 올린 파일들의 `files.changed`. 올린 파일이 없으면 `undefined` 다 */
export const driveChanges = (saved: ReadonlyArray<SavedFile>): Extract<SessionEvent, { kind: "files.changed" }> | undefined =>
{
    if (saved.length === 0)
    {
        return undefined;
    }

    const changes = saved.map(fileChange);
    const patch = changes.map((change) => change.patch).join("\n");

    return {
        kind: "files.changed",
        files: changes.map((change) => change.file),
        patch: patch.length > MAX_PATCH ? `${patch.slice(0, MAX_PATCH)}\n… 패치가 길어 잘랐어요` : patch,
    };
};

/** 디스크의 경로를 사람이 보는 공간 이름으로 시작하게 바꾼다. 가장 긴 폴더가 먼저다(`shared/team-…`) */
export const spacePath = (file: string, spaces: ReadonlyArray<{ readonly folder: string; readonly name: string }>): string =>
{
    const space = [...spaces].sort((a, b) => b.folder.length - a.folder.length).find((each) => file.startsWith(`${each.folder}/`));

    return space === undefined ? file : `${space.name}${file.slice(space.folder.length)}`;
};
