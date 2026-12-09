import { describe, expect, it } from "vitest";

import { missingApps, missingAppsNote, shareMenu, shareToast, type OwnListing } from "./agentShare";

describe("에이전트의 조직 공유가 화면에 세우는 것", () =>
{
    it("공유한 적 없거나 거둔 에이전트는 「조직에 공유하기」, 공유 중이면 「공유 끝내기」이고 원본이 더 새것이면 「새 버전 공유하기」가 앞에 선다", () =>
    {
        const labels = (version: number, listing?: Omit<OwnListing, "id">): ReadonlyArray<string> =>
            shareMenu({ version }, listing === undefined ? undefined : { id: "l-1", ...listing }).map((item) => item.label);

        expect(labels(1)).toEqual(["조직에 공유하기"]);
        expect(labels(2, { version: 1, status: "withdrawn" })).toEqual(["조직에 공유하기"]);
        expect(labels(2, { version: 2, status: "published" })).toEqual(["공유 끝내기"]);
        expect(labels(3, { version: 2, status: "published" })).toEqual(["새 버전 공유하기", "공유 끝내기"]);
        expect(shareMenu({ version: 1, archived: true }, undefined)).toEqual([]);
    });

    it("공유 알림은 무엇을 했는지 말하고, 실패의 제목은 공유와 끝내기로 나뉜다", () =>
    {
        expect(shareToast("share")).toEqual({ done: "조직에 공유했어요", failed: "공유하지 못했어요" });
        expect(shareToast("republish")).toEqual({ done: "새 버전을 공유했어요", failed: "공유하지 못했어요" });
        expect(shareToast("withdraw")).toEqual({ done: "공유를 끝냈어요", failed: "공유를 끝내지 못했어요" });
    });

    it("고용 화면은 이 에이전트가 쓰는 앱 가운데 내게 없는 앱만 따로 모은다", () =>
    {
        expect(missingApps([{ id: "a", name: "A", added: true }, { id: "b", name: "B", added: false }]).map((app) => app.id)).toEqual(["b"]);
    });

    it("내게 없는 앱의 안내는 마지막 앱 이름의 끝소리로 을 · 를을 고른다", () =>
    {
        expect(missingAppsNote([{ name: "노션" }])).toBe("노션을 추가하면 이 에이전트가 쓸 수 있어요.");
        expect(missingAppsNote([{ name: "노션" }, { name: "할 일 카드" }])).toBe("노션, 할 일 카드를 추가하면 이 에이전트가 쓸 수 있어요.");
    });
});
