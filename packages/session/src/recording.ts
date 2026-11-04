import { Option, Schema } from "effect";

import { SessionEvent } from "./events";

/**
 * 녹취. 실물로 돈 세션에서 일어난 일을 차례대로 적은 JSONL 이다. 첫 줄은 머리이고 나머지는 사건 한 줄씩이다.
 *
 * ⚠ **작업 폴더와 저장소의 절대 경로를 `{{cwd}}` · `{{root}}` 로 바꿔 적는다.** 세션마다 작업 폴더가 다르므로 경로를
 *    그대로 적으면 재생한 화면에 녹취를 뜬 날의 폴더가 보이고, 저장소의 경로는 녹취를 뜬 컴퓨터에서만 뜻이 있다.
 *    읽을 때 지금의 경로로 되돌린다. 작업 폴더를 먼저 바꾼다. 작업 폴더가 저장소 안에 있어도 경로가 둘로 갈리지 않는다.
 * ⚠ `raw` 는 커널이 사건으로 옮기기 전의 SDK 메시지다. 재생은 이 칸을 읽지 않는다. 실물과 흉내가 어디서 어긋났는지
 *    나중에 대조하려고 남긴다.
 */
export const CWD = "{{cwd}}";

export const ROOT = "{{root}}";

/** 녹취에서 자리표시로 바꿀 경로 */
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

/** 녹취 전체를 읽는다. 첫 줄이 머리가 아니거나 읽지 못하는 줄이 있으면 몇째 줄인지 알린다 */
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
        return { ok: false, reason: "첫 줄이 녹취의 머리가 아니에요" };
    }

    const entries = rest.flatMap((line) => (line.kind === "event" ? [line] : []));

    return { ok: true, recording: { header: first, entries } };
};

/** 녹취와 지금 보낸 말이 같은 말인지. 앞뒤 공백만 무시한다 */
export const samePrompt = (header: RecordingHeader, prompt: string): boolean => header.prompt.trim() === prompt.trim();
