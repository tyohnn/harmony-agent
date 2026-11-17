#!/usr/bin/env node

/**
 * 소스 파일이 더 길어지지 못하게 막는다.
 *
 *   npm run check:size -w @os-playground/shared            # 대조만
 *   npm run check:size -w @os-playground/shared -- --write # 줄어든 파일만큼 예외 목록을 깎는다
 *
 * 새 파일은 500줄까지다. 이미 500줄을 넘은 파일은 `size-baseline.json` 이 그 줄 수를 들고 있고, 그보다 길어지면
 * 실패한다. 파일을 나눠 줄이면 예외 목록도 함께 깎아야 통과하므로 예외 목록은 줄어들기만 한다.
 *
 * ⚠ **예외 목록을 늘리는 방법은 없다.** `--write` 는 줄어든 값을 깎고 500줄 아래로 내려간 파일과 삭제된 파일을 뺄 뿐이고,
 *    새 파일이나 늘어난 파일은 적지 않는다. 늘려야 할 이유가 있으면 사람이 손으로 고치고 PR 에서 그 이유를 밝힌다.
 * ⚠ 예외 목록에 오른 파일에 기능을 더하려면 먼저 나누는 커밋을 내고 그다음에 기능 커밋을 낸다(`.claude/rules/file-size.md`).
 *
 * 편집 뒤에 줄 수를 알려 주는 훅(`.claude/hooks/report-size.mjs`)이 이 파일의 판정을 함께 쓴다.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
export const BASELINE = join(repoRoot, "packages/shared/scripts/size-baseline.json");

/** 예외 목록에 없는 파일이 가질 수 있는 줄 수 */
export const NEW_FILE_LIMIT = 500;

/**
 * 검사하는 파일. 워크스페이스의 소스와 검사와 스크립트다.
 *
 * ⚠ `packages/ui/src/components/**` 와 `packages/ui/src/blocks/**` 는 tyohnn 이 내려준 원본이라 뺀다(손으로 고치지 않는 곳).
 */
const IN_SCOPE = /^(?:(?:apps|packages)\/[^/]+\/(?:src|scripts|e2e|test)\/|scripts\/).+\.(?:ts|tsx|mts|mjs|js|cjs)$/;
const OUT_OF_SCOPE = /^packages\/ui\/src\/(?:components|blocks)\/|\/\.well-known\//;

export const inScope = (path) => IN_SCOPE.test(path) && !OUT_OF_SCOPE.test(path);

/** `wc -l` 과 같게 센다. 마지막 줄에 줄바꿈이 없어도 한 줄로 친다 */
export const countLines = (text) => (text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0));

/**
 * 어긴 곳을 사람이 읽는 문장으로 돌려준다. 비어 있으면 통과다.
 *
 * @param {Map<string, number>} lines 파일 → 줄 수
 * @param {Record<string, number>} baseline 예외 목록
 */
export const judge = (lines, baseline) =>
{
    const problems = [];

    for (const [path, count] of lines)
    {
        const allowed = baseline[path];

        if (allowed === undefined && count > NEW_FILE_LIMIT)
        {
            problems.push(`${path}: ${count}줄이다. 새 파일은 ${NEW_FILE_LIMIT}줄까지다. 책임별로 나눌 것`);
        }
        else if (allowed !== undefined && count > allowed)
        {
            problems.push(`${path}: ${count}줄로 예외 목록의 ${allowed}줄보다 길어졌다. 먼저 파일을 나누는 커밋을 낼 것`);
        }
        else if (allowed !== undefined && count < allowed)
        {
            problems.push(`${path}: ${allowed}줄에서 ${count}줄로 줄었다. --write 로 예외 목록을 깎을 것`);
        }
    }

    for (const path of Object.keys(baseline))
    {
        if (!lines.has(path))
        {
            problems.push(`${path}: 파일이 없는데 예외 목록에 남아 있다. --write 로 예외 목록을 깎을 것`);
        }
    }

    return problems;
};

/**
 * 줄어든 만큼만 깎은 새 예외 목록. 새 파일과 늘어난 파일은 적지 않는다.
 *
 * @param {Map<string, number>} lines
 * @param {Record<string, number>} baseline
 */
export const prune = (lines, baseline) =>
    Object.fromEntries(
        Object.entries(baseline)
            .filter(([path]) => lines.has(path) && lines.get(path) > NEW_FILE_LIMIT)
            .map(([path, allowed]) => [path, Math.min(allowed, lines.get(path))])
            .sort(([a], [b]) => a.localeCompare(b)),
    );

export const readBaseline = () => JSON.parse(readFileSync(BASELINE, "utf8"));

export const lineCount = (path) => countLines(readFileSync(join(repoRoot, path), "utf8"));

/** 저장소가 추적하는 파일과 아직 더하지 않은 새 파일. .gitignore 에 걸린 것은 뺀다 */
const sourceFiles = () =>
    execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: repoRoot, encoding: "utf8" })
        .split("\0")
        .filter((path) => path !== "" && inScope(path));

const main = () =>
{
    const lines = new Map();

    for (const path of sourceFiles())
    {
        try
        {
            lines.set(path, lineCount(path));
        }
        catch
        {
            // 색인에는 있고 디스크에서는 삭제한 파일이다. 삭제된 것으로 친다
        }
    }

    const baseline = readBaseline();

    if (process.argv.includes("--write"))
    {
        const next = prune(lines, baseline);
        writeFileSync(BASELINE, `${JSON.stringify(next, null, 4)}\n`);
        console.log(`예외 목록을 깎았다. ${Object.keys(baseline).length}개에서 ${Object.keys(next).length}개.`);

        return;
    }

    const problems = judge(lines, baseline);

    if (problems.length > 0)
    {
        console.error(`파일 길이 규칙을 어긴 곳 ${problems.length}곳:\n${problems.map((line) => `  - ${line}`).join("\n")}`);
        process.exit(1);
    }

    console.log(`파일 ${lines.size}개를 확인했다. 예외 목록에 오른 큰 파일 ${Object.keys(baseline).length}개는 더 길어지지 않았다.`);
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
{
    main();
}
