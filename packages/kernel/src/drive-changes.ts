import { structuredPatch } from "diff";

import { DRIVE_TEXT_LIMIT } from "@os-playground/agents";
import type { ChangedFile, SessionEvent } from "@os-playground/session";

/**
 * 턴 끝에 드라이브에 새 버전으로 올린 파일의 변경 사항(2026-11-08). 「변경 사항」 사이드 패널과 대화의 「바뀐 파일」 카드가 `files.changed` 로 그린다.
 *
 * ⚠ **비교하는 것은 실행기가 받아 간 기준 버전과 이번에 쓴 버전이다.** 새 파일과 사본은 빈 파일과 비교한다. 작업 폴더의 git 은 보지 않는다. 샌드박스 안에서
 *    개발까지 하게 되면 그때 git 의 변경도 함께 담는다.
 * ⚠ 경로는 사람이 보는 공간 이름으로 시작한다(`캠페인 공간/메모.md`). 패치는 `git diff` 와 같은 꼴이라 셸의 `parsePatch` 가 그대로 읽는다.
 * ⚠ **줄을 비교하지 못하면 이름만 담는다.** 텍스트가 아니거나(UTF-8 이 아니거나 NUL 이 든 바이트) 1MB 를 넘는 파일, 기준 버전을 읽지 못한 파일, 바뀐 줄이
 *    너무 많거나 비교가 오래 걸리는 파일(`MAX_EDITS` · `DIFF_TIMEOUT`), 턴 하나에서 비교한 텍스트가 `DIFF_BUDGET` 을 넘은 뒤의 파일이 그렇다.
 *    비교는 서버에서 동기로 실행되므로 상한이 없으면 에이전트가 쓴 큰 파일 하나가 다른 조직의 요청까지 멈춘다. 사실과 다른 diff 는 보이지 않는다.
 * ⚠ 패치는 200,000자에서 자른다.
 */
const MAX_PATCH = 200_000;
const CONTEXT = 3;
const MAX_EDITS = 5_000;
const DIFF_TIMEOUT = 100;
const DIFF_BUDGET = 2 * 1024 * 1024;

export interface SavedFile
{
    /** 공간 이름으로 시작하는 경로 */
    readonly path: string;
    /** 기준 버전의 바이트. 새 파일 · 사본이면 `null`, 기준 버전을 읽지 못했으면 `"unread"` 다 */
    readonly before: Uint8Array | null | "unread";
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

const nameOnly = (path: string, head: string): { readonly file: ChangedFile; readonly patch: string } =>
    ({ file: { path, added: 0, removed: 0 }, patch: `${head}\nBinary files differ` });

const fileChange = (saved: SavedFile, budget: { left: number }): { readonly file: ChangedFile; readonly patch: string } =>
{
    const head = `diff --git a/${saved.path} b/${saved.path}`;
    const before = saved.before === "unread" ? undefined : textOf(saved.before);
    const after = textOf(saved.after);
    const size = (saved.before instanceof Uint8Array ? saved.before.length : 0) + saved.after.length;

    if (typeof before !== "string" || typeof after !== "string" || size > budget.left)
    {
        return nameOnly(saved.path, head);
    }

    budget.left -= size;

    const hunks = structuredPatch(saved.path, saved.path, before, after, "", "", { context: CONTEXT, maxEditLength: MAX_EDITS, timeout: DIFF_TIMEOUT })?.hunks;

    if (hunks === undefined)
    {
        return nameOnly(saved.path, head);
    }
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

    const budget = { left: DIFF_BUDGET };
    const changes = saved.map((each) => fileChange(each, budget));
    const patch = changes.map((change) => change.patch).join("\n");

    return {
        kind: "files.changed",
        files: changes.map((change) => change.file),
        patch: patch.length > MAX_PATCH ? `${patch.slice(0, MAX_PATCH)}\n… 변경이 길어 일부만 보여요` : patch,
    };
};

/** 디스크의 경로를 사람이 보는 공간 이름으로 시작하게 바꾼다. 가장 긴 폴더가 먼저다(`shared/team-…`) */
export const spacePath = (file: string, spaces: ReadonlyArray<{ readonly folder: string; readonly name: string }>): string =>
{
    const space = [...spaces].sort((a, b) => b.folder.length - a.folder.length).find((each) => file.startsWith(`${each.folder}/`));

    return space === undefined ? file : `${space.name}${file.slice(space.folder.length)}`;
};
