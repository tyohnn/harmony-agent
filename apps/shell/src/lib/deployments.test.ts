import { describe, expect, it } from "vitest";

import { archiveRefusal } from "./deployments";

describe("코디네이터인 배포의 보관", () =>
{
    it("맡은 팀과 프로젝트를 이름과 역할로 알리고, 먼저 다른 에이전트로 코디네이터를 바꾸라고 안내한다", () =>
    {
        expect(archiveRefusal([{ scope: { kind: "team", teamId: "t1" }, name: "마케팅" }])).toBe("이 배포는 「마케팅」 팀 코디네이터예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.");
        expect(archiveRefusal([{ scope: { kind: "team", teamId: "t1" }, name: "마케팅" }, { scope: { kind: "project", projectId: "p1" }, name: "가을 캠페인" }]))
            .toBe("이 배포는 「마케팅」 팀 코디네이터 · 「가을 캠페인」 코디네이터예요. 먼저 다른 에이전트로 코디네이터를 바꿔 주세요.");
    });
});
