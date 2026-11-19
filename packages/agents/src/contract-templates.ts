import { expect, it } from "vitest";

import { blankConfig } from "./definition";
import type { Store } from "./store";
import type { TeamTemplate, Template } from "./template";
import { SEO_GEO_TEAM } from "./testing/seo-geo-team";

/**
 * DB 계약 가운데 팀 템플릿(11단계). `storeContract` 가 같은 묶음 안에서 호출한다.
 *
 * ⚠ 템플릿은 에이전트 정의처럼 버전이 쌓이고 지난 버전은 고치지 않는다. 넣은 조직은 올리기로 선택할 때까지 넣은 버전을 실행한다.
 * ⚠ 팀이 실행되는 템플릿은 출처를 번호로만 적는다. 다른 조직의 템플릿일 수 있고, 그 템플릿이 사라져도 팀은 넣은 내용으로 실행된다.
 *    DB 는 팀 · 승인자 · 고용한 에이전트가 그 테넌트의 것인지만 지킨다.
 */
const id = (): string => crypto.randomUUID();

const at = (minute: number): string => `2026-11-05T03:${String(minute).padStart(2, "0")}:00.000Z`;

const renamed = (name: string): Template => ({ ...SEO_GEO_TEAM, name });

/** 조직에 에이전트 하나를 고용하고 에이전트 정의와 고용한 에이전트의 번호를 돌려준다 */
const hired = async (store: Store, tenantId: string, name: string): Promise<{ readonly agentId: string; readonly instanceId: string }> =>
{
    const definition = await store.createAgent(tenantId, { id: id(), config: blankConfig(name), now: at(0) });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name, createdAt: at(0) });
    const instance = await store.hire(tenantId, { id: id(), agentId: definition.id, name, home: `/homes/${name}`, memoryStoreId: memory.id, hiredAt: at(0) });

    return { agentId: definition.id, instanceId: instance?.id ?? "" };
};

