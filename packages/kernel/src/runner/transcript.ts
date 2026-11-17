import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { SessionKey, SessionStore, SessionStoreEntry } from "@anthropic-ai/claude-agent-sdk";

import type { FromRunner } from "./wire";

/**
 * 실행기 쪽의 대화 기록 옮겨 적기(SDK 의 `sessionStore`). SDK 가 디스크에 쓴 기록을 연결의 말로 서버에 맡기고, `resume` 할 때 서버의 DB 에서 받는다.
 *
 * ⚠ **실행기는 DB 를 호출하지 않는다.** 쓰기와 읽기를 모두 서버에 묻는다(`transcript.append` · `transcript.load`). 서버는 그 턴의 세션 아래에서만 읽고 쓴다.
 * ⚠ **이 경로가 생기기 전에 연 세션만 디스크의 기록을 올리고 그것으로 이어 간다.** 그 세션은 기록이 실행기 디스크(`~/.claude/projects`)에만 있다. SDK 는
 *    `load` 가 `null` 이면 그 세션을 찾지 못했다고 끝나므로(2026-11-06 에 0.3.318 로 확인), 서버가 「그 세션 아래 기록이 한 줄도 없다」(`legacy`)고 답할
 *    때만 디스크의 기록을 DB 에 올린 뒤 그대로 돌려준다. 기록이 이미 있는 세션에서 디스크로 가면, 실행기가 지난 턴에 꾸며 낸 세션 번호로 같은 디스크의
 *    남의 세션 기록을 이 세션으로 옮길 수 있다(보안 리뷰).
 * ⚠ 디스크의 기록은 나눠 올린다(`UPLOAD_BYTES`). 서버는 한 그룹의 바이트에 상한을 둔다(`../transcripts.ts`).
 * ⚠ 서버가 답하지 않으면 60초 뒤 던진다. SDK 는 쓰기를 세 번까지 다시 보내고, 끝내 못 적은 그룹은 버리고 턴은 그대로 실행된다(`SessionStore.append` 의 설명).
 */
const WAIT_MS = 60_000;

/** SDK 의 키 칸이 경로 밖으로 새지 않는지. 디스크를 읽을 때만 쓴다 */
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/;

const SAFE_SUBPATH = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/** 디스크의 기록을 올릴 때 한 그룹의 바이트(JSON 글자 수). 서버의 상한(`TRANSCRIPT_BYTES_LIMIT`)보다 작다 */
const UPLOAD_BYTES = 2_000_000;

/** 줄을 바이트 상한 안의 그룹으로 나눈다. 상한보다 큰 줄 하나는 그 줄만으로 한 그룹이다 */
export const chunkEntries = (entries: ReadonlyArray<SessionStoreEntry>, limit: number = UPLOAD_BYTES): Array<Array<SessionStoreEntry>> =>
    entries.reduce<{ readonly chunks: Array<Array<SessionStoreEntry>>; size: number }>((acc, entry) =>
    {
        const size = JSON.stringify(entry).length;
        const last = acc.chunks.at(-1);

        if (last === undefined || (last.length > 0 && acc.size + size > limit))
        {
            acc.chunks.push([entry]);
            acc.size = size;
        }
        else
        {
            last.push(entry);
            acc.size += size;
        }

        return acc;
    }, { chunks: [], size: 0 }).chunks;

/** 서버와 같은 검사다(`@os-playground/agents` 의 `isTranscriptEntry`). 실행기는 서버 모듈을 호출하지 않아 따로 둔다. 다르면 서버가 그룹 전체를 거절한다 */
const isEntry = (value: unknown): value is SessionStoreEntry =>
    typeof value === "object" && value !== null && !Array.isArray(value) && "type" in value && typeof value.type === "string" && (!("uuid" in value) || typeof value.uuid === "string");

