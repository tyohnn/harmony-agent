import type { Connector, ConnectorScan, NewConnector } from "@os-playground/apps";
import { expect, it } from "vitest";

import type { Store } from "./store";

/**
 * DB 계약 가운데 앱 스토어(7c)의 전역 표: 개발자 프로필 · 커넥터 · 스캔. `storeContract` 가 같은 그룹 안에서 호출한다.
 *
 * ⚠ 전역 표라 테스트마다 번호 · 슬러그 · 주소 · 사람을 새로 짓는다. Postgres DB 는 같은 DB 를 여러 테스트가 함께 쓴다.
 */
const fresh = (): string => crypto.randomUUID();

const tag = (): string => fresh().slice(0, 8);

const connector = (overrides: Partial<NewConnector> = {}): NewConnector =>
{
    const name = tag();

    return {
        id: `conn_${name}`,
        slug: `s-${name}`,
        name: "할 일 카드",
        url: `https://${name}.example.com/mcp`,
        owner: { kind: "platform" },
        auth: { type: "none" },
        status: "registered",
        now: "2026-11-05T01:00:00.000Z",
        ...overrides,
    };
};

const scan = (connectorId: string, at: string, extra: Partial<ConnectorScan> = {}): ConnectorScan => ({
    connectorId,
    at,
    reachable: true,
    auth: "none",
    listed: true,
    tools: [{ name: "list_cards", title: "카드 목록", annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, widget: true }],
    events: false,
    issues: [],
    ...extra,
});

