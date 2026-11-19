import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { installApp } from "./apps";
import { createAgent, hire } from "./instances";
import { subscribe } from "./registry";
import { tapeReplay, type TapeReplay } from "./testing/tape-replay";
import { startInstanceSession } from "./turns";

/**
 * 실물 테이프 `recordings/runner-apps`(2026-11-18). 새 배포와의 DM 에서 턴은 실행 주체(DM 을 연 나)가 추가한 앱으로 실행되고, 정의가 가리키지만 내가
 * 추가하지 않은 앱은 싣지 않고 `apps.missing` 으로 알린다(`docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`).
 *
 * 뜬 장면과 같게 나는 할 일 카드(sample-todo)를 추가했고, 배포의 정의는 linear 의 스킬(linear:triage)을 적었다. 모델은 테이프가 답하고, 할 일 카드의 서버
 * (`examples/sample-app`)와 도구 검색은 진짜로 실행된다.
 */
const ASK = "할 일 카드 앱의 도구를 도구 검색으로 찾아서 그 이름만 한 줄로 알려 줘. 찾은 도구는 호출하지 마";

let tape: TapeReplay;
let app: ChildProcess | undefined;
let port = 0;

const freePort = async (): Promise<number> =>
    new Promise((resolve) =>
    {
        const probe = createServer();

        probe.listen(0, "127.0.0.1", () =>
        {
            const address = probe.address();

            probe.close(() => resolve(typeof address === "object" && address !== null ? address.port : 0));
        });
    });

/** 본보기 앱의 서버가 MCP 를 받을 때까지 기다린다 */
const appReady = async (): Promise<void> =>
{
    for (let tries = 0; tries < 100; tries += 1)
    {
        const answered = await fetch(`http://127.0.0.1:${port}/mcp`, { method: "GET" }).then(() => true, () => false);

        if (answered)
        {
            return;
        }

        await new Promise((resolve) => setTimeout(resolve, 100));
    }
};

beforeAll(async () =>
{
    tape = await tapeReplay("kernel-runner-apps-");
    port = await freePort();
    app = spawn(process.execPath, [join(tape.config.root, "examples", "sample-app", "server.mjs")], { env: { ...process.env, SAMPLE_APP_PORT: String(port) }, stdio: "ignore" });
    await appReady();
}, 60_000);

afterAll(async () =>
{
    app?.kill();
    await tape.close();
});

describe("실물 테이프 · 턴은 실행 주체의 앱으로 싣는다", () =>
{
    it("실행 주체가 추가한 앱으로 턴을 싣고, 정의가 가리키지만 추가하지 않은 앱은 싣지 않고 apps.missing 으로 알린다", async () =>
    {
        const me = tape.config;

        expect(await installApp({ id: "sample-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${port}/mcp` }, permissions: ["conversation.read"] }, me)).toMatchObject({ ok: true });

        const definition = { ...blankConfig("비서"), skills: [{ type: "custom" as const, skill_id: "linear:triage" }] };
        const deployment = (await hire((await createAgent(definition, me)).id, { name: "비서" }, me))?.id ?? "";
        // ⚠ 테이프는 DM 으로 떴다. DM 을 걷은 뒤(2026-11-17)에는 같은 말로 내가 연 세션을 열고, 실행 주체는 연 사람(나)이다
        const sessionId = (await startInstanceSession(deployment, { text: ASK }, me))?.id ?? "";
        const events: Array<SessionEvent> = [];

        await subscribe(sessionId, 0, (timed) => events.push(timed.event), me);

        for (let tries = 0; tries < 600 && !events.some((each) => each.kind === "session.finished" || each.kind === "session.failed"); tries += 1)
        {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }

        const started = events.find((each): each is Extract<SessionEvent, { kind: "session.started" }> => each.kind === "session.started");
        const search = events.find((each): each is Extract<SessionEvent, { kind: "tool.called" }> => each.kind === "tool.called" && each.name === "ToolSearch");
        const found = events.find((each): each is Extract<SessionEvent, { kind: "tool.returned" }> => each.kind === "tool.returned" && each.toolUseId === search?.toolUseId);

        // 정의의 linear 는 내가 추가하지 않아 싣지 않고 알린다
        expect(events.find((each) => each.kind === "apps.missing")).toEqual({ kind: "apps.missing", apps: ["linear"] });
        expect(started?.mcpServers?.find((server) => server.name === "sample-todo")).toEqual({ name: "sample-todo", status: "connected" });
        expect(started?.mcpServers?.map((server) => server.name)).not.toContain("linear");
        // 내가 추가한 할 일 카드는 실려(연결됨) 도구 검색 뒤에 선다. 모델은 도구 검색을 호출해 그 도구의 이름을 답한다
        expect(search).toBeDefined();
        expect(found?.isError).toBe(false);
        expect(events.find((each) => each.kind === "session.finished")).toMatchObject({ isError: false, result: expect.stringContaining("mcp__sample-todo__add_card") });
    }, 60_000);
});
