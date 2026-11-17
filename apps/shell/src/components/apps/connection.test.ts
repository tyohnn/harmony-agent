import { describe, expect, it } from "vitest";

import { callbackResult, connectionCopy, keyAction, returnPath, showsLogin } from "./connection";

describe("앱의 연결 상태", () =>
{
    it("지켜지지 않는 앱에는 아무것도 세우지 않는다", () =>
    {
        expect(connectionCopy({ state: "not-connected", protected: false })).toBeUndefined();
    });

    it("연결하지 않은 앱은 「연결 안 됨」과 「연결하기」, 연결한 앱은 「연결됨」과 「연결 끊기」다", () =>
    {
        expect(connectionCopy({ state: "not-connected", protected: true })).toEqual({ badge: "연결 안 됨", tone: "outline", action: "connect", actionLabel: "연결하기" });
        expect(connectionCopy({ state: "connected", protected: true })).toEqual({ badge: "연결됨", tone: "secondary", action: "disconnect", actionLabel: "연결 끊기" });
    });

    it("다시 연결해야 하면 「로그인 만료」 배지와 그 이유 한 줄, 「다시 연결」 단추를 둔다", () =>
    {
        expect(connectionCopy({ state: "needs-reconnect", protected: true, reason: "expired" })).toMatchObject({ badge: "로그인 만료", note: "연결이 만료됐어요. 다시 연결하면 다시 인증해요.", action: "reconnect", actionLabel: "다시 연결" });
        expect(connectionCopy({ state: "needs-reconnect", protected: true })).toMatchObject({ note: "연결이 끊겼어요." });
    });

    it("범위가 모자란 연결은 연결됨 그대로 한 줄과 「권한 더 받기」를 세우고, 맺고 끊을 수 없는 사람에게는 한 줄만 세운다", () =>
    {
        expect(connectionCopy({ state: "connected", protected: true, missingScope: "cards.write", account: { label: "김하나" } })).toEqual({
            badge: "연결됨",
            tone: "secondary",
            note: "권한이 더 있어야 쓸 수 있는 기능이 있어요.",
            action: "disconnect",
            actionLabel: "연결 끊기",
            stepUpLabel: "권한 더 받기",
        });
        expect(connectionCopy({ state: "connected", protected: true, missingScope: "cards.write", manageable: false })).toEqual({ badge: "연결됨", tone: "secondary", note: "권한이 더 있어야 쓸 수 있는 기능이 있어요." });
    });

    it("콜백에서 실패하고 돌아오면 그 이유를 한 줄로 세운다", () =>
    {
        expect(connectionCopy({ state: "not-connected", protected: true }, "denied")).toMatchObject({ note: "연결을 거절했어요." });
        expect(connectionCopy({ state: "not-connected", protected: true }, "issuer")).toMatchObject({ note: "연결하지 못했어요. 다시 해 주세요." });
        expect(connectionCopy({ state: "not-connected", protected: true }, "connected")).not.toHaveProperty("note");
    });

    it("주소의 app-connect 는 그 앱의 것만 읽고, 돌아올 곳에서는 지난 결과를 뺀다", () =>
    {
        expect(callbackResult("?app-connect=sample-todo:connected", "sample-todo")).toBe("connected");
        expect(callbackResult("?app-connect=other:denied", "sample-todo")).toBeUndefined();
        expect(returnPath("/apps", "?app-connect=sample-todo:denied&tab=1")).toBe("/apps?tab=1");
        expect(returnPath("/sessions/abc", "?app-connect=sample-todo:connected")).toBe("/sessions/abc");
    });

    it("연결됨이면 앱의 openai/profile 이 알려 준 계정의 이름을 한 줄로 세우고, 연결되지 않았으면 계정을 세우지 않는다", () =>
    {
        expect(connectionCopy({ state: "connected", protected: true, account: { label: "김하나" } })).toMatchObject({ badge: "연결됨", note: "김하나 계정" });
        expect(connectionCopy({ state: "not-connected", protected: true, account: { label: "김하나" } })).not.toHaveProperty("note");
    });

    it("맺고 끊을 수 없는 사람에게는 상태만 세우고 단추를 두지 않는다", () =>
    {
        expect(connectionCopy({ state: "connected", protected: true, manageable: false })).toEqual({ badge: "연결됨", tone: "secondary" });
        expect(connectionCopy({ state: "not-connected", protected: true, manageable: false })).toEqual({ badge: "연결 안 됨", tone: "outline" });
        expect(connectionCopy({ state: "not-connected", protected: true }, "forbidden")).toMatchObject({ note: "이 연결은 맺을 수 없어요." });
    });
});

describe("키를 받는 앱(7c-1)", () =>
{
    it("키만 받는 앱은 로그인 단추 없이 키 넣기만 세우고, 연결한 뒤에는 끊기와 키 바꾸기를 세운다", () =>
    {
        expect(showsLogin({ state: "not-connected", protected: true, methods: ["api_key"] })).toBe(false);
        expect(keyAction({ state: "not-connected", protected: true, methods: ["api_key"] })).toBe("API 키 넣기");
        expect(showsLogin({ state: "connected", protected: true, method: "api_key", methods: ["api_key"] })).toBe(true);
        expect(keyAction({ state: "connected", protected: true, method: "api_key", methods: ["api_key"] })).toBe("API 키 바꾸기");
    });

    it("로그인도 키도 받는 앱은 둘 다 세우고, 로그인으로 연결했으면 키 단추를 세우지 않는다", () =>
    {
        expect(showsLogin({ state: "not-connected", protected: true, methods: ["oauth", "api_key"] })).toBe(true);
        expect(keyAction({ state: "not-connected", protected: true, methods: ["oauth", "api_key"] })).toBe("API 키 넣기");
        expect(keyAction({ state: "connected", protected: true, methods: ["oauth", "api_key"] })).toBeUndefined();
    });

    it("방식을 모르는 옛 답은 로그인 하나로 본다", () =>
    {
        expect(showsLogin({ state: "not-connected", protected: true })).toBe(true);
        expect(keyAction({ state: "not-connected", protected: true })).toBeUndefined();
    });
});