/** 실행기 디스크의 기록 파일. SDK 의 설정 폴더(`CLAUDE_CONFIG_DIR` 또는 `~/.claude`)의 `projects/<프로젝트>/<세션>.jsonl` 이다. 키가 경로 밖을 가리키면 `undefined` 다 */
export const localTranscriptPath = (key: SessionKey, env: Readonly<Record<string, string | undefined>>): string | undefined =>
{
    const safe = SAFE_SEGMENT.test(key.projectKey) && SAFE_SEGMENT.test(key.sessionId) && !key.projectKey.startsWith(".") && !key.sessionId.startsWith(".")
        && (key.subpath === undefined || (SAFE_SUBPATH.test(key.subpath) && !key.subpath.split("/").some((part) => part.startsWith("."))));

    if (!safe)
    {
        return undefined;
    }

    const projects = join(env.CLAUDE_CONFIG_DIR ?? join(env.HOME ?? homedir(), ".claude"), "projects", key.projectKey);

    return key.subpath === undefined ? join(projects, `${key.sessionId}.jsonl`) : join(projects, key.sessionId, `${key.subpath}.jsonl`);
};

/** 디스크의 기록을 읽는다. 없거나 비었으면 `null` 이다. 쓰다 끊긴 줄은 버린다 */
export const readLocalTranscript = (path: string | undefined): Array<SessionStoreEntry> | null =>
{
    if (path === undefined || !existsSync(path))
    {
        return null;
    }

    const entries = readFileSync(path, "utf8").split("\n").filter((line) => line.trim() !== "").flatMap((line) =>
    {
        try
        {
            const parsed: unknown = JSON.parse(line);

            return isEntry(parsed) ? [parsed] : [];
        }
        catch
        {
            return [];
        }
    });

    return entries.length === 0 ? null : entries;
};

/** 서버에 묻는 핸들. 답은 `settle` 로 넣는다 */
/** 서버의 답. 쓰기는 적었는지, 읽기는 줄 · 없음(`null`) · 이 경로가 생기기 전에 연 세션이라 없음(`"legacy"`)이다 */
export type TranscriptAnswer = boolean | ReadonlyArray<unknown> | null | "legacy";

export interface TranscriptLink
{
    readonly store: SessionStore;
    readonly settle: (id: string, answer: TranscriptAnswer) => void;
}

export const transcriptLink = (send: (message: FromRunner) => void, env: Readonly<Record<string, string | undefined>>, newId: () => string): TranscriptLink =>
{
    const waiting = new Map<string, (answer: TranscriptAnswer) => void>();

    const ask = (message: (id: string) => FromRunner): Promise<TranscriptAnswer> =>
        new Promise((resolve, reject) =>
        {
            const id = newId();
            const timer = setTimeout(() =>
            {
                waiting.delete(id);
                reject(new Error("서버가 대화 기록의 질문에 답하지 않았어요"));
            }, WAIT_MS);

            waiting.set(id, (answer) =>
            {
                clearTimeout(timer);
                resolve(answer);
            });
            send(message(id));
        });

    const keyOf = (key: SessionKey): { readonly sdkSessionId: string; readonly subpath?: string } => ({ sdkSessionId: key.sessionId, ...(key.subpath === undefined ? {} : { subpath: key.subpath }) });

    const append = async (key: SessionKey, entries: Array<SessionStoreEntry>): Promise<void> =>
    {
        const saved = await ask((id) => ({ type: "transcript.append", id, key: keyOf(key), entries }));

        if (saved !== true)
        {
            throw new Error("서버가 대화 기록을 적지 못했어요");
        }
    };

    return {
        store: {
            append,
            load: async (key) =>
            {
                const answer = await ask((id) => ({ type: "transcript.load", id, key: keyOf(key) }));

                if (Array.isArray(answer) && answer.length > 0)
                {
                    return answer.filter(isEntry);
                }

                const local = answer === "legacy" ? readLocalTranscript(localTranscriptPath(key, env)) : null;

                if (local !== null)
                {
                    // ⚠ 올리지 못해도 디스크의 기록으로 이어 간다. DB 가 여전히 비어 있으면 다음 턴이 다시 올린다
                    try
                    {
                        for (const chunk of chunkEntries(local))
                        {
                            await append(key, chunk);
                        }
                    }
                    catch (error)
                    {
                        console.error(`[runner] 디스크의 대화 기록을 올리지 못했어요: ${error instanceof Error ? error.message : String(error)}`);
                    }
                }

                return local;
            },
        },
        settle: (id, answer) =>
        {
            waiting.get(id)?.(answer);
            waiting.delete(id);
        },
    };
};
