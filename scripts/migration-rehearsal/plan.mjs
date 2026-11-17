/**
 * 리허설의 상수와 판정. 어느 스키마를 받고 어느 것을 모양만 세우나, 마이그레이션 밖에서 생긴 것(drift)을 무엇으로 선택하나,
 * 스냅샷을 언제 다시 뜨나
 */

import { createHash } from "node:crypto";

import config from "../pr-check.config.mjs";

/**
 * 리허설이 데이터를 받아 오는 원격 DB 의 Supabase 프로젝트 ref(`pr-check.config.mjs` 의 `rehearsal.projectRef`).
 * 운영 DB 가 아니라 운영과 같은 마이그레이션을 받는 스테이징 · 브랜치를 적는다. null 이면 리허설을 쓰지 않는다
 */
export const REMOTE_REF = config.rehearsal?.projectRef ?? null;

export const REHEARSAL_DB = "rehearsal";

const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** 행을 받지 않고 모양만 세우는 스키마 */
export const STRUCTURE_ONLY_SCHEMAS = new Set(config.rehearsal?.structureOnlySchemas ?? []);

/** 스냅샷과 drift 비교에서 아예 빼는 스키마. Supabase 와 확장이 저마다 관리한다 */
export const SYSTEM_SCHEMAS = new Set(["pg_catalog", "information_schema", "pg_toast", "extensions", "graphql", "graphql_public",
    "realtime", "_realtime", "vault", "pgsodium", "pgsodium_masks", "net", "supabase_functions", "supabase_migrations", "cron",
    "pgbouncer", "pgmq", "topology", "tiger", "tiger_data"]);

/**
 * auth · storage 에서 행을 받는 표. 나머지(세션 · 토큰 · 감사 기록)는 받지 않는다. 우리 표가 외래 키로 가리키는 것은
 * 사용자와 버킷 · 객체뿐이다
 */
export const SUPABASE_DATA_TABLES = new Set(["auth.users", "auth.identities", "storage.buckets", "storage.objects"]);

// ---------------------------------------------------------------------------------------------------------------------------------
// 마이그레이션 밖에서 생긴 것(drift)
// ---------------------------------------------------------------------------------------------------------------------------------

const objectKey = (object) => `${object.kind}:${object.schema}.${object.name}${object.args === undefined ? "" : `(${object.args})`}`;

/**
 * 원격에는 있고 리허설 바탕(DB 의 마이그레이션을 다시 부은 DB)에는 없는 것을 선택한다. 세울 차례로 늘어놓는데, 스키마 ·
 * 함수 · 표가 먼저이고 뷰는 다른 뷰를 읽으면 읽히는 쪽이 먼저다. `remote` 의 뷰는 `reads`(읽는 관계의 `schema.name` 목록)를 갖는다.
 * `extra` 는 반대로 바탕에만 있는 것이다. 누가 원격에서 손으로 삭제한 것이라 경고로만 쓴다
 */
export const driftObjects = (remote, local) =>
{
    const localKeys = new Set(local.map(objectKey));
    const remoteKeys = new Set(remote.map(objectKey));
    const missing = remote.filter((object) => !localKeys.has(objectKey(object)));
    const rank = { schema: 0, type: 1, table: 2, function: 3 };
    const ordered = missing.filter((object) => object.kind !== "view").sort((a, b) => rank[a.kind] - rank[b.kind]);
    const views = missing.filter((object) => object.kind === "view");
    const placed = new Set();
    const pendingViews = new Set(views.map((view) => `${view.schema}.${view.name}`));

    while (views.some((view) => !placed.has(`${view.schema}.${view.name}`)))
    {
        const ready = views.filter((view) =>
            !placed.has(`${view.schema}.${view.name}`)
            && (view.reads ?? []).every((name) => !pendingViews.has(name) || placed.has(name) || name === `${view.schema}.${view.name}`));

        // 서로를 읽는 뷰처럼 풀 수 없는 턴은 남은 것을 그대로 뒤에 붙인다. 세울 때 실패하면 보고에 남는다
        const batch = ready.length > 0 ? ready : views.filter((view) => !placed.has(`${view.schema}.${view.name}`));

        for (const view of batch)
        {
            placed.add(`${view.schema}.${view.name}`);
            ordered.push(view);
        }
    }

    return { missing: ordered, extra: local.filter((object) => object.kind !== "schema" && !remoteKeys.has(objectKey(object))) };
};

// ---------------------------------------------------------------------------------------------------------------------------------
// 스냅샷의 신선도
// ---------------------------------------------------------------------------------------------------------------------------------

export const ledgerHash = (versions) => createHash("sha256").update([...versions].sort().join("\n")).digest("hex").slice(0, 16);

/** 받은 지 24시간 안이고 원격의 DB 가 그대로면 다시 받지 않는다 */
export const snapshotFresh = (meta, now, currentLedgerHash) =>
    meta !== null
    && meta.ledgerHash === currentLedgerHash
    && now - Date.parse(meta.takenAt) < SNAPSHOT_MAX_AGE_MS;