export const marketplaceContract = (ready: () => Promise<Store>): void =>
{
    it("개발자 프로필은 사람 하나에 하나이고, 다시 적으면 만든 때와 확인 상태는 두고 나머지를 바꾼다", async () =>
    {
        const store = await ready();
        const userId = fresh();
        const id = fresh();
        const first = await store.savePublisher({ id, userId, displayName: "임팩터스", website: "https://impacters.ai", now: "2026-11-05T01:00:00.000Z" });

        expect(first).toEqual({ ok: true, publisher: { id, userId, displayName: "임팩터스", website: "https://impacters.ai", verified: false, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" } });

        const saved = await store.savePublisher({ id, userId, displayName: "임팩터스 랩", supportEmail: "help@impacters.ai", now: "2026-11-05T02:00:00.000Z" });
        const again = saved.ok ? saved.publisher : undefined;

        expect(again).toEqual({ id, userId, displayName: "임팩터스 랩", supportEmail: "help@impacters.ai", verified: false, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T02:00:00.000Z" });
        expect(await store.getPublisher(id)).toEqual(again);
        expect(await store.publisherOfUser(userId)).toEqual(again);
        expect(await store.publisherOfUser(fresh())).toBeUndefined();
        expect(await store.savePublisher({ id: fresh(), userId, displayName: "둘째", now: "2026-11-05T03:00:00.000Z" })).toEqual({ ok: false, reason: "user-taken" });
    });

    it("커넥터는 번호마다 한 줄이고, 다시 적으면 만든 때는 두고 받은 칸으로 바꾸며 주소 프레임 · 인증 · 주인 · 로고를 받은 그대로 돌려준다", async () =>
    {
        const store = await ready();
        const publisherId = fresh();

        await store.savePublisher({ id: publisherId, userId: fresh(), displayName: "개발자", now: "2026-11-05T00:00:00.000Z" });

        const given = connector({ owner: { kind: "publisher", publisherId }, url: `https://${tag()}.example.com/mcp/{org}`, variables: [{ name: "org", label: "조직", required: true }], auth: { type: "oauth", clientId: "c1", apiKey: true }, category: "개발", docsUrl: "https://docs.example.com", logo: "/connector-logos/github.svg" });
        const saved = await store.saveConnector(given);
        const { now: _now, ...fields } = given;
        const expected: Connector = { ...fields, createdAt: "2026-11-05T01:00:00.000Z", updatedAt: "2026-11-05T01:00:00.000Z" };

        expect(saved).toEqual({ ok: true, connector: expected });

        const verified = await store.saveConnector({ ...given, status: "verified", verifiedAt: "2026-11-05T02:00:00.000Z", now: "2026-11-05T02:00:00.000Z" });

        expect(verified).toEqual({ ok: true, connector: { ...expected, status: "verified", verifiedAt: "2026-11-05T02:00:00.000Z", updatedAt: "2026-11-05T02:00:00.000Z" } });
        expect(await store.getConnector(given.id)).toEqual(verified.ok ? verified.connector : undefined);
        expect(await store.connectorBySlug(given.slug)).toEqual(verified.ok ? verified.connector : undefined);
    });

    it("커넥터는 선택한 도전 주소를 받은 그대로 돌려주고, 다시 확인하다 토큰이 사라지면 확인한 때를 비울 수 있다", async () =>
    {
        const store = await ready();
        const given = connector({ url: `https://api.${tag()}.example.com/mcp` });
        const based = await store.saveConnector({ ...given, status: "verified", verifiedAt: "2026-11-05T02:00:00.000Z", challengeBase: "https://example.com", now: "2026-11-05T02:00:00.000Z" });

        expect(based).toMatchObject({ ok: true, connector: { challengeBase: "https://example.com", verifiedAt: "2026-11-05T02:00:00.000Z" } });

        const { verifiedAt: _verified, ...rest } = based.ok ? based.connector : given;
        const lapsed = await store.saveConnector({ ...rest, status: "registered", now: "2026-11-06T00:00:00.000Z" });

        expect(lapsed.ok ? lapsed.connector.verifiedAt : "x").toBeUndefined();
        expect((await store.getConnector(given.id))?.challengeBase).toBe("https://example.com");
    });

    it("같은 정준 주소나 같은 슬러그는 다른 커넥터가 들지 못하고, 주소는 끝의 슬래시와 호스트의 대소문자를 비교하지 않고 찾는다", async () =>
    {
        const store = await ready();
        const first = connector();

        await store.saveConnector(first);

        const shouted = `${first.url.replace(/^https:\/\/([^/]+)/, (_match, host: string) => `https://${host.toUpperCase()}`)}/`;

        expect(await store.saveConnector(connector({ url: shouted }))).toEqual({ ok: false, reason: "url-taken" });
        expect(await store.saveConnector(connector({ slug: first.slug }))).toEqual({ ok: false, reason: "slug-taken" });
        expect(await store.saveConnector(connector({ url: "notaurl" }))).toEqual({ ok: false, reason: "invalid-url" });
        expect((await store.connectorByUrl(`${first.url}/`))?.id).toBe(first.id);
        expect(await store.connectorByUrl("https://nobody.example.com/mcp")).toBeUndefined();
    });

    it("커넥터의 목록은 주인으로 좁히고 슬러그 차례이며, 삭제한 커넥터는 그 스캔과 함께 다시 읽히지 않는다", async () =>
    {
        const store = await ready();
        const publisherId = fresh();

        await store.savePublisher({ id: publisherId, userId: fresh(), displayName: "개발자", now: "2026-11-05T00:00:00.000Z" });

        const name = tag();
        const owner = { kind: "publisher" as const, publisherId };
        const beta = connector({ slug: `b-${name}`, owner });
        const alpha = connector({ slug: `a-${name}`, owner });

        await store.saveConnector(beta);
        await store.saveConnector(alpha);
        await store.saveConnector(connector());

        expect((await store.listConnectors({ owner })).map((row) => row.slug)).toEqual([alpha.slug, beta.slug]);
        expect((await store.listConnectors({ owner: { kind: "platform" } })).every((row) => row.owner.kind === "platform")).toBe(true);
        expect((await store.listConnectors()).map((row) => row.id)).toEqual(expect.arrayContaining([alpha.id, beta.id]));

        await store.addConnectorScan(scan(alpha.id, "2026-11-05T01:00:00.000Z"));

        expect(await store.deleteConnector(alpha.id)).toBe(true);
        expect(await store.deleteConnector(alpha.id)).toBe(false);
        expect(await store.getConnector(alpha.id)).toBeUndefined();
        expect(await store.latestConnectorScan(alpha.id)).toBeUndefined();
    });

    it("스캔은 덧붙이기만 하고 마지막 것을 읽으며, 없는 커넥터의 스캔은 받지 않는다", async () =>
    {
        const store = await ready();
        const given = connector();

        await store.saveConnector(given);

        const older = scan(given.id, "2026-11-05T01:00:00.000Z", { auth: "oauth", listed: false, tools: [], issues: [{ kind: "auth-unreadable" }] });
        const newer = scan(given.id, "2026-11-05T02:00:00.000Z", { events: true, issues: [{ kind: "missing-hint", tool: "list_cards", hint: "openWorldHint" }] });

        expect(await store.addConnectorScan(newer)).toEqual(newer);
        expect(await store.addConnectorScan(older)).toEqual(older);
        expect(await store.latestConnectorScan(given.id)).toEqual(newer);
        expect(await store.addConnectorScan(scan("conn_nobody", "2026-11-05T01:00:00.000Z"))).toBeUndefined();
    });
};
