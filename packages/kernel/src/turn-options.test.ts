import { describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { turnOptionsFor } from "./turn-options";

/**
 * 턴이 실행될 선택할 것(모델 · 노력 · 권한 방식). 실행한 턴은 그 세션이 이미 쓰던 것을 그대로 이어 쓴다(사람의 결정).
 */
const lead = { ...blankConfig("팀장", "claude-sonnet-5"), model: { id: "claude-sonnet-5", effort: "low" } };
const chosen = { model: "opus-5.5", effort: "high", mode: "default" };
const minji = { userId: "u-minji", name: "민지" };

const said = (options?: typeof chosen): SessionEvent => ({ kind: "user.said", text: "정리해 줘", ...(options === undefined ? {} : { options }) });

describe("실행한 턴의 선택할 것", () =>
{
    it("실행한 턴은 그 세션의 지난 턴과 같은 모델 · 노력 · 권한 방식으로 실행된다", () =>
    {
        const events = [said(chosen), said()];

        expect(turnOptionsFor(events, {}, lead)).toEqual(chosen);
    });

    it("에이전트가 전한 말로 실행한 턴도 보낸 턴이 아니라 그 세션의 지난 턴의 선택할 것으로 실행된다", () =>
    {
        expect(turnOptionsFor([said(chosen)], { options: { model: "haiku-5.5" } }, lead)).toEqual(chosen);
    });

    it("처음 여는 채널 세션은 코디네이터 에이전트의 기본값으로 실행된다. 전한 말로 처음 열면 실려 온 선택할 것이 먼저다", () =>
    {
        expect(turnOptionsFor([], {}, lead)).toEqual({ model: "sonnet-5", effort: "low" });
        expect(turnOptionsFor([], { options: { model: "haiku-5.5" } }, lead)).toEqual({ model: "haiku-5.5" });
    });

    it("사람이 보낸 메시지는 사람이 선택한 것으로 실행되고, 선택하지 않았으면 지난 턴을 잇는다", () =>
    {
        expect(turnOptionsFor([said(chosen)], { by: minji, options: { model: "haiku-5.5" } }, lead)).toEqual({ model: "haiku-5.5" });
        expect(turnOptionsFor([said(chosen)], { inbound: { threadId: "m1", person: minji } }, lead)).toEqual(chosen);
    });

    it("고용한 에이전트 없는 세션이 처음 깨면 선택할 것이 없어 커널의 기본값으로 실행된다", () =>
    {
        expect(turnOptionsFor([], {}, undefined)).toBeUndefined();
    });

    it("정의의 모델은 SDK 의 이름이라 입력칸 목록의 키로 옮기고, 목록에 없는 이름이면 모델을 비워 커널의 기본 모델로 실행된다", () =>
    {
        expect(turnOptionsFor([], {}, blankConfig("기본"))).toEqual({ model: "opus-5.5" });
        expect(turnOptionsFor([], {}, { ...lead, model: { id: "claude-unknown-9" } })).toBeUndefined();
    });
});
