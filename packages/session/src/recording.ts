import { Option, Schema } from "effect";

import { SessionEvent } from "./events";

/**
 * 녹화. 실물로 실행된 세션에서 일어난 일을 차례대로 적은 JSONL 이다. 첫 줄은 머리이고 나머지는 이벤트 한 줄씩이다.
 *
 * ⚠ **작업 폴더와 저장소의 절대 경로를 `{{cwd}}` · `{{root}}` 로 바꿔 적는다.** 세션마다 작업 폴더가 다르므로 경로를
 *    그대로 적으면 재생한 화면에 녹화를 뜬 날의 폴더가 보이고, 저장소의 경로는 녹화를 뜬 컴퓨터에서만 뜻이 있다.
 *    읽을 때 지금의 경로로 되돌린다. 작업 폴더를 먼저 바꾼다. 작업 폴더가 저장소 안에 있어도 경로가 둘로 갈리지 않는다.
 * ⚠ `raw` 는 커널이 이벤트로 옮기기 전의 SDK 메시지다. 재생은 이 칸을 읽지 않는다. 실물과 흉내가 어디서 어긋났는지
 *    나중에 대조하려고 남긴다.
 */
export const CWD = "{{cwd}}";

export const ROOT = "{{root}}";

/** 녹화에서 자리표시로 바꿀 경로 */
export interface Places
{
    readonly cwd: string;
    readonly root: string;
}

export const RecordingHeader = Schema.Struct({
    kind: Schema.Literal("header"),
    version: Schema.Literal(1),
    prompt: Schema.String,
    model: Schema.String,
    recordedAt: Schema.String,
    sdkVersion: Schema.String,
    /** 이 세션이 실물로 실행됐는지 녹화를 재생했는지. 세션 기록(`.sessions/log`)에만 적는다 */
    mode: Schema.optionalKey(Schema.Literals(["real", "replay"])),
    /**
     * 코디네이터의 채널 세션이면 그 채널(`project:<번호>`, 2026-11-20 전의 녹화는 `team:<번호>` 도). 채널마다 하나다(10c-5). `day` 는 채널마다 하루에 하나이던 때(10c-4)의
     * 세션에만 있는 옛 칸이다(그 채널의 시간대로 센 `2026-11-05`). `mode` 처럼 세션 기록에만 적고 녹화 파일에는 적지 않는다
     */
    channel: Schema.optionalKey(Schema.Struct({ key: Schema.String, day: Schema.optionalKey(Schema.String) })),
    /**
     * 고용한 에이전트의 세션이면 연 때 그 고용한 에이전트의 컴퓨터가 뜬 환경과 그 설정(13단계)의 지문(설정 글의 SHA-256 앞 12자리)과 뜬 때. 컴퓨터를 다시 띄운
     * 뒤에도 이 세션이 어느 설정으로 실행됐는지 가린다. 고용한 에이전트가 다른 환경을 가리켜도 재시작 전에는 뜬 환경이라 세션 기록의 환경과 다를 수
     * 있다. `mode` 처럼 세션 기록에만 적고 녹화 파일에는 적지 않는다
     */
    computer: Schema.optionalKey(Schema.Struct({ environmentId: Schema.String, spec: Schema.String, bootedAt: Schema.String })),
    /**
     * 고용한 에이전트의 세션이면 그 세션이 일하는 자리(고용한 에이전트 × 프로젝트 채널 · 팀 채널 · DM, 실행 구조 C-3). 작업 폴더가 그 자리의 디스크다. 자리를 나누기 전에 연
     * 세션에는 없고, 그 세션은 옛 홈 폴더에서 이어 간다. `mode` 처럼 세션 기록에만 적고 녹화 파일에는 적지 않는다
     */
    seat: Schema.optionalKey(Schema.String),
    /**
     * 고용한 에이전트와 사람 사이의 DM 세션이면 `true`(2026-11-08). (고용한 에이전트, 사람)마다 하나이고 끊지 않는 대화라, 재생은 코디네이터의 채널 세션처럼 턴마다
     * 같은 말의 녹화 턴을 찾는다. `mode` 처럼 세션 기록에만 적고 녹화 파일에는 적지 않는다
     */
    dm: Schema.optionalKey(Schema.Literal(true)),
    /**
     * DM 스레드면 그 스레드가 선 DM 세션(`parent`)과 제목(2026-11-08). 같은 고용한 에이전트 · 같은 사람 · 같은 자리에서 실행되고, 끝나면 DM 세션에 알린다.
     * 사람이 DM 의 답에서 열었으면 그 답의 턴(`turn`, 0 부터)도 적는다. `mode` 처럼 세션 기록에만 적고 녹화 파일에는 적지 않는다
     */
    dmThread: Schema.optionalKey(Schema.Struct({ parent: Schema.String, title: Schema.String, turn: Schema.optionalKey(Schema.Number) })),
});

