import { describe, expect, it } from "vitest";

import { HOOK_EVENTS } from "@anthropic-ai/claude-agent-sdk";

import { OBSERVED, REPLACING } from "./real";

describe("듣는 훅", () =>
{
    it("SDK 가 아는 훅 중에서 빠진 것은 기본 동작을 대신하는 둘뿐이다", () =>
    {
        const missing = HOOK_EVENTS.filter((name) => !OBSERVED.includes(name));

        expect(missing).toEqual([...REPLACING]);
        expect([...REPLACING].sort()).toEqual(["WorktreeCreate", "WorktreeRemove"]);
    });

    it("승인과 되묻기의 훅도 듣는다. 빈 답이면 결정을 내리지 않는다", () =>
    {
        expect(OBSERVED).toEqual(expect.arrayContaining(["PermissionRequest", "Elicitation", "ElicitationResult", "Setup"]));
    });
});
