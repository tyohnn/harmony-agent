import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { decodeRecording, encodeLine, samePrompt, splitTurns, type Places, type RecordedTurn, type Recording, type RecordingEntry, type RecordingHeader } from "@os-playground/session";

import { sameSaid } from "./wake-text";

/**
 * 녹화 파일. 저장소의 `recordings/` 에 `<날짜>-<시각>.jsonl` 로 쌓이고 커밋한다. 테스트의 재료다.
 *
 * ⚠ 같은 말의 녹화가 여럿이면 파일 이름이 가장 늦은 것을 쓴다. 다시 녹화한 것이 지난 것을 이긴다.
 */
export const recordingsDir = (root: string): string => join(root, "recordings");

/**
 * 실물 세션을 녹화로 적는가. `KERNEL_RECORD` 가 `on` · `off` 면 그대로, 없으면 로컬에서만 적는다.
 *
 * ⚠ 운영(Vercel)은 적지 않는다. 녹화는 저장소에 커밋하는 테스트의 재료라 운영에서 쌓을 이유가 없고, 함수의 저장소 자리(`/var/task`)는
 *    읽기 전용이라 `recordings/` 를 만들다 세션이 열리지 않았다(2026-11-08, `mkdir '/var/task/recordings'` ENOENT).
 */
export const recordsTurns = (env: NodeJS.ProcessEnv = process.env): boolean =>
{
    switch (env.KERNEL_RECORD)
    {
        case "on":
            return true;
        case "off":
            return false;
        default:
            return env.VERCEL === undefined;
    }
};

/** 녹화 모두. 파일 이름이 늦은 것이 먼저다 */
const allRecordings = (places: Places): ReadonlyArray<Recording> =>
{
    const dir = recordingsDir(places.root);

    if (!existsSync(dir))
    {
        return [];
    }

    return readdirSync(dir)
        .filter((name) => name.endsWith(".jsonl"))
        .sort()
        .reverse()
        .flatMap((name) =>
        {
            const result = decodeRecording(readFileSync(join(dir, name), "utf8"), places);

            return result.ok ? [result.recording] : [];
        });
};

export const findRecording = (prompt: string, places: Places): Recording | undefined =>
    allRecordings(places).find((recording) => samePrompt(recording.header, prompt));

/**
 * 같은 말의 녹화 턴을 찾는다(10c-5). 코디네이터의 채널 세션은 채널마다 하나라 사람의 메시지 · 전한 말 · 알림으로 실행한 턴이 어떤 차례로 올지
 * 모른다. 그래서 세션의 첫 메시지가 아니라 턴마다 그 말로 녹화를 찾는다.
 *
 * ⚠ 같은 말이 여러 번 오면(알림으로 실행한 턴은 항상 같은 말이다) 이 세션에서 몇 번째로 온 그 말인지(`occurrence`, 0 부터)로 녹화의 같은 말
 *    턴을 선택한다. 그만큼 그 말이 든 녹화가 없으면 그 말이 든 가장 늦은 녹화의 마지막 턴을 다시 쓴다.
 * ⚠ 이 세션이 앞서 받은 말(`earlier`)이 모두 든 녹화를 먼저 선택한다(2026-11-06). 실행한 턴의 말은 채널마다 같아서, 뒤에 녹화한 다른 채널의 녹화가
 *    앞 녹화의 그 턴을 가로챘다. 그런 녹화가 없으면 위와 같이 선택한다.
 */
export const findTurn = (said: string, occurrence: number, places: Places, earlier: ReadonlyArray<string> = []): RecordedTurn | undefined =>
{
    const recordings = allRecordings(places).map(splitTurns);
    const known = earlier.map((text) => text.trim()).filter((text) => text !== "" && !sameSaid(text, said));
    const sameSession = known.length === 0 ? [] : recordings.filter((turns) => known.every((text) => turns.some((turn) => sameSaid(turn.said, text))));
    const pick = (candidates: ReadonlyArray<ReadonlyArray<RecordedTurn>>): RecordedTurn | undefined =>
    {
        const matches = candidates.map((turns) => turns.filter((turn) => sameSaid(turn.said, said))).filter((turns) => turns.length > 0);

        return matches.find((turns) => turns.length > occurrence)?.[occurrence] ?? matches[0]?.at(-1);
    };

    return pick(sameSession) ?? pick(recordings);
};

/**
 * 이번 턴(`index`, 0 부터)에 재생할 녹화 턴. 코디네이터의 채널 세션과 DM 세션(`byTurn`)은 이번 말로(`findTurn`), 그 밖의 세션은 첫 메시지의 녹화에서
 * 그 턴으로 찾는다. 찾을 녹화가 없으면 `missing`, 녹화가 거기서 끝나면 `undefined` 다. `said` 는 지금 턴의 말까지 이 세션에서 온 말이다.
 */
export const recordedTurn = (session: { readonly prompt: string; readonly places: Places; readonly said: ReadonlyArray<string>; readonly byTurn?: boolean }, index: number): RecordedTurn | "missing" | undefined =>
{
    const text = session.said.at(-1) ?? session.prompt;

    if (session.byTurn === true)
    {
        return findTurn(text, Math.max(session.said.filter((each) => sameSaid(each, text)).length - 1, 0), session.places, session.said.slice(0, -1)) ?? "missing";
    }

    const recording = findRecording(session.prompt, session.places);

    return recording === undefined ? "missing" : splitTurns(recording)[index];
};

const stamp = (date: Date): string => date.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/** 새 녹화를 연다. 돌려준 함수로 이벤트를 한 줄씩 더한다 */
export const openRecorder = (header: RecordingHeader, places: Places, now: Date): ((entry: RecordingEntry) => void) =>
{
    const dir = recordingsDir(places.root);
    const file = join(dir, `${stamp(now)}.jsonl`);

    mkdirSync(dir, { recursive: true });
    appendFileSync(file, `${encodeLine(header, places)}\n`);

    return (entry) => appendFileSync(file, `${encodeLine(entry, places)}\n`);
};