export type RecordingHeader = typeof RecordingHeader.Type;

export const RecordingEntry = Schema.Struct({
    kind: Schema.Literal("event"),
    at: Schema.Number,
    event: SessionEvent,
    raw: Schema.optionalKey(Schema.Unknown),
});

export type RecordingEntry = typeof RecordingEntry.Type;

const RecordingLine = Schema.fromJsonString(Schema.Union([RecordingHeader, RecordingEntry]));

export interface Recording
{
    readonly header: RecordingHeader;
    readonly entries: ReadonlyArray<RecordingEntry>;
}

export type RecordingResult =
    | { readonly ok: true; readonly recording: Recording }
    | { readonly ok: false; readonly reason: string };

/** JSON 문자열 안에 들어간 모양으로 바꾼다. 경로에 따옴표나 역슬래시가 있어도 JSON 이 깨지지 않게 한다 */
const asJsonText = (value: string): string => JSON.stringify(value).slice(1, -1);

const pairs = (places: Places): ReadonlyArray<readonly [string, string]> => [[asJsonText(places.cwd), CWD], [asJsonText(places.root), ROOT]];

export const encodeLine = (line: RecordingHeader | RecordingEntry, places: Places): string =>
    pairs(places).reduce((text, [path, mark]) => text.split(path).join(mark), JSON.stringify(line));

const restore = (text: string, places: Places): string =>
    pairs(places).reduce((line, [path, mark]) => line.split(mark).join(path), text);

const decodeLine = Schema.decodeUnknownOption(RecordingLine);

/** 녹화 전체를 읽는다. 첫 줄이 머리가 아니거나 읽지 못하는 줄이 있으면 몇째 줄인지 알린다 */
export const decodeRecording = (text: string, places: Places): RecordingResult =>
{
    const lines = text.split("\n").filter((line) => line.trim() !== "");
    const decoded = lines.map((line) => decodeLine(restore(line, places)));
    const broken = decoded.findIndex(Option.isNone);

    if (broken !== -1)
    {
        return { ok: false, reason: `${broken + 1}째 줄을 읽지 못했어요` };
    }

    const values = decoded.flatMap((line) => (Option.isSome(line) ? [line.value] : []));
    const [first, ...rest] = values;

    if (first === undefined || first.kind !== "header")
    {
        return { ok: false, reason: "첫 줄이 녹화의 머리가 아니에요" };
    }

    const entries = rest.flatMap((line) => (line.kind === "event" ? [line] : []));

    return { ok: true, recording: { header: first, entries } };
};

/** 녹화와 지금 보낸 메시지가 같은 말인지. 앞뒤 공백만 무시한다 */
export const samePrompt = (header: RecordingHeader, prompt: string): boolean => header.prompt.trim() === prompt.trim();

/** 녹화의 한 턴. 사람이 한 말과 그 말에 이어진 사건들이다 */
export interface RecordedTurn
{
    readonly said: string;
    readonly entries: ReadonlyArray<RecordingEntry>;
}

/**
 * 녹화를 사용자 메시지마다 차례로 자른다. 이어가기를 재생할 때 턴 하나씩 낸다.
 *
 * ⚠ 첫 메시지보다 앞에 적힌 이벤트가 있으면 첫 턴에 붙인다. 첫 메시지는 녹화의 머리에도 있다.
 */
export const splitTurns = (recording: Recording): ReadonlyArray<RecordedTurn> =>
{
    const turns: Array<{ said: string; entries: Array<RecordingEntry> }> = [];

    for (const entry of recording.entries)
    {
        if (entry.event.kind === "user.said")
        {
            turns.push({ said: entry.event.text, entries: [] });
            continue;
        }

        if (turns.length === 0)
        {
            turns.push({ said: recording.header.prompt, entries: [] });
        }

        turns.at(-1)?.entries.push(entry);
    }

    return turns;
};
