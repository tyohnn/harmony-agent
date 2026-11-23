import { describe, expect, it } from "vitest";

import { missingApps, shareMenu, shareToast } from "./agentShare";

describe("에이전트의 조직 공유가 화면에 세우는 것", () =>
{
    it("공유한 적 없거나 거둔 에이전트는 「조직에 공유」, 공유 중이면 「공유 거두기」이고 원본이 더 새것이면 「새 버전 공유」가 앞에 선다", () =>
    {
        const labels = (version: number, listing?: { readonly version: number; readonly status: string }): ReadonlyArray<string> =>
            shareMenu({ version }, listing === undefined ? undefined : { id: "l-1", ...listing }).map((item) => item.label);

        expect(labels(1)).toEqual(["조직에 공유"]);
        expect(labels(2, { version: 1, status: "withdrawn" })).toEqual(["조직에 공유"]);
        expect(labels(2, { version: 2, status: "published" })).toEqual(["공유 거두기"]);
        expect(labels(3, { version: 2, status: "published" })).toEqual(["새 버전 공유", "공유 거두기"]);
        expect(shareMenu({ version: 1, archived: true }, undefined)).toEqual([]);
    });

    it("공유 알림은 무엇을 했는지와 버전을 말한다", () =>
    {
        expect(shareToast("share", 1)).toBe("조직에 공유했어요(v1)");
        expect(shareToast("republish", 3)).toBe("새 버전을 공유했어요(v3)");
        expect(shareToast("withdraw", 3)).toBe("공유를 거뒀어요");
    });

    it("고용 화면은 이 에이전트가 쓰는 앱 가운데 내게 없는 앱만 따로 모은다", () =>
    {
        expect(missingApps([{ id: "a", name: "A", added: true }, { id: "b", name: "B", added: false }]).map((app) => app.id)).toEqual(["b"]);
    });
});
