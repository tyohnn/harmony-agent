import type { LedgerState } from "./ledger";
import type { SkillListing, SkillListingStore } from "./store-skill-listings";

/** 메모리 DB 의 스킬 추가 한 줄. Postgres 의 `os.skill_listing_add` 와 같은 칸이다 */
export interface StoredSkillAdd
{
    readonly listingId: string;
    readonly tenantId: string;
    readonly at: string;
}

const copy = (listing: SkillListing): SkillListing => ({ ...listing, files: listing.files.map((file) => ({ ...file })), categories: [...listing.categories] });

/** 메모리 DB 의 독립 스킬 게시. Postgres 의 부분 유일 색인(`skill_listing_one_active`)처럼 스킬마다 활성 줄 하나만 둔다 */
export const memorySkillListings = (state: LedgerState, save: () => void): SkillListingStore =>
{
    const rows = (): ReadonlyArray<SkillListing> => Object.values(state.skillListings);

    return {
        submitSkillListing: async (tenantId, input) =>
        {
            if (rows().some((row) => row.publisherTenantId === tenantId && row.sourceSkillId === input.sourceSkillId && (row.status === "submitted" || row.status === "published")))
            {
                return "exists";
            }

            const made: SkillListing = {
                id: input.id,
                publisherTenantId: tenantId,
                sourceSkillId: input.sourceSkillId,
                name: input.name,
                description: input.description,
                version: input.version,
                files: input.files,
                categories: input.categories,
                status: "submitted",
                submittedBy: input.submittedBy,
                submittedAt: input.now,
            };

            state.skillListings[made.id] = made;
            save();

            return copy(made);
        },
        listSkillListings: async (status) => rows().filter((row) => row.status === status).sort((left, right) => left.submittedAt.localeCompare(right.submittedAt)).map(copy),
        listTenantSkillListings: async (tenantId) => rows().filter((row) => row.publisherTenantId === tenantId).sort((left, right) => left.submittedAt.localeCompare(right.submittedAt)).map(copy),
        getSkillListing: async (id) =>
        {
            const found = state.skillListings[id];

            return found === undefined ? undefined : copy(found);
        },
        decideSkillListing: async (id, decision) =>
        {
            const found = state.skillListings[id];

            if (found === undefined)
            {
                return undefined;
            }

            if (found.status !== "submitted")
            {
                return "not-submitted";
            }

            const next: SkillListing = { ...found, status: decision.status, decidedBy: decision.by, decidedAt: decision.now, ...(decision.reason === undefined ? {} : { reason: decision.reason }) };

            state.skillListings[id] = next;
            save();

            return copy(next);
        },
        withdrawSkillListing: async (tenantId, id, now) =>
        {
            const found = state.skillListings[id];

            if (found === undefined || found.publisherTenantId !== tenantId || (found.status !== "submitted" && found.status !== "published"))
            {
                return undefined;
            }

            const next: SkillListing = { ...found, status: "withdrawn", decidedAt: now };

            state.skillListings[id] = next;
            save();

            return copy(next);
        },
        addSkillListing: async (tenantId, listingId, now) =>
        {
            if (state.skillListings[listingId]?.status !== "published" || state.skillListingAdds.some((add) => add.listingId === listingId && add.tenantId === tenantId))
            {
                return false;
            }

            state.skillListingAdds.push({ listingId, tenantId, at: now });
            save();

            return true;
        },
        removeSkillListingAdd: async (tenantId, listingId) =>
        {
            const before = state.skillListingAdds.length;

            state.skillListingAdds = state.skillListingAdds.filter((add) => !(add.listingId === listingId && add.tenantId === tenantId));
            save();

            return state.skillListingAdds.length < before;
        },
        listTenantSkillAdds: async (tenantId) => state.skillListingAdds.filter((add) => add.tenantId === tenantId).map((add) => add.listingId),
        countSkillListingAdds: async (listingIds) =>
        {
            const out: Record<string, number> = {};

            for (const add of state.skillListingAdds)
            {
                if (listingIds.includes(add.listingId))
                {
                    out[add.listingId] = (out[add.listingId] ?? 0) + 1;
                }
            }

            return out;
        },
    };
};
