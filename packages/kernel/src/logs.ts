import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { decodeRecording, encodeLine, type Places, type Recording, type RecordingEntry, type RecordingHeader } from "@os-playground/session";

/**
 * 세션 기록. 모든 세션(실물이든 재생이든)의 사건을 녹취와 같은 형식으로 `.sessions/log/<세션 번호>.jsonl` 에 남긴다.
 * 창의 서버가 다시 떠도 세션 목록과 지난 대화가 여기서 돌아온다.
 *
 * ⚠ 커밋하지 않는다(`.sessions/`). 커밋하는 것은 실물 세션의 녹취(`recordings/`)다.
 * ⚠ 작업 폴더의 경로는 세션마다 정해지므로(`workspace.ts`) 기록을 읽을 때 그 세션의 폴더로 되돌린다.
 */
export const logsDir = (root: string): string => join(root, ".sessions", "log");

const logFile = (root: string, id: string): string => join(logsDir(root), `${id}.jsonl`);

export const hasLog = (root: string, id: string): boolean => /^[0-9a-f-]{36}$/.test(id) && existsSync(logFile(root, id));

export const openLog = (places: Places, id: string, header: RecordingHeader): ((entry: RecordingEntry) => void) =>
{
    mkdirSync(logsDir(places.root), { recursive: true });

    const file = logFile(places.root, id);

    if (!existsSync(file))
    {
        appendFileSync(file, `${encodeLine(header, places)}\n`);
    }

    return (entry) => appendFileSync(file, `${encodeLine(entry, places)}\n`);
};

export const readLog = (places: Places, id: string): Recording | undefined =>
{
    const result = decodeRecording(readFileSync(logFile(places.root, id), "utf8"), places);

    return result.ok ? result.recording : undefined;
};

/** 세션 목록의 한 줄 */
export interface SessionSummary
{
    readonly id: string;
    readonly title: string;
    readonly startedAt: string;
}

/** 기록이 있는 세션을 늦게 연 것부터 늘어놓는다. 읽지 못하는 기록은 건너뛴다 */
export const listLogs = (root: string, places: (id: string) => Places): ReadonlyArray<SessionSummary> =>
{
    if (!existsSync(logsDir(root)))
    {
        return [];
    }

    return readdirSync(logsDir(root))
        .filter((name) => name.endsWith(".jsonl"))
        .map((name) => name.slice(0, -".jsonl".length))
        .flatMap((id) =>
        {
            const header = readLog(places(id), id)?.header;

            return header === undefined ? [] : [{ id, title: header.prompt, startedAt: header.recordedAt }];
        })
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
};
