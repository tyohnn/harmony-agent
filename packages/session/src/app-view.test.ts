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

    it("화면 상태의 modelContent 는 다음 메시지까지 모델에 보낼 문맥으로 남고, imageIds 는 글에 섞지 않고 문맥의 그림 번호로 둔다. 사람이 말하면 비운다", () =>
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

    it("modelContent 가 글이 아니면 JSON 으로 적고, modelContent 가 없는 화면 상태는 모델에 보내지 않는다", () =>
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

describe("앱의 화면", () =>
{
    const addCall: SessionEvent = { kind: "tool.called", toolUseId: "t9", name: "mcp__sample-todo__add_card", input: { title: "우유 사기" } };
    const board: SessionEvent = {
        kind: "app.widget",
        appId: "sample-todo",
        toolUseId: "t9",
        tool: "add_card",
        resourceUri: "ui://sample-todo/board.html",
        flavor: "mcp-app",
        input: { title: "우유 사기" },
        result: { structuredContent: { cards: [] } },
    };
    const boardCallOf = (events: ReadonlyArray<SessionEvent>) => fold(events).turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : [])).find((found) => found.id === "t9");

    it("앱의 화면 이벤트는 그 도구 호출에 화면을 붙이고 대화의 줄을 늘리지 않는다. 도구가 답하기 전에 와도 붙는다", () =>
    {
        const early = fold([started, said, addCall, board, { kind: "tool.returned", toolUseId: "t9", output: "만들었어요", isError: false }]);

        expect(early.turns.map((turn) => turn.kind)).toEqual(["said", "calls"]);
        expect(boardCallOf([started, said, addCall, board])?.widget).toMatchObject({ appId: "sample-todo", resourceUri: "ui://sample-todo/board.html", flavor: "mcp-app" });
        expect(early.turns.flatMap((turn) => (turn.kind === "calls" ? turn.calls : []))[0]).toMatchObject({ status: "succeeded", widget: { tool: "add_card" } });
    });

    it("화면이 저장한 상태는 그 화면에 붙고 마지막 것이 남으며, 화면이 없는 호출에는 붙지 않는다", () =>
    {
        expect(boardCallOf([started, said, addCall, board, { kind: "app.state", toolUseId: "t9", state: { done: ["c1"] } }, { kind: "app.state", toolUseId: "t9", state: { done: ["c1", "c2"] } }])?.widget?.state).toEqual({ done: ["c1", "c2"] });
        expect(boardCallOf([started, said, addCall, { kind: "app.state", toolUseId: "t9", state: { done: [] } }])?.widget).toBeUndefined();
    });

    it("화면이 붙인 문맥은 화면마다 마지막 것만 남고, 빈 글이면 삭제하고, 사람이 다음 메시지를 보내면 비운다", () =>
    {
        const context = (text: string): SessionEvent => ({ kind: "app.context", appId: "sample-todo", toolUseId: "t9", text });

        expect(fold([started, said, addCall, board, context("우유 사기를 선택했어요"), context("빵 사기를 선택했어요")]).appContext).toEqual([{ appId: "sample-todo", toolUseId: "t9", text: "빵 사기를 선택했어요" }]);
        expect(fold([started, said, addCall, board, context("우유 사기를 선택했어요"), context("")]).appContext).toEqual([]);
        expect(fold([started, said, addCall, board, context("우유 사기를 선택했어요"), { kind: "user.said", text: "다음은?" }]).appContext).toEqual([]);
    });
});
