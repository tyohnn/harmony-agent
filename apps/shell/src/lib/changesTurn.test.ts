import { describe, expect, it } from "vitest";

import type { Turn } from "@os-playground/session";

import { changesTurnOf } from "./changesTurn";

const changes = (id: string): Turn => ({ kind: "changes", id, files: [{ path: `${id}.md`, added: 1, removed: 0 }], patch: "" });
const turns: ReadonlyArray<Turn> = [changes("changes:1"), { kind: "said", id: "s", text: "다시", attachments: [], excerpts: [] }, changes("changes:3")];

describe("「변경 사항」 사이드 패널이 보일 차례", () =>
{
    it("누른 「바뀐 파일」 카드의 차례를 보인다. 지난 차례의 카드를 눌러도 마지막 차례가 열리지 않는다", () =>
    {
        expect(changesTurnOf(turns, "changes:1")?.id).toBe("changes:1");
    });

    it("선택한 차례가 없으면(머리의 단추) 마지막 차례를 보인다", () =>
    {
        expect(changesTurnOf(turns, null)?.id).toBe("changes:3");
        expect(changesTurnOf(turns, "changes:9")?.id).toBe("changes:3");
    });

    it("바뀐 파일이 한 번도 없었으면 아무 차례도 고르지 않는다", () =>
    {
        expect(changesTurnOf([], null)).toBeUndefined();
    });
});
