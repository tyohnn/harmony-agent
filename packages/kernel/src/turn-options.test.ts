import { describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { turnOptionsFor } from "./turn-options";

/**
 * 차례가 돌 고를 것(모델 · 노력 · 권한 방식). 깨운 차례는 그 세션이 이미 쓰던 것을 그대로 이어 쓴다(사람의 결정).
 */
const lead = { ...blankConfig("팀장", "claude-sonnet-5"), model: { id: "claude-sonnet-5", effort: "low" } };
const chosen = { model: "opus-5.5", effort: "high", mode: "default" };
const minji = { userId: "u-minji", name: "민지" };

const said = (options?: typeof chosen): SessionEvent => ({ kind: "user.said", text: "정리해 줘", ...(options === undefined ? {} : { options }) });

describe("깨운 차례의 고를 것", () =>
{
    it("깨운 차례는 그 세션의 지난 차례와 같은 모델 · 노력 · 권한 방식으로 돈다", () =>
    {
        const events = [said(chosen), said()];

        expect(turnOptionsFor(events, {}, lead)).toEqual(chosen);
    });

    it("에이전트가 전한 말로 깨운 차례도 보낸 차례가 아니라 그 세션의 지난 차례의 고를 것으로 돈다", () =>
    {
        expect(turnOptionsFor([said(chosen)], { options: { model: "haiku-5.5" } }, lead)).toEqual(chosen);
    });

    it("처음 여는 채널 세션은 코디네이터 배포의 기본값으로 돈다. 전한 말로 처음 열면 실려 온 고를 것이 먼저다", () =>
    {
        expect(turnOptionsFor([], {}, lead)).toEqual({ model: "sonnet-5", effort: "low" });
        expect(turnOptionsFor([], { options: { model: "haiku-5.5" } }, lead)).toEqual({ model: "haiku-5.5" });
    });

    it("사람이 보낸 말은 사람이 고른 것으로 돌고, 고르지 않았으면 지난 차례를 잇는다", () =>
    {
        expect(turnOptionsFor([said(chosen)], { by: minji, options: { model: "haiku-5.5" } }, lead)).toEqual({ model: "haiku-5.5" });
        expect(turnOptionsFor([said(chosen)], { inbound: { threadId: "m1", person: minji } }, lead)).toEqual(chosen);
    });

    it("배포 없는 세션이 처음 깨면 고를 것이 없어 커널의 기본값으로 돈다", () =>
    {
        expect(turnOptionsFor([], {}, undefined)).toBeUndefined();
    });

    it("정의의 모델은 SDK 의 이름이라 입력칸 목록의 열쇠로 옮기고, 목록에 없는 이름이면 모델을 비워 커널의 기본 모델로 돈다", () =>
    {
        expect(turnOptionsFor([], {}, blankConfig("기본"))).toEqual({ model: "opus-5.5" });
        expect(turnOptionsFor([], {}, { ...lead, model: { id: "claude-unknown-9" } })).toBeUndefined();
    });
});
