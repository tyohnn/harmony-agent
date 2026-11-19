import type { AppSubmission, AppVersion } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import type { MarketplaceStore } from "./store-marketplace";

/**
 * 메모리 DB 의 앱 패키지 · 버전 · 제출 · 심사의 이벤트 · 스토어의 목록(7c-2 ~ 7c-4). 조직을 가리지 않는 전역 표다.
 *
 * ⚠ Postgres 의 유일 제약(앱 번호 하나에 묶음 하나 · 묶음과 해시 · 버전 하나에 제출 하나 · 묶음 하나에 목록 하나)과 같은 규칙을 여기서 지킨다.
 * ⚠ 턴은 Postgres 와 같게 세운다. 같은 때면 번호의 바이트 차례다.
 */
export type AppStoreMethods =
    | "saveBundle" | "getBundle" | "bundleByAppId" | "listBundles"
    | "addVersion" | "getVersion" | "listVersions" | "deleteVersion" | "getReviewDraft" | "saveReviewDraft" | "listVersionInstallations"
    | "saveSubmission" | "getSubmission" | "submissionOfVersion" | "listSubmissions" | "addReviewEvent" | "listReviewEvents"
    | "saveListing" | "getListing" | "listingBySlug" | "listingOfBundle" | "listListings" | "countListingInstalls";

const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** 최근 것이 앞, 같은 때면 번호의 바이트 차례 */
const newestFirst = <T extends { readonly id: string; readonly createdAt: string }>(left: T, right: T): number => byteOrder(right.createdAt, left.createdAt) || byteOrder(left.id, right.id);

const clone = <T>(value: T | undefined): T | undefined => (value === undefined ? undefined : structuredClone(value));

export const memoryAppStore = (state: LedgerState, save: () => void): Pick<MarketplaceStore, AppStoreMethods> => ({
    saveBundle: async (bundle) =>
    {
        const taken = Object.values(state.appBundles).find((row) => row.appId === bundle.appId && row.id !== bundle.id);

        if (taken !== undefined)
        {
            return { ok: false, reason: "app-id-taken" };
        }

        const found = state.appBundles[bundle.id];
        const record = found ?? { id: bundle.id, appId: bundle.appId, publisherId: bundle.publisherId, createdAt: bundle.now };

        state.appBundles[bundle.id] = record;
        save();

        return { ok: true, bundle: structuredClone(record) };
    },
    getBundle: async (id) => clone(state.appBundles[id]),
    bundleByAppId: async (appId) => clone(Object.values(state.appBundles).find((row) => row.appId === appId)),
    listBundles: async (publisherId) =>
        Object.values(state.appBundles).filter((row) => row.publisherId === publisherId).sort((left, right) => byteOrder(left.appId, right.appId)).map((row) => structuredClone(row)),

    addVersion: async (version) =>
    {
        if (state.appBundles[version.bundleId] === undefined)
        {
            return undefined;
        }

        const same = Object.values(state.appVersions).find((row) => row.bundleId === version.bundleId && row.hash === version.hash);

        if (same !== undefined)
        {
            return { version: structuredClone(same), created: false };
        }

        const { now, ...fields } = version;
        const record: AppVersion = { ...structuredClone(fields), createdAt: now };

        state.appVersions[record.id] = record;
        save();

        return { version: structuredClone(record), created: true };
    },
    getVersion: async (id) => clone(state.appVersions[id]),
    listVersions: async (bundleId) => Object.values(state.appVersions).filter((row) => row.bundleId === bundleId).sort(newestFirst).map((row) => structuredClone(row)),
    deleteVersion: async (id) =>
    {
        const pointed = Object.values(state.appSubmissions).some((row) => row.versionId === id) || Object.values(state.appListings).some((row) => row.versionId === id);

        if (state.appVersions[id] === undefined || pointed)
        {
            return false;
        }

        delete state.appVersions[id];
        delete state.appReviewDrafts[id];
        save();

        return true;
    },
    getReviewDraft: async (versionId) => clone(state.appReviewDrafts[versionId]),
    saveReviewDraft: async (draft) =>
    {
        if (state.appVersions[draft.versionId] === undefined)
        {
            return undefined;
        }

        const { now, ...fields } = draft;
        const record = { ...structuredClone(fields), updatedAt: now };

        state.appReviewDrafts[draft.versionId] = record;
        save();

        return structuredClone(record);
    },
    listVersionInstallations: async (versionId) =>
        Object.values(state.personApps)
            .filter((row) => row.source?.kind === "version" && row.source.versionId === versionId)
            .map((row) => ({ tenantId: row.tenantId, userId: row.userId ?? "", appId: row.manifest.id })),

    saveSubmission: async (submission) =>
    {
        const { now, ...fields } = submission;
        const record: AppSubmission = { ...structuredClone(fields), createdAt: state.appSubmissions[submission.id]?.createdAt ?? now, updatedAt: now };

        state.appSubmissions[record.id] = record;
        save();

        return structuredClone(record);
    },
    getSubmission: async (id) => clone(state.appSubmissions[id]),
    submissionOfVersion: async (versionId) => clone(Object.values(state.appSubmissions).find((row) => row.versionId === versionId)),
    listSubmissions: async (filter = {}) =>
        Object.values(state.appSubmissions)
            .filter((row) => (filter.bundleId === undefined || row.bundleId === filter.bundleId) && (filter.statuses === undefined || filter.statuses.includes(row.status)))
            .sort(newestFirst)
            .map((row) => structuredClone(row)),
    addReviewEvent: async (event) =>
    {
        state.reviewEvents[event.submissionId] = [...(state.reviewEvents[event.submissionId] ?? []), structuredClone(event)];
        save();

        return structuredClone(event);
    },
    listReviewEvents: async (submissionId) => (state.reviewEvents[submissionId] ?? []).map((event) => structuredClone(event)),

    saveListing: async (listing) =>
    {
        const found = Object.values(state.appListings).find((row) => row.bundleId === listing.bundleId);
        const { now, ...fields } = listing;
        const record = { ...fields, id: found?.id ?? listing.id, publishedAt: found?.publishedAt ?? now, updatedAt: now };

        state.appListings[record.id] = record;
        save();

        return structuredClone(record);
    },
    getListing: async (id) => clone(state.appListings[id]),
    listingBySlug: async (slug) => clone(Object.values(state.appListings).find((row) => row.slug === slug)),
    listingOfBundle: async (bundleId) => clone(Object.values(state.appListings).find((row) => row.bundleId === bundleId)),
    listListings: async () =>
        Object.values(state.appListings).sort((left, right) => byteOrder(left.publishedAt, right.publishedAt) || byteOrder(left.id, right.id)).map((row) => structuredClone(row)),
    countListingInstalls: async (listingId) =>
        Object.values(state.personApps).filter((row) => row.source?.kind === "listing" && row.source.listingId === listingId).length,
});
