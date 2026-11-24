import { expect, it } from "vitest";

import type { RecordingHeader } from "@os-playground/session";

import { coordinatorIn, projectIn } from "./contract-fixtures";
import type { Store } from "./store";
import type { Actor } from "./roster";

/**
 * DB 계약 가운데 세션을 잇는 예약(`session_wake`, 2026-11-06). 채널의 계획(`plan_item`)의 계약은 2026-11-23 에 계획과 함께 걷었고, 표는 2026-11-24 에 지웠다. `storeContract` 가 같은 묶음 안에서 호출한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-06T03:${String(minute).padStart(2, "0")}:00.000Z`;

const header = (prompt: string): RecordingHeader => ({ kind: "header", version: 1, prompt, model: "claude-opus-5-5", recordedAt: at(0), sdkVersion: "0.3.318", mode: "replay" });

export const agendaContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    const person = async (store: Store, tenantId: string): Promise<Actor> => ({ type: "user", userId: (await store.ensureMember(tenantId, { userId: id(), role: "member", name: "나" })).userId });

    it("세션의 예약은 그 테넌트의 세션에만 서고, 때가 온 것만 실행할 것으로 나오며, 같은 때를 두 번 넘기지 않는다. 되풀이는 다음 때로 옮긴다", async () =>
    {
        const store = await ready();
        const lead = await coordinatorIn(store, a, "팀장");
        const session = await store.createSession({ id: id(), tenantId: a, header: header("매일 정리해 줘"), createdAt: at(0), instanceId: lead.instanceId });
        const once = await store.scheduleSessionWake(a, { id: id(), sessionId: session.id, instanceId: lead.instanceId, prompt: "다시 봐 줘", at: at(10), createdAt: at(0) });
        const daily = await store.scheduleSessionWake(a, { id: id(), sessionId: session.id, instanceId: lead.instanceId, prompt: "정리해 줘", at: at(5), schedule: { expression: "5 3 * * *", timezone: "UTC" }, expiresAt: "2026-11-13T03:00:00.000Z", createdAt: at(0) });

        expect(once).toMatchObject({ tenantId: a, sessionId: session.id, status: "pending", fired: 0, at: at(10) });
        expect(daily).toMatchObject({ schedule: { expression: "5 3 * * *", timezone: "UTC" }, expiresAt: "2026-11-13T03:00:00.000Z" });
        expect(await store.scheduleSessionWake(b, { id: id(), sessionId: session.id, instanceId: lead.instanceId, prompt: "남의 세션", at: at(1), createdAt: at(0) })).toBeUndefined();
        expect((await store.dueSessionWakes(a, at(6))).map((wake) => wake.id)).toEqual([daily?.id]);
        expect(await store.dueSessionWakes(b, at(30))).toEqual([]);

        const moved = await store.advanceSessionWake(a, daily?.id ?? "", { from: at(5), next: "2026-11-07T03:05:00.000Z", status: "fired", now: at(6) });

        expect(moved).toMatchObject({ status: "pending", at: "2026-11-07T03:05:00.000Z", fired: 1 });
        expect(await store.advanceSessionWake(a, daily?.id ?? "", { from: at(5), next: "2026-11-07T03:05:00.000Z", status: "fired", now: at(6) })).toBeUndefined();

        const fired = await store.advanceSessionWake(a, once?.id ?? "", { from: at(10), status: "fired", now: at(11) });

        expect(fired).toMatchObject({ status: "fired", fired: 1, settledAt: at(11) });
        expect((await store.listSessionWakes(a, { sessionId: session.id, status: "pending" })).map((wake) => wake.id)).toEqual([daily?.id]);
        expect(await store.cancelSessionWake(a, id(), daily?.id ?? "", at(12))).toBeUndefined();
        expect(await store.cancelSessionWake(a, session.id, daily?.id ?? "", at(12))).toMatchObject({ status: "cancelled", settledAt: at(12) });
        expect(await store.cancelSessionWake(a, session.id, daily?.id ?? "", at(13))).toBeUndefined();
        expect(await store.listSessionWakes(b)).toEqual([]);

        // 남의 조직의 고용한 에이전트로는 걸 수 없고, 세션을 삭제하면 그 세션의 예약도 함께 사라진다
        const outsider = await coordinatorIn(store, b, "남의 배포");

        expect(await store.scheduleSessionWake(a, { id: id(), sessionId: session.id, instanceId: outsider.instanceId, prompt: "남의 배포", at: at(1), createdAt: at(0) })).toBeUndefined();

        const doomed = await store.createSession({ id: id(), tenantId: a, header: header("곧 삭제할 세션"), createdAt: at(0), instanceId: lead.instanceId });

        await store.scheduleSessionWake(a, { id: id(), sessionId: doomed.id, instanceId: lead.instanceId, prompt: "남을 예약", at: at(20), createdAt: at(0) });
        expect(await store.deleteSession(a, doomed.id)).toBe(true);
        expect(await store.listSessionWakes(a, { sessionId: doomed.id })).toEqual([]);
    });
};
