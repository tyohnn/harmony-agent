import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { judgeTwoTenant, scenesIn, scopedMethods, shrinkPending } from "./check-two-tenant.mjs";

const port = (shape) => `
import { Context, Effect } from "effect";

export class SampleStore extends Context.Service<SampleStore, ${shape}>()("@os-playground/x/ports/SampleStore")
{}
`;

describe("scopedMethods", () =>
{
    it("매개변수 이름이 회사 · 테넌트 · 범위인 메서드를 낸다", () =>
    {
        const { methods } = scopedMethods("SampleStore.ts", port(`{
            readonly listByCompany: (companyId: string) => Effect.Effect<void>;
            readonly byTenant: (tenantId: string) => Effect.Effect<void>;
            readonly findById: (id: string) => Effect.Effect<void>;
        }`));

        assert.deepEqual(methods, ["SampleStore.listByCompany", "SampleStore.byTenant"]);
    });

    it("매개변수 객체의 칸과 범위 타입도 범위로 본다", () =>
    {
        const { methods } = scopedMethods("SampleStore.ts", port(`{
            readonly listFolder: (input: Scope & { readonly parentId: string }) => Effect.Effect<void>;
            readonly markRead: (input: { readonly companyId: string; readonly id: string }) => Effect.Effect<void>;
            readonly visible: (actor: Actor) => Effect.Effect<void>;
            readonly byMonth: (input: { readonly yearMonth: string }) => Effect.Effect<void>;
        }`));

        assert.deepEqual(methods, ["SampleStore.listFolder", "SampleStore.markRead", "SampleStore.visible"]);
    });

    it("모양을 같은 파일의 interface 로 적은 포트도 읽는다", () =>
    {
        const text = `
interface Shape
{
    readonly listForScope: (scope: CustomerScope) => Effect.Effect<void>;
}
${port("Shape")}`;

        assert.deepEqual(scopedMethods("SampleStore.ts", text).methods, ["SampleStore.listForScope"]);
    });
});

describe("scopedMethods 가 펼치는 것", () =>
{
    it("같은 파일의 명령 타입 · 배열 · 제네릭 인자 · 메서드 꼴 · orgId 를 범위로 본다", () =>
    {
        const text = `
type OpenCommand = { readonly companyId: string; readonly note: string };
interface Attach extends Base
{
    readonly dealId: string;
}
interface Base
{
    readonly companyId: string;
}
${port(`{
            readonly open: (command: OpenCommand) => Effect.Effect<void>;
            readonly attach: (input: Attach) => Effect.Effect<void>;
            readonly many: (scopes: ReadonlyArray<Scope>) => Effect.Effect<void>;
            readonly wrapped: (input: Readonly<{ readonly tenantId: string }>) => Effect.Effect<void>;
            claim(orgId: string): Effect.Effect<void>;
            readonly byDraft: (draft: ImportedDraft) => Effect.Effect<void>;
        }`)}`;

        assert.deepEqual(scopedMethods("SampleStore.ts", text).methods, [
            "SampleStore.open",
            "SampleStore.attach",
            "SampleStore.many",
            "SampleStore.wrapped",
            "SampleStore.claim",
        ]);
    });

    it("모양을 같은 파일에서 읽지 못한 포트는 조용히 건너뛰지 않고 알린다", () =>
    {
        const { methods, unread } = scopedMethods("SampleStore.ts", port("ImportedShape"));

        assert.deepEqual(methods, []);
        assert.equal(unread.length, 1);
        assert.match(unread[0], /SampleStore/);
    });
});

describe("scenesIn", () =>
{
    it("「두 테넌트: 」로 시작하는 이름에 적힌 포트.메서드를 모두 모은다", () =>
    {
        const scenes = scenesIn(`
            it.effect("두 테넌트: InvoiceStore.listByCompany · InvoiceStore.listByCompanies 는 남의 장을 싣지 않는다", () => x);
            it("InvoiceStore.listByMonth 는 그 달만 낸다", () => x);
        `);

        assert.deepEqual([...scenes].sort(), ["InvoiceStore.listByCompanies", "InvoiceStore.listByCompany"]);
    });
});

describe("scenesIn 이 장면으로 치지 않는 것", () =>
{
    it("건너뛴 테스트 · 주석 · 이름 머리 뒤에 나오는 메서드는 장면이 아니다", () =>
    {
        const scenes = scenesIn(`
            it.skip("두 테넌트: A.skipped 는 …", () => x);
            it.todo("두 테넌트: A.todo 는 …");
            // "두 테넌트: A.comment 는 …"
            it.effect("두 테넌트: A.list 는 B.create 로 세운 행을 싣지 않는다", () => x);
        `);

        assert.deepEqual([...scenes], ["A.list"]);
    });
});

describe("judgeTwoTenant", () =>
{
    it("장면도 대장도 없는 범위 메서드는 실패한다", () =>
    {
        const errors = judgeTwoTenant({ methods: ["A.list"], scenes: new Set(), pending: new Set(), exempt: {} });

        assert.equal(errors.length, 1);
        assert.match(errors[0], /A\.list.*두 테넌트 장면이 없다/);
    });

    it("대장에 있으면 지나가고, 장면이 생긴 뒤에도 대장에 남아 있으면 실패한다", () =>
    {
        assert.deepEqual(judgeTwoTenant({ methods: ["A.list"], scenes: new Set(), pending: new Set(["A.list"]), exempt: {} }), []);

        const errors = judgeTwoTenant({ methods: ["A.list"], scenes: new Set(["A.list"]), pending: new Set(["A.list"]), exempt: {} });

        assert.equal(errors.length, 1);
        assert.match(errors[0], /장면이 생겼다/);
    });

    it("범위 메서드가 아닌 것이 대장이나 제외 목록에 있으면 실패한다", () =>
    {
        const errors = judgeTwoTenant({ methods: [], scenes: new Set(), pending: new Set(["A.gone"]), exempt: { "B.gone": "까닭" } });

        assert.equal(errors.length, 2);
    });
});

describe("shrinkPending", () =>
{
    it("장면이 생겼거나 사라진 메서드만 지우고 새 메서드는 더하지 않는다", () =>
    {
        const next = shrinkPending({
            methods: ["A.covered", "A.still", "A.new"],
            scenes: new Set(["A.covered"]),
            pending: new Set(["A.covered", "A.still", "A.gone"]),
        });

        assert.deepEqual(next, ["A.still"]);
    });
});