export const templateContract = (ready: () => Promise<Store>, a: string, b: string): void =>
{
    it("템플릿을 저장하면 버전 1 이고, 바꾸면 버전이 하나씩 오르며, 지난 버전은 고치지 않고 그대로 읽힌다. v1 을 넣은 조직이 v1 을 계속 실행한다", async () =>
    {
        const store = await ready();
        const created = await store.createTemplate(a, { id: id(), content: SEO_GEO_TEAM, now: at(1) });
        const changed = await store.updateTemplate(a, created.id, renamed("콘텐츠 팀"), at(2));

        expect(created).toEqual({ id: created.id, tenantId: a, version: 1, content: SEO_GEO_TEAM, createdAt: at(1), updatedAt: at(1) });
        expect(changed).toMatchObject({ version: 2, content: { name: "콘텐츠 팀" }, createdAt: at(1), updatedAt: at(2) });
        expect(await store.getTemplateVersion(a, created.id, 1)).toEqual({ templateId: created.id, version: 1, content: SEO_GEO_TEAM, createdAt: at(1) });
        expect((await store.listTemplateVersions(a, created.id)).map((version) => [version.version, version.content.name])).toEqual([[1, "SEO/GEO 콘텐츠 팀"], [2, "콘텐츠 팀"]]);
        expect(await store.getTemplate(a, created.id)).toMatchObject({ version: 2, content: { name: "콘텐츠 팀" } });
    });

    it("바뀐 것이 없는 저장은 지금 버전을 그대로 돌려주고, 버전이 어긋난 저장은 같은 내용이어도 거절한다", async () =>
    {
        const store = await ready();
        const created = await store.createTemplate(a, { id: id(), content: SEO_GEO_TEAM, now: at(1) });

        expect(await store.updateTemplate(a, created.id, SEO_GEO_TEAM, at(2))).toMatchObject({ version: 1, updatedAt: at(1) });
        expect(await store.updateTemplate(a, created.id, renamed("늦은 고침"), at(3), 0)).toBe("conflict");
        expect(await store.updateTemplate(a, created.id, renamed("맞는 고침"), at(3), 1)).toMatchObject({ version: 2 });
        expect(await store.updateTemplate(a, id(), SEO_GEO_TEAM, at(3))).toBeUndefined();
    });

    it("템플릿은 그 테넌트에서만 읽히고, 다른 테넌트에서는 없는 것으로 답하며 고치지도 못한다", async () =>
    {
        const store = await ready();
        const created = await store.createTemplate(a, { id: id(), content: SEO_GEO_TEAM, now: at(1) });

        expect(await store.getTemplate(b, created.id)).toBeUndefined();
        expect(await store.getTemplateVersion(b, created.id, 1)).toBeUndefined();
        expect(await store.listTemplateVersions(b, created.id)).toEqual([]);
        expect((await store.listTemplates(b)).map((row) => row.id)).not.toContain(created.id);
        expect(await store.updateTemplate(b, created.id, renamed("남의 고침"), at(2))).toBeUndefined();
        expect((await store.getTemplate(a, created.id))?.version).toBe(1);
    });

    it("목록은 템플릿마다 지금 버전의 내용을 만든 차례로 준다", async () =>
    {
        const store = await ready();
        const first = await store.createTemplate(a, { id: id(), content: renamed("첫째"), now: at(1) });
        const second = await store.createTemplate(a, { id: id(), content: renamed("둘째"), now: at(2) });

        await store.updateTemplate(a, first.id, renamed("첫째 고침"), at(3));

        expect((await store.listTemplates(a)).filter((row) => [first.id, second.id].includes(row.id)).map((row) => [row.content.name, row.version])).toEqual([["첫째 고침", 2], ["둘째", 1]]);
    });

    it("팀이 실행되는 템플릿은 팀마다 하나이고 출처 · 채운 값 · 승인자 · 팀원의 고용한 에이전트 · 채운 내용을 그대로 돌려주며, 다시 적으면 바뀐다. 출처는 다른 조직의 템플릿이어도 번호만 적는다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "콘텐츠", createdAt: at(1) });
        const minji = (await store.ensureMember(a, { userId: id(), role: "member", name: "민지" })).userId;
        const writer = await hired(store, a, "작성자");
        const link: Omit<TeamTemplate, "tenantId"> = {
            teamId: team.id,
            source: { tenantId: b, templateId: id(), version: 1 },
            values: { company: "가나 커피", site: "https://gana.coffee", competitors: "", language: "한국어" },
            approvers: [{ slot: "marketer", userId: minji }],
            members: [{ key: "writer", ...writer }],
            content: SEO_GEO_TEAM,
            injectedAt: at(2),
        };

        expect(await store.setTeamTemplate(a, link)).toEqual({ ...link, tenantId: a });
        expect(await store.getTeamTemplate(a, team.id)).toEqual({ ...link, tenantId: a });
        expect(await store.setTeamTemplate(a, { ...link, source: { ...link.source, version: 2 }, injectedAt: at(3) })).toMatchObject({ source: { version: 2 }, injectedAt: at(3) });
        expect(await store.getTeamTemplate(a, team.id)).toMatchObject({ source: { version: 2 } });
        expect(await store.getTeamTemplate(a, (await store.createTeam(a, { id: id(), name: "손으로 만든 팀", createdAt: at(4) })).id)).toBeUndefined();
    });

    it("다른 테넌트의 팀 · 조직 밖의 승인자 · 남이 고용한 에이전트로는 팀의 템플릿을 적지 못하고, 다른 테넌트에서는 없는 것으로 답한다", async () =>
    {
        const store = await ready();
        const team = await store.createTeam(a, { id: id(), name: "콘텐츠", createdAt: at(1) });
        const theirs = await store.createTeam(b, { id: id(), name: "남의 팀", createdAt: at(1) });
        const mine = await hired(store, a, "작성자");
        const stranger = await hired(store, b, "남의 작성자");
        const link: Omit<TeamTemplate, "tenantId"> = {
            teamId: team.id,
            source: { tenantId: a, templateId: id(), version: 1 },
            values: {},
            approvers: [],
            members: [{ key: "writer", ...mine }],
            content: SEO_GEO_TEAM,
            injectedAt: at(2),
        };

        expect(await store.setTeamTemplate(a, { ...link, teamId: theirs.id })).toBeUndefined();
        expect(await store.setTeamTemplate(a, { ...link, approvers: [{ slot: "marketer", userId: id() }] })).toBeUndefined();
        expect(await store.setTeamTemplate(a, { ...link, members: [{ key: "writer", ...stranger }] })).toBeUndefined();
        expect(await store.setTeamTemplate(a, { ...link, members: [{ key: "writer", agentId: stranger.agentId, instanceId: mine.instanceId }] })).toBeUndefined();
        expect(await store.getTeamTemplate(a, team.id)).toBeUndefined();

        await store.setTeamTemplate(a, link);

        expect(await store.getTeamTemplate(b, team.id)).toBeUndefined();
    });
};
