import type { RecordingHeader } from "@os-playground/session";
import { expect, it } from "vitest";

import type { Principal } from "./identity";
import type { Store } from "./store";
import type { SystemTurnRecord } from "./store-system-turns";

/**
 * 장부 계약 가운데 차례 장부(`os` 창구 2026-11-06 · 대리 창구 2026-11-07). `storeContract` 가 같은 묶음 안에서 부른다.
 *
 * ⚠ 장부는 차례가 그 조직의 세션 아래에 서는지 · 만료가 지나면 없는지 · 호출과 허락을 한 번만 꺼내는지만 지킨다. 어느 호출을 적고 붙들지는 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const header: RecordingHeader = { kind: "header", version: 1, prompt: "메모 남겨 줘", model: "claude-sonnet-5-5", recordedAt: "2026-11-06T22:00:00.000Z", sdkVersion: "0.3.318" };

const NOW = new Date("2026-11-06T23:00:00.000Z");

/**
 * 만료는 먼 앞날에 둔다. Postgres 장부는 차례를 열 때 DB 의 `now()` 로 만료가 지난 차례를 걷으므로, 가까운 날짜를 박아 두면 그 날이 지난 뒤에는
 * 열자마자 걷혀 계약이 실패한다(만료를 2026-11-07 05:00Z 로 두었다가 그 시각에 깨졌다). 만료가 지난 경우는 `now` 를 만료로 주어 잰다.
 */
const EXPIRES_AT = "2099-01-01T00:00:00.000Z";

const person: Principal = { kind: "person", userId: "00000000-0000-4000-8000-000000000101", role: "owner", name: "김지수" };

const opened = async (store: Store, tenantId: string): Promise<string> =>
    (await store.createSession({ id: id(), tenantId, header, createdAt: "2026-11-06T22:00:00.000Z" })).id;

const turnOf = (sessionId: string, extra: Partial<SystemTurnRecord> = {}): SystemTurnRecord =>
    ({ turnId: id(), sessionId, instanceId: id(), tools: ["drive.read", "drive.write"], principal: person, expiresAt: EXPIRES_AT, ...extra });

