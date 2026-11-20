import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { decodeRecording, fold, type Recording, type SessionEvent } from "@os-playground/session";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { findRoot } from "../config";
import { createNormalizer } from "../normalize";
import { SYSTEM_TOOLS } from "./index";
import { sdkToolName } from "./registry";
import { WITHDRAWN_TOOLS } from "../testing/withdrawn";

/**
 * 실물 녹화 `20261105-042952`: 마케팅팀의 카피 고용한 에이전트가 연 세션에 「가을 캠페인 프로젝트의 드라이브 공간에 brief.md 를 만들어 캠페인
 * 브리프를 세 줄로 써 줘.」를 Haiku 5.5 · 낮음 · 승인 요청으로 한 번 돌려 떴다($0.0026). 팀원 에이전트라 팀 공간과 공용 공간은
 * 읽기만 하고 프로젝트 공간에 쓴다.
 *
 * ⚠ 녹화를 다시 뜨면 아래의 공간 번호와 도구 호출의 턴이 바뀔 수 있다. 그때는 새 녹화를 보고 고친다.
 */
const FILE = "20261105-042952.jsonl";

const root = findRoot(process.cwd());
const places = { cwd: "/tmp/os-playground/homes/test", root };

const load = (): Recording =>
{
    const decoded = decodeRecording(readFileSync(join(root, "recordings", FILE), "utf8"), places);

    if (!decoded.ok)
    {
        throw new Error(`녹화를 읽지 못했다: ${FILE}`);
    }

    return decoded.recording;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 녹화의 `raw` 는 SDK 가 낸 메시지를 그대로 적은 것이다. 모양은 SDK 가 정했으므로 여기서 그 타입으로 읽는다 */
const asMessage = (raw: unknown): SDKMessage | undefined => (isRecord(raw) && "type" in raw ? (raw as SDKMessage) : undefined);

const recording = load();
const events = recording.entries.map((entry) => entry.event);
const calls = events.filter((event): event is Extract<SessionEvent, { kind: "tool.called" }> => event.kind === "tool.called");
const returned = (toolUseId: string): unknown =>
{
    const found = events.find((event) => event.kind === "tool.returned" && event.toolUseId === toolUseId);

    return found?.kind === "tool.returned" ? JSON.parse(found.output) : undefined;
};

describe("실물 녹화 · 고용한 에이전트의 세션이 드라이브에 브리프를 쓴다", () =>
{
    it("os 서버가 프로세스 안 서버(sdk)로 붙어 연결되고, 모델의 도구 목록에 드라이브 도구 넷이 선다", () =>
    {
        const init = recording.entries.map((entry) => entry.raw).find((raw) => isRecord(raw) && raw.type === "system" && raw.subtype === "init");

        expect(isRecord(init) ? init.mcp_servers : undefined).toEqual([{ name: "os", status: "connected", source: "sdk" }]);
        expect(isRecord(init) && Array.isArray(init.tools) ? init.tools.filter((name: unknown) => typeof name === "string" && name.startsWith("mcp__os__")) : []).toEqual([
            "mcp__os__drive_history",
            "mcp__os__drive_list",
            "mcp__os__drive_read",
            "mcp__os__drive_write",
        ]);
    });

    it("모델은 공간 없이 drive_list 를 호출해 공간의 번호를 알아내고, 쓸 수 있다고 답한 프로젝트 공간에 drive_write 로 새 버전 1 을 쓴다", () =>
    {
        const os = calls.filter((call) => call.name.startsWith("mcp__os__"));
        const [first] = os;
        const write = os.find((call) => call.name === "mcp__os__drive_write");
        const listed = first === undefined ? undefined : returned(first.toolUseId);
        const writable = isRecord(listed) && Array.isArray(listed.spaces) ? listed.spaces.filter((space: unknown) => isRecord(space) && space.writable === true).map((space: Record<string, unknown>) => space.space) : [];

        expect(os.map((call) => call.name)).toEqual(["mcp__os__drive_list", "mcp__os__drive_list", "mcp__os__drive_write"]);
        expect(first?.input).toEqual({});
        expect(writable).toEqual([write?.input.space]);
        expect(write?.input.path).toBe("brief.md");
        expect(write === undefined ? undefined : returned(write.toolUseId)).toEqual({ space: write?.input.space, path: "brief.md", version: 1, operation: "created" });
    });

    it("읽기만 하는 도구는 묻지 않고(규칙), 쓰기만 승인 요청 방식에서 사람에게 물어 허락받은 뒤 실행된다", () =>
    {
        const view = fold(events);
        const asked = events.flatMap((event) => (event.kind === "permission.asked" ? [event.toolName] : []));
        const reasons = Object.fromEntries(recording.entries.flatMap((entry) =>
            (isRecord(entry.raw) && Array.isArray(entry.raw.tool_result_meta) ? entry.raw.tool_result_meta : []).flatMap((item: unknown) =>
                (isRecord(item) && typeof item.id === "string" && isRecord(item.permission_decision) ? [[item.id, item.permission_decision.reason_type ?? item.permission_decision.source]] : []))));

        expect(asked).toEqual(["mcp__os__drive_write"]);
        expect(calls.filter((call) => call.name.startsWith("mcp__os__")).map((call) => reasons[call.toolUseId])).toEqual(["rule", "rule", "user_temporary"]);
        expect(view.status).toBe("finished");
        expect(view.result?.costUsd).toBeLessThan(0.01);
    });

    it("녹화에서 모델이 넣은 값은 지금의 Effect Schema 를 지난다", () =>
    {
        for (const call of calls.filter((each) => each.name.startsWith("mcp__os__") && !WITHDRAWN_TOOLS.has(each.name)))
        {
            const tool = SYSTEM_TOOLS.find((candidate) => sdkToolName(candidate.name) === call.name);

            expect(tool === undefined ? false : Result.isSuccess(Schema.decodeUnknownResult(tool.input)(call.input))).toBe(true);
        }
    });

    it("녹화의 SDK 메시지를 다시 옮기면 녹화에 적힌 이벤트가 그대로 나온다", () =>
    {
        const normalize = createNormalizer();

        for (const entry of recording.entries)
        {
            const message = asMessage(entry.raw);

            if (message !== undefined && message.type !== "stream_event")
            {
                expect(normalize(message)).toContainEqual(entry.event);
            }
        }
    });
});
