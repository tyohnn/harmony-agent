import { expect, it } from "vitest";

import type { PermissionRuleStore } from "./store-permission-rules";

/**
 * DB 계약 가운데 「항상 허용」의 규칙(2026-11-11). `storeContract` 가 같은 그룹 안에서 호출한다.
 *
 * ⚠ DB 는 (조직, 자리, 허락한 사람)마다 규칙을 적고 읽기만 한다. 규칙의 모양(`permission-rule.ts`)과 어느 턴에 담는지(그 사람이 시작한 턴만)는
 *    도메인과 커널이 정한다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 11, 9, minute)).toISOString();

const NODE = { toolName: "Bash", ruleContent: "node src/index.js" } as const;
const FETCH = { toolName: "WebFetch" } as const;

export const permissionRuleContract = (ready: () => Promise<PermissionRuleStore>, A: string, B: string): void =>
{
    it("허락한 규칙은 (자리, 사람)마다 쌓이고 같은 규칙을 다시 적어도 한 줄이다", async () =>
    {
        const store = await ready();
        const [me, colleague] = [id(), id()];
        const seat = `${id()}/team:${id()}`;
        const dm = `${id()}/dm:${me}`;

        await store.rememberPermissionRules(A, seat, me, [NODE], at(1));
        await store.rememberPermissionRules(A, seat, me, [FETCH, NODE], at(2));
        await store.rememberPermissionRules(A, seat, colleague, [{ toolName: "Bash", ruleContent: "npm test" }], at(3));
        await store.rememberPermissionRules(A, dm, me, [{ toolName: "Bash" }], at(4));
        await store.rememberPermissionRules(A, dm, me, [], at(5));

        expect(await store.listPermissionRules(A, seat, me)).toEqual([NODE, FETCH]);
        expect(await store.listPermissionRules(A, seat, colleague)).toEqual([{ toolName: "Bash", ruleContent: "npm test" }]);
        expect(await store.listPermissionRules(A, dm, me)).toEqual([{ toolName: "Bash" }]);
        expect(await store.listPermissionRules(A, dm, colleague)).toEqual([]);
    });

    it("자리의 규칙을 삭제하면 그 자리에서 허락한 사람 모두의 규칙이 사라지고 다른 자리의 규칙은 남는다", async () =>
    {
        const store = await ready();
        const [me, colleague] = [id(), id()];
        const seat = `session/${id()}`;
        const other = `session/${id()}`;

        await store.rememberPermissionRules(A, seat, me, [NODE, FETCH], at(1));
        await store.rememberPermissionRules(A, seat, colleague, [NODE], at(2));
        await store.rememberPermissionRules(A, other, me, [NODE], at(3));

        expect(await store.forgetPermissionRules(A, seat)).toBe(3);
        expect(await store.forgetPermissionRules(A, seat)).toBe(0);
        expect(await store.listPermissionRules(A, seat, me)).toEqual([]);
        expect(await store.listPermissionRules(A, seat, colleague)).toEqual([]);
        expect(await store.listPermissionRules(A, other, me)).toEqual([NODE]);
    });

    it("두 조직: PermissionRuleStore.rememberPermissionRules · PermissionRuleStore.listPermissionRules. 다른 조직의 자리에 적은 규칙은 읽히지 않는다", async () =>
    {
        const store = await ready();
        const person = id();
        const seat = `${id()}/dm:${person}`;

        await store.rememberPermissionRules(B, seat, person, [NODE], at(1));
        await store.rememberPermissionRules(A, seat, person, [FETCH], at(2));

        expect(await store.listPermissionRules(A, seat, person)).toEqual([FETCH]);
        expect(await store.listPermissionRules(B, seat, person)).toEqual([NODE]);
    });

    it("두 조직: PermissionRuleStore.forgetPermissionRules 는 다른 조직의 자리에 적은 규칙을 삭제하지 못한다", async () =>
    {
        const store = await ready();
        const person = id();
        const seat = `session/${id()}`;

        await store.rememberPermissionRules(B, seat, person, [NODE], at(1));

        expect(await store.forgetPermissionRules(A, seat)).toBe(0);
        expect(await store.listPermissionRules(B, seat, person)).toEqual([NODE]);
    });

    it("사람의 규칙은 그 조직의 자리마다 적은 차례로 읽히고, 남의 규칙은 읽히지 않는다", async () =>
    {
        const store = await ready();
        const [me, colleague] = [id(), id()];
        const dm = `${id()}/dm:${me}`;
        const team = `${id()}/team:${id()}`;

        await store.rememberPermissionRules(A, team, me, [NODE], at(1));
        await store.rememberPermissionRules(A, dm, me, [FETCH, NODE], at(2));
        await store.rememberPermissionRules(A, team, colleague, [FETCH], at(3));

        expect(await store.listPersonPermissionRules(A, me)).toEqual([
            { tenantId: A, seat: team, userId: me, ...NODE, createdAt: at(1) },
            { tenantId: A, seat: dm, userId: me, ...NODE, createdAt: at(2) },
            { tenantId: A, seat: dm, userId: me, ...FETCH, createdAt: at(2) },
        ]);
        expect(await store.listPersonPermissionRules(A, id())).toEqual([]);
    });

    it("규칙 하나를 삭제하면 그 줄만 사라지고, 남의 줄 · 없는 줄은 삭제하지 못한다", async () =>
    {
        const store = await ready();
        const [me, colleague] = [id(), id()];
        const seat = `${id()}/team:${id()}`;

        await store.rememberPermissionRules(A, seat, me, [NODE, FETCH], at(1));
        await store.rememberPermissionRules(A, seat, colleague, [NODE], at(2));

        expect(await store.forgetPermissionRule(A, seat, me, NODE)).toBe(true);
        expect(await store.forgetPermissionRule(A, seat, me, NODE)).toBe(false);
        expect(await store.forgetPermissionRule(A, seat, me, { toolName: "Bash" })).toBe(false);
        expect(await store.forgetPermissionRule(A, `${id()}/team:${id()}`, me, FETCH)).toBe(false);
        expect(await store.listPermissionRules(A, seat, me)).toEqual([FETCH]);
        expect(await store.listPermissionRules(A, seat, colleague)).toEqual([NODE]);
    });

    it("사람의 규칙을 모두 삭제하면 그 사람의 줄만 자리를 가리지 않고 사라진다", async () =>
    {
        const store = await ready();
        const [me, colleague] = [id(), id()];
        const seat = `${id()}/team:${id()}`;
        const dm = `${id()}/dm:${me}`;

        await store.rememberPermissionRules(A, seat, me, [NODE], at(1));
        await store.rememberPermissionRules(A, dm, me, [FETCH], at(2));
        await store.rememberPermissionRules(A, seat, colleague, [NODE], at(3));

        expect(await store.forgetPersonPermissionRules(A, me)).toBe(2);
        expect(await store.forgetPersonPermissionRules(A, me)).toBe(0);
        expect(await store.listPersonPermissionRules(A, me)).toEqual([]);
        expect(await store.listPermissionRules(A, seat, colleague)).toEqual([NODE]);
    });

    it("두 조직: PermissionRuleStore.listPersonPermissionRules 는 다른 조직에 적은 그 사람의 규칙을 읽지 않는다", async () =>
    {
        const store = await ready();
        const person = id();
        const seat = `${id()}/dm:${person}`;

        await store.rememberPermissionRules(B, seat, person, [NODE], at(1));
        await store.rememberPermissionRules(A, seat, person, [FETCH], at(2));

        expect((await store.listPersonPermissionRules(A, person)).map((row) => [row.tenantId, row.toolName])).toEqual([[A, "WebFetch"]]);
        expect((await store.listPersonPermissionRules(B, person)).map((row) => [row.tenantId, row.toolName])).toEqual([[B, "Bash"]]);
    });

    it("두 조직: PermissionRuleStore.forgetPermissionRule 은 다른 조직에 적은 같은 규칙을 삭제하지 못한다", async () =>
    {
        const store = await ready();
        const person = id();
        const seat = `${id()}/dm:${person}`;

        await store.rememberPermissionRules(B, seat, person, [NODE], at(1));

        expect(await store.forgetPermissionRule(A, seat, person, NODE)).toBe(false);
        expect(await store.listPermissionRules(B, seat, person)).toEqual([NODE]);
    });

    it("두 조직: PermissionRuleStore.forgetPersonPermissionRules 는 다른 조직에 적은 그 사람의 규칙을 남긴다", async () =>
    {
        const store = await ready();
        const person = id();
        const seat = `${id()}/dm:${person}`;

        await store.rememberPermissionRules(A, seat, person, [NODE], at(1));
        await store.rememberPermissionRules(B, seat, person, [NODE], at(2));

        expect(await store.forgetPersonPermissionRules(A, person)).toBe(1);
        expect(await store.listPermissionRules(B, seat, person)).toEqual([NODE]);
    });
};
