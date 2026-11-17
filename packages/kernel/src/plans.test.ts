import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, type KernelConfig } from "./config";
import { changePlan, channelPlan } from "./plans";
import { createTeam } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 셸의 「계획」 탭이 호출하는 채널의 계획(2026-11-06). 조직: 소유자 「나」와 구성원 「동료」. 마케팅은 나만 팀원인 공개 팀이다.
 */
const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;

beforeAll(async () =>
{
    temp = tempRoot("kernel-plans-");
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

afterAll(() => temp.cleanup());

describe("채널의 계획(셸)", () =>
{
    it("팀원은 더하고 끝냄으로 바꾸고 삭제한다. 공개 채널의 다른 사람은 읽기만 한다", async () =>
    {
        const team = await createTeam("마케팅", me);
        const scope = { kind: "team", teamId: team?.id ?? "" } as const;
        const added = await changePlan(scope, { kind: "add", title: "  자료 모으기 " }, me);
        const id = added.kind === "saved" ? added.items[0]?.id ?? "" : "";

        expect(added).toMatchObject({ kind: "saved", items: [{ title: "자료 모으기", status: "pending" }] });
        expect(await changePlan(scope, { kind: "update", id, status: "completed" }, me)).toMatchObject({ kind: "saved", items: [{ status: "completed" }] });
        expect(await channelPlan(scope, colleague)).toMatchObject({ editable: false, items: [{ title: "자료 모으기" }] });
        expect(await changePlan(scope, { kind: "remove", id }, colleague)).toEqual({ kind: "not-member" });
        expect(await changePlan(scope, { kind: "add", title: "   " }, me)).toEqual({ kind: "bad-title" });
        expect(await changePlan(scope, { kind: "remove", id }, me)).toEqual({ kind: "saved", items: [] });
        expect(await changePlan(scope, { kind: "remove", id }, me)).toEqual({ kind: "missing" });
    });
});