export const systemTurnContract = (ready: () => Promise<Store>, A: string, B: string): void =>
{
    it("두 조직: SystemTurnStore.openSystemTurn · SystemTurnStore.getSystemTurn · SystemTurnStore.closeSystemTurn 는 차례가 그 조직의 세션 아래에만 서고, 다른 조직 · 다른 세션 · 만료가 지난 차례는 없는 것으로 답하며, 지우거나 세션을 지우면 사라진다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const turn = turnOf(sessionId, { principal: { kind: "system", via: "channel" } });

        expect(await store.openSystemTurn(A, turn)).toBe(true);
        expect(await store.openSystemTurn(A, turn)).toBe(false);
        expect(await store.openSystemTurn(B, turnOf(sessionId))).toBe(false);
        expect(await store.openSystemTurn(A, turnOf(id()))).toBe(false);

        expect(await store.getSystemTurn(A, sessionId, turn.turnId, NOW)).toEqual(turn);
        expect(await store.getSystemTurn(B, sessionId, turn.turnId, NOW)).toBeUndefined();
        expect(await store.getSystemTurn(A, await opened(store, A), turn.turnId, NOW)).toBeUndefined();
        expect(await store.getSystemTurn(A, sessionId, id(), NOW)).toBeUndefined();
        expect(await store.getSystemTurn(A, sessionId, "차례가-아닌-번호", NOW)).toBeUndefined();
        expect(await store.getSystemTurn(A, sessionId, turn.turnId, new Date(turn.expiresAt))).toBeUndefined();

        await store.closeSystemTurn(B, turn.turnId);
        expect(await store.getSystemTurn(A, sessionId, turn.turnId, NOW)).toEqual(turn);
        await store.closeSystemTurn(A, turn.turnId);
        expect(await store.getSystemTurn(A, sessionId, turn.turnId, NOW)).toBeUndefined();

        const kept = turnOf(sessionId);

        await store.openSystemTurn(A, kept);
        expect(await store.deleteSession(A, sessionId)).toBe(true);
        expect(await store.getSystemTurn(A, sessionId, kept.turnId, NOW)).toBeUndefined();
    });

    it("두 조직: SystemTurnStore.expectSystemCall · SystemTurnStore.takeSystemCall · SystemTurnStore.holdSystemCall · SystemTurnStore.settleSystemCall 는 훅으로 알린 호출을 한 번만 꺼내고, 붙든 동안 · 열쇠가 다를 때 · 지운 뒤에는 꺼내지 않으며, 다른 조직은 손대지 못한다", async () =>
    {
        const store = await ready();
        const turn = turnOf(await opened(store, A));
        const [first, second, third] = [id(), id(), id()];

        await store.openSystemTurn(A, turn);
        await store.expectSystemCall(A, turn.turnId, first, "열쇠", false);
        await store.expectSystemCall(A, turn.turnId, second, undefined, false);
        await store.expectSystemCall(A, turn.turnId, third, "열쇠", false);
        await store.expectSystemCall(B, turn.turnId, id(), "열쇠", false);

        expect(await store.takeSystemCall(A, turn.turnId, first, "다른 열쇠")).toBe(false);
        expect(await store.takeSystemCall(B, turn.turnId, first, "열쇠")).toBe(false);
        await store.holdSystemCall(A, turn.turnId, first, true);
        await store.holdSystemCall(B, turn.turnId, first, false);
        expect(await store.takeSystemCall(A, turn.turnId, first, "열쇠")).toBe(false);
        await store.holdSystemCall(A, turn.turnId, first, false);

        const raced = await Promise.all([store.takeSystemCall(A, turn.turnId, first, "열쇠"), store.takeSystemCall(A, turn.turnId, first, "열쇠")]);

        expect(raced.filter(Boolean)).toHaveLength(1);
        expect(await store.takeSystemCall(A, turn.turnId, first, "열쇠")).toBe(false);

        // ⚠ 적어 둔 열쇠가 없으면 모양이 맞지 않는 입력(열쇠 없음)만 받는다
        expect(await store.takeSystemCall(A, turn.turnId, second, "열쇠")).toBe(false);
        expect(await store.takeSystemCall(A, turn.turnId, second, undefined)).toBe(true);

        await store.settleSystemCall(B, turn.turnId, third);
        await store.holdSystemCall(A, turn.turnId, id(), true);
        await store.settleSystemCall(A, turn.turnId, third);
        expect(await store.takeSystemCall(A, turn.turnId, third, undefined)).toBe(false);

        // ⚠ 묻기로 답할 호출은 처음부터 붙든 채로 적는다. 같은 번호를 다시 적으면 열쇠와 붙들었는지를 바꾼다
        await store.expectSystemCall(A, turn.turnId, third, "열쇠", true);
        expect(await store.takeSystemCall(A, turn.turnId, third, "열쇠")).toBe(false);
        await store.expectSystemCall(A, turn.turnId, third, "새 열쇠", false);
        expect(await store.takeSystemCall(A, turn.turnId, third, "새 열쇠")).toBe(true);

        // ⚠ 차례를 지우면 그 차례의 호출도 사라진다
        await store.expectSystemCall(A, turn.turnId, first, "열쇠", false);
        await store.closeSystemTurn(A, turn.turnId);
        expect(await store.takeSystemCall(A, turn.turnId, first, "열쇠")).toBe(false);
    });

    it("두 조직: SystemTurnStore.approveSystemCall · SystemTurnStore.takeSystemApproval 는 사람의 허락을 열쇠마다 허락한 만큼만 꺼내고, 다른 차례 · 다른 조직에서는 꺼내지 못한다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const turn = turnOf(sessionId);
        const other = turnOf(sessionId);

        await store.openSystemTurn(A, turn);
        await store.openSystemTurn(A, other);
        await store.approveSystemCall(A, turn.turnId, "열쇠");
        await store.approveSystemCall(A, turn.turnId, "열쇠");
        await store.approveSystemCall(B, turn.turnId, "남의 열쇠");

        expect(await store.takeSystemApproval(A, other.turnId, "열쇠")).toBe(false);
        expect(await store.takeSystemApproval(B, turn.turnId, "열쇠")).toBe(false);
        expect(await store.takeSystemApproval(A, turn.turnId, "남의 열쇠")).toBe(false);

        const raced = await Promise.all([store.takeSystemApproval(A, turn.turnId, "열쇠"), store.takeSystemApproval(A, turn.turnId, "열쇠"), store.takeSystemApproval(A, turn.turnId, "열쇠")]);

        expect(raced.filter(Boolean)).toHaveLength(2);
        expect(await store.takeSystemApproval(A, turn.turnId, "열쇠")).toBe(false);
    });

    it("두 조직: ProxyTurnStore.openProxyTurn · ProxyTurnStore.getProxyTurn · ProxyTurnStore.closeProxyTurn 는 대리 창구의 차례가 봉인한 글을 그대로 돌려주고, 그 조직의 세션 아래에만 서며, 만료 · 지우기 · 세션 지우기 뒤에는 없다", async () =>
    {
        const store = await ready();
        const sessionId = await opened(store, A);
        const turn = { turnId: id(), sessionId, sealed: "v1.abcdef01.iv.body", expiresAt: EXPIRES_AT };

        expect(await store.openProxyTurn(A, turn)).toBe(true);
        expect(await store.openProxyTurn(A, turn)).toBe(false);
        expect(await store.openProxyTurn(B, { ...turn, turnId: id() })).toBe(false);
        expect(await store.openProxyTurn(A, { ...turn, turnId: id(), sessionId: id() })).toBe(false);

        expect(await store.getProxyTurn(A, sessionId, turn.turnId, NOW)).toEqual(turn);
        expect(await store.getProxyTurn(B, sessionId, turn.turnId, NOW)).toBeUndefined();
        expect(await store.getProxyTurn(A, await opened(store, A), turn.turnId, NOW)).toBeUndefined();
        expect(await store.getProxyTurn(A, sessionId, "차례가-아닌-번호", NOW)).toBeUndefined();
        expect(await store.getProxyTurn(A, sessionId, turn.turnId, new Date(turn.expiresAt))).toBeUndefined();

        await store.closeProxyTurn(B, turn.turnId);
        expect(await store.getProxyTurn(A, sessionId, turn.turnId, NOW)).toEqual(turn);
        await store.closeProxyTurn(A, turn.turnId);
        expect(await store.getProxyTurn(A, sessionId, turn.turnId, NOW)).toBeUndefined();

        const kept = { ...turn, turnId: id() };

        await store.openProxyTurn(A, kept);
        await store.deleteSession(A, sessionId);
        expect(await store.getProxyTurn(A, sessionId, kept.turnId, NOW)).toBeUndefined();
    });
};
