import { describe, expect, it } from "vitest";

import type { SessionEvent } from "./events";
import { fold } from "./view";

const started: SessionEvent = { kind: "session.started", sessionId: "s1", model: "m", cwd: "/w", tools: [], permissionMode: "auto" };
const said: SessionEvent = { kind: "user.said", text: "카드 만들어 줘" };
const call: SessionEvent = { kind: "app.call", appId: "todo", toolUseId: "t1", tool: "add_card", toolMeta: { "openai/toolInvocation/invoking": "만드는 중" }, resourceUri: "ui://todo/board.html", flavor: "mcp-app" };
const called: SessionEvent = { kind: "tool.called", toolUseId: "t1", name: "mcp__todo__add_card", input: { title: "우유 사기" } };
const widget: SessionEvent = { kind: "app.widget", appId: "todo", toolUseId: "t1", tool: "add_card", resourceUri: "ui://todo/board.html", flavor: "mcp-app", input: { title: "우유 사기" }, result: { structuredContent: { cards: [] } } };

const callOf = (events: ReadonlyArray<SessionEvent>) =>
{
    const turn = fold(events).turns.find((found) => found.kind === "calls");

    return turn?.kind === "calls" ? turn.calls[0] : undefined;
};

describe("앱 도구 호출의 화면 상태", () =>
{
    it("app.call 이 먼저 오면 도구 호출을 세우고, 화면 프레임이 있으면 답을 기다리는 화면을 붙인다", () =>
    {
        expect(callOf([started, said, call])).toMatchObject({
            id: "t1",
            status: "running",
            inputPartial: true,
            app: { appId: "todo", tool: "add_card" },
            widget: { appId: "todo", resourceUri: "ui://todo/board.html", flavor: "mcp-app", input: {}, pending: true },
        });
    });

    it("모델이 쓰는 중인 넣은 값(app.input)은 호출과 화면의 넣은 값을 바꾸고, tool.called 가 오면 같은 호출을 완성된 값으로 바꾼다", () =>
    {
        const partial = callOf([started, said, call, { kind: "app.input", toolUseId: "t1", arguments: { title: "우유" } }]);

        expect(partial).toMatchObject({ input: { title: "우유" }, inputPartial: true, widget: { input: { title: "우유" } } });

        const view = fold([started, said, call, { kind: "app.input", toolUseId: "t1", arguments: { title: "우유" } }, called]);
        const turn = view.turns.find((found) => found.kind === "calls");

        expect(turn?.kind === "calls" ? turn.calls : []).toHaveLength(1);
        expect(callOf([started, said, call, called])).toMatchObject({ name: "mcp__todo__add_card", input: { title: "우유 사기" }, widget: { input: { title: "우유 사기" }, pending: true } });
        expect(callOf([started, said, call, called])?.inputPartial).toBeUndefined();
    });

    it("tool.called 가 먼저 오고 app.call 이 뒤에 와도 호출은 하나이고 앱과 화면이 붙는다", () =>
    {
        expect(callOf([started, said, called, call])).toMatchObject({ input: { title: "우유 사기" }, app: { appId: "todo" }, widget: { pending: true, input: { title: "우유 사기" } } });
    });

    it("app.widget 이 오면 기다리던 화면이 답을 받는다", () =>
    {
        const done = callOf([started, said, call, called, { kind: "tool.returned", toolUseId: "t1", output: "{}", isError: false }, widget]);

        expect(done?.widget).toMatchObject({ result: { structuredContent: { cards: [] } } });
        expect(done?.widget?.pending).toBeUndefined();
    });

    it("기다리던 화면의 도구가 실패하거나 거부되면 화면은 취소되고, 턴을 멈추면 멈춘 이유으로 취소된다", () =>
    {
        expect(callOf([started, said, call, called, { kind: "tool.returned", toolUseId: "t1", output: "오류", isError: true }])?.widget).toMatchObject({ cancelled: "tool call failed" });
        expect(callOf([started, said, call, called, { kind: "turn.interrupted" }])?.widget).toMatchObject({ cancelled: "turn interrupted" });
        expect(callOf([started, said, call, called, { kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "mcp__todo__add_card", input: {} }, { kind: "permission.answered", requestId: "p1", decision: "deny" }, { kind: "tool.returned", toolUseId: "t1", output: "거부", isError: true }])?.widget).toMatchObject({ cancelled: "permission denied" });
    });

    it("화면 상태의 modelContent 는 다음 메시지까지 모델에 보낼 문맥으로 남고, imageIds 는 텍스트에 섞지 않고 문맥의 그림 번호로 둔다. 사람이 말하면 비운다", () =>
    {
        const saved: SessionEvent = { kind: "app.state", toolUseId: "t1", state: { modelContent: "「우유 사기」를 선택했어요", privateContent: { tab: 2 }, imageIds: ["file_1", 3] } };
        const view = fold([started, said, call, called, widget, saved]);

        expect(view.appContext).toEqual([{ appId: "todo", toolUseId: "t1", source: "state", text: "「우유 사기」를 선택했어요", images: ["file_1"] }]);
        expect(fold([started, said, call, called, widget, saved, { kind: "user.said", text: "다음" }]).appContext).toEqual([]);
    });

    it("privateContent 는 화면에만 남고 모델에 보낼 문맥에 들지 않으며, modelContent 없이 imageIds 만 있어도 그림은 문맥으로 남는다", () =>
    {
        const view = fold([started, said, called, widget, { kind: "app.state", toolUseId: "t1", state: { privateContent: { secret: "화면만" }, imageIds: ["file_2"] } }]);

        expect(view.appContext).toEqual([{ appId: "todo", toolUseId: "t1", source: "state", text: "", images: ["file_2"] }]);
        expect(JSON.stringify(view.appContext)).not.toContain("화면만");
    });

    it("modelContent 가 문자열이 아니면 JSON 으로 적고, modelContent 가 없는 화면 상태는 모델에 보내지 않는다", () =>
    {
        expect(fold([started, said, called, widget, { kind: "app.state", toolUseId: "t1", state: { modelContent: { selected: "c1" } } }]).appContext).toEqual([{ appId: "todo", toolUseId: "t1", source: "state", text: "{\"selected\":\"c1\"}" }]);
        expect(fold([started, said, called, widget, { kind: "app.state", toolUseId: "t1", state: { cards: [] } }]).appContext).toEqual([]);
    });

    it("화면 상태의 문맥과 ui/update-model-context 의 문맥은 같은 화면에서도 따로 남는다", () =>
    {
        const view = fold([
            started,
            said,
            called,
            widget,
            { kind: "app.context", appId: "todo", toolUseId: "t1", text: "끝낸 카드가 있어요" },
            { kind: "app.state", toolUseId: "t1", state: { modelContent: "선택했어요" } },
        ]);

        expect(view.appContext.map((context) => context.source ?? "context")).toEqual(["context", "state"]);
    });
});
