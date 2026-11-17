import { freshEntries, type TranscriptEntry, type TranscriptStore } from "@os-playground/agents";

import type { Database } from "./postgres-db";

/**
 * Postgres DB 의 SDK 대화 기록(`os.sdk_transcript`, `20261106008100`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 와 세션으로 좁힌다. 그 조직의 세션이 아니면 넣는 줄이 없고 쓰기는 `false` 다.
 * ⚠ 같은 `uuid` 는 유일 색인(`sdk_transcript_uuid`)이 막고 `on conflict do nothing` 으로 건너뛴다. 그룹 안의 겹친 줄은 넣기 전에 하나로 줄인다.
 * ⚠ 턴은 `seq` 다. 한 그룹의 줄은 받은 턴(`ordinality`)대로 넣는다.
 * ⚠ 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 묻기 전에 걸러 없는 것으로 답한다.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const postgresTranscripts = ({ rows }: Database): TranscriptStore => ({
    appendTranscript: async (tenantId, sessionId, key, entries) =>
    {
        if (!UUID.test(sessionId))
        {
            return false;
        }

        const [session] = await rows<{ id: string }>("select id from os.session where tenant_id = $1 and id = $2", [tenantId, sessionId]);

        if (session === undefined)
        {
            return false;
        }

        // ⚠ 같은 그룹 안에서 겹친 `uuid` 는 앞의 것만 남긴다. 한 질의 안에서 같은 줄을 두 번 넣으면 `on conflict` 가 그 둘을 비교하지 못한다
        const kept = freshEntries([], entries);

        if (kept.length > 0)
        {
            await rows(
                `insert into os.sdk_transcript (session_id, tenant_id, sdk_session_id, subpath, uuid, entry)
                 select $1, $2, $3, $4, line.entry ->> 'uuid', line.entry
                 from jsonb_array_elements($5::jsonb) with ordinality as line (entry, position)
                 order by line.position
                 on conflict (session_id, sdk_session_id, subpath, uuid) where uuid is not null do nothing`,
                [sessionId, tenantId, key.sdkSessionId, key.subpath ?? "", JSON.stringify(kept)],
            );
        }

        return true;
    },
    loadTranscript: async (tenantId, sessionId, key) =>
    {
        if (!UUID.test(sessionId))
        {
            return undefined;
        }

        const found = await rows<{ entry: TranscriptEntry }>(
            "select entry from os.sdk_transcript where tenant_id = $1 and session_id = $2 and sdk_session_id = $3 and subpath = $4 order by seq",
            [tenantId, sessionId, key.sdkSessionId, key.subpath ?? ""],
        );

        return found.length === 0 ? undefined : found.map((row) => row.entry);
    },
    hasTranscript: async (tenantId, sessionId) =>
        UUID.test(sessionId) && (await rows<{ found: boolean }>("select exists (select 1 from os.sdk_transcript where tenant_id = $1 and session_id = $2) as found", [tenantId, sessionId]))[0]?.found === true,
});
