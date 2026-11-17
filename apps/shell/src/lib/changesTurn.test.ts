import { describe, expect, it } from "vitest";

import type { Turn } from "@os-playground/session";

import { changesTurnOf } from "./changesTurn";

const changes = (id: string): Turn => ({ kind: "changes", id, files: [{ path: `${id}.md`, added: 1, removed: 0 }], patch: "" });
const turns: ReadonlyArray<Turn> = [changes("changes:1"), { kind: "said", id: "s", text: "다시", attachments: [], excerpts: [] }, changes("changes:3")];

describe("「변경 사항」 사이드 패널이 보일 턴", () =>
{
    it("누른 「바뀐 파일」 카드의 턴을 보인다. 지난 턴의 카드를 눌러도 마지막 턴이 열리지 않는다", () =>
    {
        expect(changesTurnOf(turns, "changes:1")?.id).toBe("changes:1");
    });

    it("선택한 턴이 없으면(헤더의 버튼) 마지막 턴을 보인다", () =>
    {
        expect(changesTurnOf(turns, null)?.id).toBe("changes:3");
        expect(changesTurnOf(turns, "changes:9")?.id).toBe("changes:3");
    });

    it("바뀐 파일이 한 번도 없었으면 아무 턴도 선택하지 않는다", () =>
    {
        expect(changesTurnOf([], null)).toBeUndefined();
    });
});
