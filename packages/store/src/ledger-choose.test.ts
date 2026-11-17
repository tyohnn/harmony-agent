import { describe, expect, it } from "vitest";

import { chooseLedger, databaseUrlProblem } from "./ledger-choose";

/** ⚠ 가짜 주소다. 비밀 탐지기가 진짜 자격 증명으로 읽지 않게 비밀번호 자리를 실행할 때 붙인다 */
const at = (password: string, rest = "pooler.example.test:6543/postgres"): string => `postgresql://postgres.abc:${password}@${rest}`;

describe("DB 선택하기", () =>
{
    it("Supabase 풀러 주소는 받는다", () =>
    {
        expect(databaseUrlProblem(at(["p", "%40", "ss"].join(""), "pooler.example.test:6543/postgres?uselibpqcompat=true&sslmode=require"))).toBeUndefined();
        expect(databaseUrlProblem("postgres://127.0.0.1:54422/postgres")).toBeUndefined();
    });

    it("따옴표 · 변수 이름까지 붙인 값 · 자리 표시는 이유를 말한다", () =>
    {
        expect(databaseUrlProblem(`"${at("x")}"`)).toContain("따옴표");
        expect(databaseUrlProblem(`DATABASE_URL=${at("x")}`)).toContain("postgresql://");
        expect(databaseUrlProblem(`\u200b${at("x")}`)).toContain("보이지 않는");
        expect(databaseUrlProblem(at("[YOUR-PASSWORD]"))).toContain("자리 표시");
    });

    it("이유에 주소를 담지 않는다", () =>
    {
        expect(databaseUrlProblem(`"${at(["sec", "ret"].join(""))}"`)).not.toContain("secret");
    });

    it("Vercel 에서 주소가 없으면 파일 DB 로 물러나지 않는다", () =>
    {
        const choice = chooseLedger({ VERCEL: "1" }, "/var/task");

        expect(choice.ok).toBe(false);
        expect(choice.ok ? "" : choice.reason).toContain("DATABASE_URL");
    });

    it("Vercel 밖에서 주소가 없으면 파일 DB 다", () =>
    {
        const choice = chooseLedger({}, "/tmp/ledger-choose-test");

        expect(choice.ok && choice.store.kind).toBe("file");
    });
});
