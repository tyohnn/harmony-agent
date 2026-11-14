import type { SkillListing, SkillListingFile, SkillListingStatus, SkillListingStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 독립 스킬 게시(`os.skill_listing` · `os.skill_listing_add`, `20261110003000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 전역 표라 읽기와 심사는 조직을 가리지 않는다. 올리기 · 거두기는 올린 조직(`publisher_tenant_id`)으로 좁힌다.
 * ⚠ 한 스킬의 활성 줄(심사 중 · 게시)은 부분 유일 색인이 하나로 지킨다. 겹쳐 올리면 `exists` 로 답한다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
interface ListingRow
{
    id: string;
    publisher_tenant_id: string;
    source_skill_id: string;
    name: string;
    description: string;
    version: number;
    files: ReadonlyArray<SkillListingFile>;
    categories: string[];
    status: SkillListingStatus;
    submitted_by: string;
    submitted_at: Date;
    decided_by: string | null;
    decided_at: Date | null;
    reason: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toListing = (row: ListingRow): SkillListing => ({
    id: row.id,
    publisherTenantId: row.publisher_tenant_id,
    sourceSkillId: row.source_skill_id,
    name: row.name,
    description: row.description,
    version: row.version,
    files: row.files,
    categories: row.categories,
    status: row.status,
    submittedBy: row.submitted_by,
    submittedAt: iso(row.submitted_at),
    ...(row.decided_by === null ? {} : { decidedBy: row.decided_by }),
    ...(row.decided_at === null ? {} : { decidedAt: iso(row.decided_at) }),
    ...(row.reason === null ? {} : { reason: row.reason }),
});

export const postgresSkillListings = ({ rows }: Database): SkillListingStore => ({
    submitSkillListing: async (tenantId, input) =>
    {
        const made = await rows<ListingRow>(
            `insert into os.skill_listing (id, publisher_tenant_id, source_skill_id, name, description, version, files, categories, status, submitted_by, submitted_at)
             values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, 'submitted', $9, $10)
             on conflict do nothing returning *`,
            [input.id, tenantId, input.sourceSkillId, input.name, input.description, input.version, JSON.stringify(input.files), [...input.categories], input.submittedBy, input.now],
        );

        return made[0] === undefined ? "exists" : toListing(made[0]);
    },
    listSkillListings: async (status) => (await rows<ListingRow>("select * from os.skill_listing where status = $1 order by submitted_at, id", [status])).map(toListing),
    listTenantSkillListings: async (tenantId) => (await rows<ListingRow>("select * from os.skill_listing where publisher_tenant_id = $1 order by submitted_at, id", [tenantId])).map(toListing),
    getSkillListing: async (id) =>
    {
        if (!UUID.test(id))
        {
            return undefined;
        }

        const found = (await rows<ListingRow>("select * from os.skill_listing where id = $1", [id]))[0];

        return found === undefined ? undefined : toListing(found);
    },
    decideSkillListing: async (id, decision) =>
    {
        if (!UUID.test(id))
        {
            return undefined;
        }

        const by = UUID.test(decision.by) ? decision.by : null;
        const changed = await rows<ListingRow>(
            "update os.skill_listing set status = $2, decided_by = $3, decided_at = $4, reason = $5 where id = $1 and status = 'submitted' returning *",
            [id, decision.status, by, decision.now, decision.reason ?? null],
        );

        if (changed[0] !== undefined)
        {
            return toListing(changed[0]);
        }

        const exists = (await rows<{ id: string }>("select id from os.skill_listing where id = $1", [id]))[0];

        return exists === undefined ? undefined : "not-submitted";
    },
    withdrawSkillListing: async (tenantId, id, now) =>
    {
        if (!UUID.test(id))
        {
            return undefined;
        }

        const changed = await rows<ListingRow>(
            "update os.skill_listing set status = 'withdrawn', decided_at = $3 where id = $1 and publisher_tenant_id = $2 and status in ('submitted', 'published') returning *",
            [id, tenantId, now],
        );

        return changed[0] === undefined ? undefined : toListing(changed[0]);
    },
    addSkillListing: async (tenantId, listingId, now) =>
    {
        if (!UUID.test(listingId))
        {
            return false;
        }

        const added = await rows<{ listing_id: string }>(
            `insert into os.skill_listing_add (listing_id, tenant_id, added_at)
             select id, $2, $3 from os.skill_listing where id = $1 and status = 'published'
             on conflict do nothing returning listing_id`,
            [listingId, tenantId, now],
        );

        return added.length > 0;
    },
    removeSkillListingAdd: async (tenantId, listingId) =>
    {
        if (!UUID.test(listingId))
        {
            return false;
        }

        return (await rows<{ listing_id: string }>("delete from os.skill_listing_add where tenant_id = $1 and listing_id = $2 returning listing_id", [tenantId, listingId])).length > 0;
    },
    listTenantSkillAdds: async (tenantId) => (await rows<{ listing_id: string }>("select listing_id from os.skill_listing_add where tenant_id = $1 order by added_at", [tenantId])).map((row) => row.listing_id),
    countSkillListingAdds: async (listingIds) =>
    {
        const ids = listingIds.filter((id) => UUID.test(id));

        if (ids.length === 0)
        {
            return {};
        }

        const found = await rows<{ listing_id: string; adds: string }>("select listing_id, count(*) as adds from os.skill_listing_add where listing_id = any($1::uuid[]) group by listing_id", [ids]);

        return Object.fromEntries(found.map((row) => [row.listing_id, Number(row.adds)]));
    },
});
