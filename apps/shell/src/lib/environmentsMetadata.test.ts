import { describe, expect, it } from "vitest";

import { hasMetadataIssues, hostingLabel, metadataOf, metadataRowIssues } from "./environmentsMetadata";

describe("환경 양식의 메타데이터 줄", () =>
{
    it("열쇠가 빈 줄 · 겹친 열쇠 · 모양이 틀린 열쇠 · 긴 값을 줄마다 문구로 알리고, 줄에 고칠 곳이 둘이면 열쇠 것만 보인다", () =>
    {
        const issues = metadataRowIssues([
            { key: "", value: "x" },
            { key: "team", value: "a" },
            { key: " Team ", value: "b" },
            { key: "팀", value: "c" },
            { key: "ok", value: "가".repeat(513) },
        ]);

        expect([...issues.rows.entries()]).toEqual([
            [0, "열쇠를 적어 주세요."],
            [2, "같은 열쇠를 두 번 적었어요."],
            [3, "열쇠는 영문과 숫자로 시작하고 영문 · 숫자 · _ . : - 만 써서 64자까지 적어 주세요."],
            [4, "값은 512자까지 적을 수 있어요."],
        ]);
        expect(issues.total).toBeUndefined();
        expect(hasMetadataIssues(issues)).toBe(true);
    });

    it("줄이 없거나 모두 맞으면 고칠 곳이 없고, 17줄이면 줄 수의 한도를 알린다", () =>
    {
        expect(hasMetadataIssues(metadataRowIssues([]))).toBe(false);
        expect(hasMetadataIssues(metadataRowIssues([{ key: "team", value: "" }]))).toBe(false);

        const many = metadataRowIssues(Array.from({ length: 17 }, (_, index) => ({ key: `k${index}`, value: "v" })));

        expect(many.total).toBe("메타데이터는 16개까지 적을 수 있어요.");
        expect(many.rows.size).toBe(0);
    });

    it("열쇠 앞뒤의 빈칸은 걷고 값은 그대로 두며, 호스팅은 말로 적는다", () =>
    {
        expect(metadataOf([{ key: " team ", value: " ops " }])).toEqual({ team: " ops " });
        expect(hostingLabel("cloud")).toBe("클라우드");
        expect(hostingLabel("self_hosted")).toBe("직접 호스팅");
    });
});
