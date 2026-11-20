import { Schema } from "effect";
import { describe, expect, it } from "vitest";

import { localConfig } from "../config";
import { autoAllowed, catalogIssues, defineTool, mcpToolName, sdkToolName, toolsFor, type ToolCaller } from "./registry";

/**
 * 시스템 도구의 DB. 도구 하나는 이름 · 한국어 설명 · Effect Schema 입력 · 누구에게 주는지 · 읽기만 하는지 · 처리기다.
 * 채널 도구(`project.read` · `summary.update` 등)는 다음 단계가 같은 모양으로 DB 에 더한다.
 */
const config = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay", KERNEL_REPLAY_SPEED: "0" });
const caller: ToolCaller = { sessionId: "s1", instanceId: "i1" };

const reading = {
    name: "drive.read",
    description: "읽는다",
    input: Schema.Struct({ path: Schema.String.check(Schema.isMinLength(1)) }),
    access: "deployment",
    readOnly: true,
} as const;

const echo = defineTool({ ...reading, run: async (input) => ({ ok: true, data: { path: input.path } }) });

const summary = defineTool({
    name: "summary.update",
    description: "채널 요약을 고쳐 쓴다",
    input: Schema.Struct({ text: Schema.String }),
    access: "coordinator",
    readOnly: false,
    run: async () => ({ ok: true, data: {} }),
});

describe("시스템 도구의 이름", () =>
{
    it("도구 이름의 점은 MCP 의 밑줄로 바뀌고, 모델에게는 os 서버의 도구(mcp__os__…)로 보인다", () =>
    {
        expect(mcpToolName("drive.write")).toBe("drive_write");
        expect(sdkToolName("drive.write")).toBe("mcp__os__drive_write");
        expect(sdkToolName("thread.open")).toBe("mcp__os__thread_open");
    });

    it("DB 의 이름은 소문자 묶음.동작 꼴이고, MCP 이름으로 바꿔도 겹치지 않으며, 모델이 보는 이름은 64자를 넘지 않는다", () =>
    {
        expect(catalogIssues([echo, summary])).toEqual([]);
        expect(catalogIssues([echo, { ...echo, description: "다른 것" }])).toEqual(["이름이 겹친다: drive_read"]);
        expect(catalogIssues([{ ...echo, name: "Drive.Read" }])).toEqual(["이름이 규칙에 맞지 않는다: Drive.Read"]);
        expect(catalogIssues([{ ...echo, name: `drive.${"a".repeat(60)}` }])).toEqual([`이름이 64자를 넘는다: mcp__os__drive_${"a".repeat(60)}`]);
    });
});

describe("누구에게 어느 도구를 주나", () =>
{
    it("고용한 에이전트라면 누구나 쓰는 도구는 모두에게 주고, 코디네이터만 쓰는 도구는 코디네이터인 고용한 에이전트에게만, 스레드의 도구는 채널 스레드의 세션에만 준다", () =>
    {
        const done = { ...echo, name: "thread.done", access: "thread" as const };

        expect(toolsFor([echo, summary, done], { coordinator: false, thread: false }).map((tool) => tool.name)).toEqual(["drive.read"]);
        expect(toolsFor([echo, summary, done], { coordinator: true, thread: false }).map((tool) => tool.name)).toEqual(["drive.read", "summary.update"]);
        expect(toolsFor([echo, summary, done], { coordinator: false, thread: true }).map((tool) => tool.name)).toEqual(["drive.read", "thread.done"]);
    });

    it("묻지 않고 실행할 도구는 읽기만 하는 도구뿐이다. 쓰는 도구는 세션의 권한 방식을 따른다", () =>
    {
        expect(autoAllowed([echo, summary])).toEqual(["mcp__os__drive_read"]);
    });
});

describe("도구를 호출하기", () =>
{
    it("들어온 값을 Effect Schema 로 다시 확인한 뒤 처리기를 호출한다", async () =>
    {
        expect(await echo.call({ path: "a.md" }, caller, config)).toEqual({ ok: true, data: { path: "a.md" } });
    });

    it("입력이 맞지 않으면 처리기를 호출하지 않고 무엇이 틀렸는지 한국어로 알린다", async () =>
    {
        let called = false;
        const guarded = defineTool({ ...reading, run: async () =>
        {
            called = true;

            return { ok: true, data: {} };
        } });
        const outcome = await guarded.call({ path: "" }, caller, config);

        expect(called).toBe(false);
        expect(outcome).toMatchObject({ ok: false, message: expect.stringContaining("입력이 맞지 않아요") });
    });

    it("처리기가 던지면 세션을 멈추지 않고 도구의 실패로 돌려준다", async () =>
    {
        const broken = defineTool({ ...reading, run: async () => Promise.reject(new Error("DB 가 닫혔다")) });

        expect(await broken.call({ path: "a.md" }, caller, config)).toEqual({ ok: false, message: "도구가 실패했어요: DB 가 닫혔다" });
    });
});
