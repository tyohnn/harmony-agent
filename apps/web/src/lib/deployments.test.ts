import { describe, expect, it } from "vitest";

import { archiveRefusal } from "./deployments";

describe("코디네이터인 고용한 에이전트의 보관", () =>
{
    it("맡은 프로젝트를 이름과 역할로 알리고, 먼저 다른 에이전트로 코디네이터를 바꾸라고 안내한다", () =>
    {
        expect(archiveRefusal([{ scope: { kind: "project", projectId: "p1" }, name: "가을 캠페인" }])).toBe("이 고용한 에이전트는 「가을 캠페인」 코디네이터예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.");
        expect(archiveRefusal([{ scope: { kind: "project", projectId: "p1" }, name: "가을 캠페인" }, { scope: { kind: "project", projectId: "p2" }, name: "봄 캠페인" }]))
            .toBe("이 고용한 에이전트는 「가을 캠페인」 코디네이터 · 「봄 캠페인」 코디네이터예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.");
    });

    it("볼 수 없는 채널은 이름 없이 수로만 알린다", () =>
    {
        expect(archiveRefusal([{ scope: { kind: "project", projectId: "p1" }, name: "가을 캠페인" }], 2)).toBe("이 고용한 에이전트는 「가을 캠페인」 코디네이터 · 볼 수 없는 채널 2곳의 코디네이터예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.");
        expect(archiveRefusal([], 1)).toBe("이 고용한 에이전트는 볼 수 없는 채널 1곳의 코디네이터예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.");
    });
});
