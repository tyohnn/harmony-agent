import { describe, expect, it } from "vitest";

import { deadDigest, deadDigestText, digestSince } from "./deadDigest.ts";
import type { Envelope } from "./envelope.ts";

type Row = Pick<Envelope, "kind" | "status" | "lastError" | "settledAt">;

const dead = (kind: string, lastError: string | null, settledAt: string): Row =>
    ({ kind, status: "dead", lastError, settledAt });

describe("죽은 봉투 요약", () =>
{
    it("지난 하루 동안 dead 가 된 봉투를 종류별로 센다", () =>
    {
        const digest = deadDigest([
            dead("billing.invoice_mail", "503", "2026-10-30T01:00:00.000Z"),
            dead("billing.invoice_mail", "503", "2026-10-30T02:00:00.000Z"),
            dead("crm.contract_mail", "422", "2026-10-30T03:00:00.000Z"),
            { kind: "crm.contract_mail", status: "sent", lastError: null, settledAt: "2026-10-30T03:00:00.000Z" },
        ]);

        expect(digest).toEqual({
            total: 3,
            lines: [
                { kind: "billing.invoice_mail", count: 2, lastError: "503" },
                { kind: "crm.contract_mail", count: 1, lastError: "422" },
            ],
        });
    });

    it("dead 가 없는 날은 요약을 보내지 않는다", () =>
    {
        expect(deadDigest([])).toBeNull();
        expect(deadDigest([{ kind: "a.b", status: "skipped", lastError: "x", settledAt: null }])).toBeNull();
    });

    it("요약에 받는 사람의 주소를 싣지 않는다", () =>
    {
        const digest = deadDigest([dead("crm.contract_mail", "invalid to: kim@example.test rejected", "2026-10-30T01:00:00.000Z")]);

        expect(digest?.lines[0]?.lastError).toBe("invalid to: (주소) rejected");
        expect(deadDigestText(digest!)).not.toContain("kim@example.test");
    });

    it("요약에 전화번호와 링크의 토큰을 싣지 않는다", () =>
    {
        const digest = deadDigest([dead("a.b", "to +82 10-1234-5678 via https://files.example.test/x.pdf?token=abc failed", "2026-10-30T01:00:00.000Z")]);

        expect(digest?.lines[0]?.lastError).toBe("to (번호) via https://files.example.test/x.pdf?(가림) failed");
    });

    it("오류 문구의 슬랙 제어 문법은 그대로 나가지 않는다", () =>
    {
        const text = deadDigestText(deadDigest([dead("a.b", "<!channel> & `x`", "2026-10-30T01:00:00.000Z")])!);

        expect(text).toContain("&lt;!channel&gt; &amp; 'x'");
        expect(text).not.toContain("<!channel>");
    });

    it("요약의 종류마다 가장 늦은 오류 한 줄을 붙인다", () =>
    {
        const digest = deadDigest([
            dead("a.b", "나중", "2026-10-30T05:00:00.000Z"),
            dead("a.b", "먼저", "2026-10-30T01:00:00.000Z"),
        ]);

        expect(digest?.lines[0]?.lastError).toBe("나중");
        expect(deadDigestText(digest!)).toBe("*지난 24시간 동안 보내지 못한 알림이 2건 있어요*\n• a.b 2건\n    마지막 오류: `나중`");
    });

    it("부르는 앱이 넘긴 이름으로 종류를 적고, 이름이 없는 종류는 코드의 값 그대로 적는다", () =>
    {
        const digest = deadDigest([
            dead("billing.invoice_mail", null, "2026-10-30T05:00:00.000Z"),
            dead("a.b", null, "2026-10-30T05:00:00.000Z"),
        ]);
        const text = deadDigestText(digest!, { "billing.invoice_mail": "청구서 메일" });

        expect(text).toContain("• 청구서 메일 1건");
        expect(text).toContain("• a.b 1건");
    });

    it("하루 요약은 지금으로부터 24시간 전부터 센다", () =>
    {
        expect(digestSince("2026-10-31T00:00:00.000Z")).toBe("2026-10-30T00:00:00.000Z");
    });

    it("긴 오류는 한 줄로 접고 자른다", () =>
    {
        const digest = deadDigest([dead("a.b", `첫 줄\n${"x".repeat(300)}`, "2026-10-30T01:00:00.000Z")]);

        expect(digest?.lines[0]?.lastError?.length).toBe(161);
        expect(digest?.lines[0]?.lastError).not.toContain("\n");
    });
});
