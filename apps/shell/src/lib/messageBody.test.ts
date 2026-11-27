import { describe, expect, it } from "vitest";

import { readMessage, toOutgoing } from "./messageBody";

const request = (body: unknown): Request => new Request("http://localhost/api/sessions", { method: "POST", body: JSON.stringify(body) });

describe("창이 받는 말", () =>
{
    it("사람이 보낸 말에 워크플로 · 트리거 · 전한 말의 출처를 실어도 커널로 넘기지 않는다(사람 없는 턴을 지어내지 못한다)", async () =>
    {
        const body = await readMessage(request({ text: "안녕", workflow: { runId: "남의 실행", index: 0 }, trigger: { id: "t" }, relay: { from: "x" } }));

        expect(body).toBeDefined();
        const outgoing = body === undefined ? undefined : toOutgoing(body);
        expect(outgoing).toEqual({ text: "안녕" });
    });
});
