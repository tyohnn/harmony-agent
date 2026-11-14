#!/usr/bin/env node

/**
 * 클로드 코드가 파일을 고친 뒤에 그 파일의 줄 수를 알려 준다(`.claude/settings.json` 의 PostToolUse).
 *
 * 줄 수 규칙은 `packages/shared/scripts/check-size.mjs` 가 갖고 그 검사는 `turbo test` 에서 실행된다. 그때 가서 알면
 * 이미 기능을 한 파일에 다 붙인 뒤라 나누기가 비싸다. 고치는 그 자리에서 알리려는 것이다.
 *
 * ⚠ **막지 않고 알리기만 한다.** 편집 하나가 잠깐 길어졌다가 다음 편집에서 나뉘는 일이 흔해서다. 막는 것은 검사의 몫이다.
 *    입력이 이상하거나 예외 목록을 읽지 못해도 조용히 끝낸다. 훅의 오류가 편집마다 찍히면 알림이 묻힌다.
 * ⚠ 400줄이 안 되는 새 파일은 아무 말도 하지 않는다. 편집마다 줄 수를 늘어놓으면 읽지 않게 된다.
 */

import { relative } from "node:path";

import { inScope, lineCount, NEW_FILE_LIMIT, readBaseline, repoRoot } from "../../packages/shared/scripts/check-size.mjs";

const QUIET_BELOW = 400;

const input = await new Promise((done) =>
{
    let text = "";
    process.stdin.on("data", (chunk) => (text += chunk));
    process.stdin.on("end", () => done(text));
});

const describe = () =>
{
    const filePath = JSON.parse(input || "{}")?.tool_input?.file_path;

    if (typeof filePath !== "string")
    {
        return null;
    }

    const path = relative(repoRoot, filePath);

    if (path.startsWith("..") || !inScope(path))
    {
        return null;
    }

    const count = lineCount(path);
    const allowed = readBaseline()[path];

    if (allowed !== undefined)
    {
        return count > allowed
            ? `${path} 는 ${count}줄로 예외 목록의 ${allowed}줄을 넘었다. 이대로면 check:size 가 실패한다. 이 파일에 기능을 더하려면 먼저 나누는 커밋을 낸다(.claude/rules/file-size.md).`
            : `${path} 는 ${count}줄이고 예외 목록은 ${allowed}줄이다. 예외 목록에 오른 큰 파일이라 더 늘릴 수 없다. 기능을 더하려면 먼저 나눈다(.claude/rules/file-size.md).`;
    }

    if (count > NEW_FILE_LIMIT)
    {
        return `${path} 는 ${count}줄이다. 새 파일은 ${NEW_FILE_LIMIT}줄까지라 check:size 가 실패한다. 책임별로 나눈다.`;
    }

    return count >= QUIET_BELOW ? `${path} 는 ${count}줄이다. 새 파일의 상한은 ${NEW_FILE_LIMIT}줄이다.` : null;
};

const message = (() =>
{
    try
    {
        return describe();
    }
    catch
    {
        return null;
    }
})();

if (message !== null)
{
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: message } }));
}
