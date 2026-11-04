import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * 서버 액션은 공개 엔드포인트다. `"use server"` 파일이 내보내는 것은 모두 관문 `appAction` 을 지난 것이어야 한다.
 * 관문 밖에서 내보내면 파싱 · 세션 · 소속 판정을 건너뛴 채 누구나 부를 수 있는 함수가 생긴다.
 *
 * 관문을 지날 수 없는 액션은 `PUBLIC` 에 까닭과 함께 적는다. 로그인 전의 세션 액션처럼 행위자가 아직 없는 자리다.
 *
 * ⚠ 주석이 아니라 코드에서 찾는다. 규칙을 설명하는 주석이 걸리지 않게 주석 줄을 빼고 본다.
 */
const srcDir = fileURLToPath(new URL("../", import.meta.url));

/** 관문을 지나지 않고 내보내는 액션. 파일 → 이름 */
const PUBLIC: Record<string, ReadonlyArray<string>> = {
    // 로그인 · 로그아웃. 행위자가 아직 없거나 지우는 자리라 관문이 할 일이 없다
    "actions/session.ts": ["startGoogleSignIn", "signInWithPassword", "signOut"],
    // OAuth 동의를 Supabase Auth 에 넘길 뿐 도메인 데이터를 만지지 않는다(파일 머리말)
    "actions/consent.ts": ["approveConsent", "denyConsent"],
};

const walk = (dir: string): ReadonlyArray<string> =>
    readdirSync(dir).flatMap((entry) =>
    {
        const full = join(dir, entry);

        return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [full] : [];
    });

const codeOf = (file: string): string =>
    readFileSync(file, "utf8").split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*\*)/.test(line)).join("\n");

const actionFiles = walk(srcDir).filter((file) => /^\s*["']use server["'];?\s*$/m.test(codeOf(file).split("\n").find((line) => line.trim() !== "") ?? ""));

/** 관문을 지나지 않고 내보낸 이름들 */
const ungated = (code: string): ReadonlyArray<string> =>
{
    const names: Array<string> = [];

    for (const match of code.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm))
    {
        names.push(match[1] ?? "");
    }

    for (const match of code.matchAll(/^export\s+const\s+(\w+)\s*=\s*(\S+)/gm))
    {
        if (!(match[2] ?? "").startsWith("appAction("))
        {
            names.push(match[1] ?? "");
        }
    }

    for (const match of code.matchAll(/^export\s+(?:default|\{)/gm))
    {
        names.push(match[0].trim());
    }

    return names;
};

describe("서버 액션의 관문", () =>
{
    it("\"use server\" 파일이 내보내는 것은 모두 appAction 을 지난다. 관문 밖의 것은 까닭과 함께 PUBLIC 에 있다", () =>
    {
        const broken = actionFiles.flatMap((file) =>
        {
            const path = relative(srcDir, file);
            const allowed = PUBLIC[path] ?? [];

            return ungated(codeOf(file)).filter((name) => !allowed.includes(name)).map((name) => `${path}: ${name}`);
        });

        expect(broken).toEqual([]);
    });

    it("관문을 찾는 검사가 실제로 액션 파일을 읽는다", () =>
    {
        expect(actionFiles.length).toBeGreaterThan(Object.keys(PUBLIC).length);
    });

    it("PUBLIC 에 적은 이름은 지금도 그 파일이 내보낸다. 지운 액션이 예외 목록에 남지 않는다", () =>
    {
        const stale = Object.entries(PUBLIC).flatMap(([path, names]) =>
        {
            const file = actionFiles.find((candidate) => relative(srcDir, candidate) === path);
            const exported = file === undefined ? [] : ungated(codeOf(file));

            return names.filter((name) => !exported.includes(name)).map((name) => `${path}: ${name}`);
        });

        expect(stale).toEqual([]);
    });
});
