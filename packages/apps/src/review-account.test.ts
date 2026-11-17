import { describe, expect, it } from "vitest";

import { accountMissing, accountText, accountView, mergeAccount, readReviewAccount } from "./review-account";

const EMAIL = "review@os-playground.example";

describe("리뷰 계정", () =>
{
    it("아이디 · 비밀번호 방식은 빈칸을 제거해 읽고, 로그인 주소는 https 이고 2000자까지다", () =>
    {
        expect(readReviewAccount({ method: "password", loginUrl: " https://app.example.com/review-login ", tenant: "", username: " reviewer@example.com ", password: " 비밀 1 " }, EMAIL)).toEqual({
            ok: true,
            value: { method: "password", loginUrl: "https://app.example.com/review-login", username: "reviewer@example.com", password: " 비밀 1 " },
        });
        expect(readReviewAccount({ method: "password", loginUrl: "http://app.example.com" }, EMAIL)).toEqual({ ok: false, reason: "로그인 주소는 https:// 로 시작해 주세요." });
        expect(readReviewAccount("x", EMAIL)).toMatchObject({ ok: false });
        expect(readReviewAccount({ method: "password", loginUrl: `https://x.example.com/${"a".repeat(2000)}` }, EMAIL)).toEqual({ ok: false, reason: "로그인 주소는 2000자까지 적을 수 있어요." });
    });

    it("워크스페이스 · 로그인 순서는 선택할 수 있고, 로그인 순서는 2000자까지다", () =>
    {
        expect(readReviewAccount({ method: "password", steps: "가".repeat(2001) }, EMAIL)).toEqual({ ok: false, reason: "로그인 순서는 2000자까지 적을 수 있어요." });
        expect(readReviewAccount({ method: "password", steps: "1. 로그인\n2. 연결" }, EMAIL)).toMatchObject({ ok: true, value: { steps: "1. 로그인\n2. 연결" } });
    });

    it("메일 방식은 심사용 메일이 정해져 있을 때만 선택할 수 있다", () =>
    {
        expect(readReviewAccount({ method: "email", invited: true, username: "버림" }, EMAIL)).toEqual({ ok: true, value: { method: "email", invited: true } });
        expect(readReviewAccount({ method: "email", invited: true }, undefined)).toMatchObject({ ok: false });
    });

    it("리뷰 계정을 비우면 빠진 것이다. 아이디 · 비밀번호 방식은 로그인 주소 · 아이디 · 비밀번호가, 메일 방식은 초대 확인이 있어야 한다", () =>
    {
        expect(accountMissing(undefined)).toBe("리뷰 계정을 적어 주세요.");
        expect(accountMissing({ method: "password", username: "a" })).toBe("리뷰 계정에 빈 칸이 있어요: 로그인 주소 · 비밀번호");
        expect(accountMissing({ method: "password", loginUrl: "https://x", username: "a", hasPassword: true })).toBeUndefined();
        expect(accountMissing({ method: "email" })).toBe("심사용 메일을 데모 워크스페이스에 초대해 주세요.");
        expect(accountMissing({ method: "email", invited: true })).toBeUndefined();
    });

    it("비밀번호를 비워 저장하면 앞서 봉인한 비밀번호를 그대로 둔다. 방식이 바뀌면 잇지 않는다", () =>
    {
        const previous = { method: "password" as const, loginUrl: "https://x", username: "a", password: "old" };

        expect(mergeAccount({ method: "password", loginUrl: "https://y", username: "b" }, previous)).toEqual({ method: "password", loginUrl: "https://y", username: "b", password: "old" });
        expect(mergeAccount({ method: "password", username: "b", password: "new" }, previous).password).toBe("new");
        expect(mergeAccount({ method: "email", invited: true }, previous)).toEqual({ method: "email", invited: true });
    });

    it("화면에 다시 내보낼 때는 비밀번호를 빼고 저장됐는지만 담는다", () =>
    {
        expect(accountView({ method: "password", username: "a", password: "비밀" })).toEqual({ method: "password", username: "a", hasPassword: true });
    });

    it("심사자가 읽는 텍스트는 방식마다 한 덩어리다", () =>
    {
        expect(accountText({ method: "password", loginUrl: "https://x", username: "a", password: "b", steps: "1. 들어가기" }, EMAIL)).toBe("로그인 주소: https://x\n아이디: a\n비밀번호: b\n로그인 순서:\n1. 들어가기");
        expect(accountText({ method: "email", invited: true }, EMAIL)).toContain(EMAIL);
    });
});
