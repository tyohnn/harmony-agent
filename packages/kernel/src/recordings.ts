import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { decodeRecording, encodeLine, samePrompt, type Places, type Recording, type RecordingEntry, type RecordingHeader } from "@os-playground/session";

/**
 * 녹취 파일. 저장소의 `recordings/` 에 `<날짜>-<시각>.jsonl` 로 쌓이고 커밋한다. 테스트의 재료다.
 *
 * ⚠ 같은 말의 녹취가 여럿이면 파일 이름이 가장 늦은 것을 쓴다. 다시 뜬 녹취가 지난 것을 이긴다.
 */
export const recordingsDir = (root: string): string => join(root, "recordings");

export const findRecording = (prompt: string, places: Places): Recording | undefined =>
{
    const dir = recordingsDir(places.root);

    if (!existsSync(dir))
    {
        return undefined;
    }

    const found = readdirSync(dir)
        .filter((name) => name.endsWith(".jsonl"))
        .sort()
        .reverse()
        .map((name) => decodeRecording(readFileSync(join(dir, name), "utf8"), places))
        .find((result) => result.ok && samePrompt(result.recording.header, prompt));

    return found !== undefined && found.ok ? found.recording : undefined;
};

const stamp = (date: Date): string => date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/** 새 녹취를 연다. 돌려준 함수로 사건을 한 줄씩 더한다 */
export const openRecorder = (header: RecordingHeader, places: Places, now: Date): ((entry: RecordingEntry) => void) =>
{
    const dir = recordingsDir(places.root);
    const file = join(dir, `${stamp(now)}.jsonl`);

    mkdirSync(dir, { recursive: true });
    appendFileSync(file, `${encodeLine(header, places)}\n`);

    return (entry) => appendFileSync(file, `${encodeLine(entry, places)}\n`);
};
