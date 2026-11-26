import { describe, expect, it } from "vitest";

import { inspectCode, missingApps } from "./inspect";
import { LIMITS } from "./limits";

const workflow = (body: string): string => `import { defineWorkflow } from "@harmony/workflow";

export default defineWorkflow({
    name: "본보기",
    async run(ctx)
    {
        ${body}
    },
});
`;

const codes = (source: string): ReadonlyArray<string> =>
{
    const result = inspectCode(source);

    return result.ok ? [] : result.issues.map((issue) => issue.code);
};

describe("워크플로 코드의 검사", () =>
{
    it("워크플로 코드는 ctx 밖으로 나가지 못한다. fetch · Date · Math.random · import 는 실행 전에 거절한다", () =>
    {
        expect(codes(workflow("await fetch(\"https://example.com\");"))).toEqual(["forbidden"]);
        expect(codes(workflow("const now = Date.now();"))).toEqual(["forbidden"]);
        expect(codes(workflow("const now = new Date();"))).toEqual(["forbidden"]);
        expect(codes(workflow("const pick = Math.random();"))).toEqual(["forbidden"]);
        expect(codes(`import fs from "node:fs";\n${workflow("")}`)).toEqual(["import"]);
        expect(codes(workflow("const mod = await import(\"node:fs\");"))).toEqual(["import"]);
        expect(codes(workflow("const env = process.env;"))).toEqual(["forbidden"]);
        expect(codes(workflow("const f = globalThis[\"fe\" + \"tch\"];"))).toEqual(["forbidden"]);
        expect(codes(workflow("setTimeout(() => 1, 10);"))).toEqual(["forbidden"]);
        expect(codes(workflow("eval(\"1\");"))).toEqual(["forbidden"]);
    });

    it("거절한 이름마다 줄 번호와 대신 쓸 길을 알린다", () =>
    {
        const result = inspectCode(workflow("await fetch(\"x\");"));

        expect(result).toEqual({
            ok: false,
            issues: [{ code: "forbidden", line: 7, message: "fetch 는 쓸 수 없어요. HTTP 요청은 ctx.http() 로 보내 주세요" }],
        });
    });

    it("글자열 · 주석 · 정규식 · 속성 · 객체의 키에 나온 금지된 이름은 막지 않는다", () =>
    {
        expect(codes(workflow([
            "// fetch 와 Date 는 주석이다",
            "/* Math.random() */",
            "const text = \"fetch Date process\";",
            "const quoted = 'import(\"x\")';",
            "const tpl = `Date ${ctx.input.name} fetch`;",
            "const re = /fetch|Date/g;",
            "const shape = { Date: 1, fetch: 2 };",
            "await ctx.tools.http.fetch({ url: \"https://example.com\" });",
            "const half = 4 / 2 / 1;",
        ].join("\n")))).toEqual([]);
    });

    it("템플릿 글자열 안의 식은 코드로 검사한다", () =>
    {
        expect(codes(workflow("const tpl = `시각 ${Date.now()}`;"))).toEqual(["forbidden"]);
    });

    it("import 는 \"@harmony/workflow\" 하나만 받는다. 다시 내보내기로도 다른 모듈을 가져오지 못한다", () =>
    {
        expect(codes(workflow(""))).toEqual([]);
        expect(codes(`export * from "node:fs";\n${workflow("")}`)).toEqual(["import"]);
        expect(codes(`import "./other.js";\n${workflow("")}`)).toEqual(["import"]);
    });

    it("64KB 까지의 코드는 받고 64KB 를 넘는 코드는 받지 않는다", () =>
    {
        const base = workflow("");
        const fill = (bytes: number): string => `${base}//${"x".repeat(bytes - Buffer.byteLength(base) - 2)}`;

        expect(inspectCode(fill(LIMITS.codeBytes)).ok).toBe(true);
        expect(codes(fill(LIMITS.codeBytes + 1))).toEqual(["too_large"]);
    });

    it("크기는 글자 수가 아니라 UTF-8 바이트로 잰다", () =>
    {
        const base = workflow("");
        const korean = "가".repeat(Math.ceil((LIMITS.codeBytes - Buffer.byteLength(base)) / 3) + 1);

        expect(korean.length + base.length).toBeLessThan(LIMITS.codeBytes);
        expect(codes(`${base}//${korean}`)).toEqual(["too_large"]);
    });

    it("끝나지 않은 글자열은 그 줄을 알리고 막는다", () =>
    {
        expect(inspectCode(workflow("const text = \"끝나지 않음;"))).toEqual({
            ok: false,
            issues: [{ code: "syntax", line: 7, message: "닫히지 않은 문자열 · 주석 · 정규식이 있어요" }],
        });
    });

    it("코드가 부르는 앱을 글자 그대로 읽어 겹치지 않게 돌려준다", () =>
    {
        expect(inspectCode(workflow([
            "const 송장 = await ctx.tools.erp.listInvoices({ month: \"last\" });",
            "await ctx.tools.slack.post({ text: \"끝\" });",
            "await ctx.tools.erp.close({});",
        ].join("\n")))).toEqual({ ok: true, apps: ["erp", "slack"] });
    });

    it("앱 이름을 숨기면(tools[이름] · 구조 분해) 어느 앱을 쓰는지 알 수 없어 막는다", () =>
    {
        expect(codes(workflow("await ctx.tools[\"erp\"].close({});"))).toEqual(["dynamic_app"]);
        expect(codes(workflow("const { erp } = ctx.tools;"))).toEqual(["dynamic_app"]);
        expect(codes(workflow("const all = ctx.tools; await all.erp.close({});"))).toEqual(["dynamic_app"]);
    });

    it("코드가 쓰는 앱 가운데 실행 주체가 추가하지 않은 앱이 있으면 배포를 막고 그 앱을 알린다", () =>
    {
        expect(missingApps(["erp", "slack"], ["slack"])).toEqual(["erp"]);
        expect(missingApps(["erp", "slack"], ["erp", "slack", "gmail"])).toEqual([]);
    });
});
