import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, localConfig, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { myPermissionRules, revokeMyPermissionRule } from "./my-permission-rules";
import { changeMember } from "./organizations";
import { projectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { setDeploymentStatus } from "./wake";

/**
 * 사람이 제 「항상 허용」 규칙을 보고 거둔다(2026-11-11, 계정 메뉴의 「항상 허용한 것」). 나는 조직의 소유자이고 동료는 구성원이다.
 * 규칙은 DB 에 바로 적는다. 승인 카드에서 적히는 길은 `permission-rules.test.ts` 가 잰다.
 */
const COLLEAGUE_PRINCIPAL: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

const NODE = { toolName: "Bash", ruleContent: "node src/index.js" } as const;
const FETCH = { toolName: "WebFetch", ruleContent: "domain:example.com" } as const;

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;

const at = (minute: number): string => new Date(Date.UTC(2026, 10, 11, 9, minute)).toISOString();

const hired = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), me)).id, { name }, me))?.id ?? "";

const remember = (config: KernelConfig, seat: string, rules: ReadonlyArray<{ readonly toolName: string; readonly ruleContent?: string }>, minute: number): Promise<void> =>
    config.store.rememberPermissionRules(config.tenantId, seat, config.principal.kind === "person" ? config.principal.userId : "", rules, at(minute));

beforeAll(async () =>
{
    vi.stubEnv("KERNEL_SEAT_DRIVE", "off");
    temp = tempRoot("kernel-my-permission-rules-");
    me = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, temp.root);
    colleague = kernelFor(me.tenantId, COLLEAGUE_PRINCIPAL, me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

afterAll(() =>
{
    temp.cleanup();
    vi.unstubAllEnvs();
});

describe("항상 허용한 것: 보기", () =>
{
    it("사람의 규칙은 자리마다 묶여 읽히고, 남의 규칙은 읽히지 않는다", async () =>
    {
        const writer = await hired("작가");
        const project = (await projectInLedger("콘텐츠", me)).id;
        const dm = `${writer}/dm:${COLLEAGUE_USER.id}`;
        const channel = `${writer}/project:${project}`;

        await remember(colleague, dm, [NODE], 1);
        await remember(colleague, channel, [FETCH], 2);
        await remember(me, channel, [NODE], 3);

        const mine = await myPermissionRules(colleague);

        expect(mine.rules).toEqual([{ seat: dm, ...NODE, createdAt: at(1) }, { seat: channel, ...FETCH, createdAt: at(2) }]);
        expect(mine.places).toEqual({ [dm]: { kind: "dm", agent: "작가" }, [channel]: { kind: "project", agent: "작가", name: "콘텐츠" } });
    });

    it("볼 수 없게 된 자리의 규칙은 이름 없이 서고 거둘 수 있다. 걷은 팀 채널(2026-11-20)의 자리도 그렇다", async () =>
    {
        const scout = await hired("정찰");
        const archived = await hired("은퇴");
        const secret = (await projectInLedger("비밀", me, { visibility: "private" })).id;
        const hiddenTeam = `${scout}/project:${secret}`;
        const gone = `${archived}/dm:${COLLEAGUE_USER.id}`;
        const walked = `${scout}/team:${crypto.randomUUID()}`;

        // 비공개 채널에서 빠졌거나 처음부터 구성원이 아닌 자리, 보관한 고용한 에이전트와의 DM, 걷은 팀 채널의 자리
        await remember(colleague, hiddenTeam, [NODE], 4);
        await remember(colleague, gone, [FETCH], 5);
        await remember(colleague, walked, [FETCH], 6);
        expect(await setDeploymentStatus(archived, "archive", me)).toMatchObject({ status: "archived" });

        const mine = await myPermissionRules(colleague);

        expect(mine.places[hiddenTeam]).toEqual({ kind: "hidden" });
        expect(mine.places[gone]).toEqual({ kind: "hidden" });
        expect(mine.places[walked]).toEqual({ kind: "hidden" });
        expect(JSON.stringify(mine)).not.toContain("비밀");
        expect(JSON.stringify(mine)).not.toContain("은퇴");
        expect(await revokeMyPermissionRule(colleague, { seat: hiddenTeam, ...NODE })).toBe("revoked");
        expect((await myPermissionRules(colleague)).rules.map((rule) => rule.seat)).not.toContain(hiddenTeam);
    });
});

describe("항상 허용한 것: 거두기", () =>
{
    it("남의 규칙 · 없는 규칙을 거두려 하면 없는 것으로 답한다", async () =>
    {
        const clerk = await hired("서기");
        const seat = `${clerk}/dm:${LOCAL_USER.id}`;

        await remember(me, seat, [NODE], 6);

        expect(await revokeMyPermissionRule(colleague, { seat, ...NODE })).toBe("missing");
        expect(await revokeMyPermissionRule(me, { seat, toolName: "Bash", ruleContent: "npm test" })).toBe("missing");
        expect(await revokeMyPermissionRule(me, { seat: `${clerk}/dm:${COLLEAGUE_USER.id}`, ...NODE })).toBe("missing");
        expect(await me.store.listPermissionRules(me.tenantId, seat, LOCAL_USER.id)).toEqual([NODE]);
        expect(await revokeMyPermissionRule(me, { seat, ...NODE })).toBe("revoked");
        expect(await me.store.listPermissionRules(me.tenantId, seat, LOCAL_USER.id)).toEqual([]);
    });

    it("구성원을 빼면 그 사람의 규칙이 그 조직에서 모두 사라진다. 다른 조직의 규칙은 남는다", async () =>
    {
        const helper = await hired("도우미");
        const seat = `${helper}/dm:${COLLEAGUE_USER.id}`;
        const elsewhere = crypto.randomUUID();

        await remember(colleague, seat, [NODE, FETCH], 7);
        await me.store.rememberPermissionRules(elsewhere, seat, COLLEAGUE_USER.id, [NODE], at(7));

        expect(await changeMember(me, COLLEAGUE_USER.id, { kind: "remove" })).toEqual({ kind: "changed" });
        expect(await me.store.listPersonPermissionRules(me.tenantId, COLLEAGUE_USER.id)).toEqual([]);
        expect(await me.store.listPermissionRules(elsewhere, seat, COLLEAGUE_USER.id)).toEqual([NODE]);
    });
});
