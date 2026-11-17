import { Result, Schema } from "effect";

import type { ChannelScope } from "./channel";
import { validTimezone } from "./cron";

/**
 * 채널 표기와 시각(10c). 채널을 모델과 주고받는 표기, 추정 토큰, 스레드의 제목, 채널의 시간대를 둔다.
 *
 * ⚠ **채널 요약(`.channel/요약.md`)과 날짜별 일지(`.channel/요약/<날짜>.md`)는 없앴다**(2026-11-06). 채널의 기억은 그 채널 공간의 `memory/` 이고,
 *    `MEMORY.md` 는 코디네이터만 메모리 도구로 고친다(`memory-folder.ts`). 없앤 요약은 처음 읽을 때 커널이 MEMORY.md 로 옮긴다.
 * - `.channel/설정.json`: 채널의 시간대 하나(10c-5). 브리핑의 말과 끝난 스레드의 알림에 시각을 적을 때 쓴다.
 *
 * ⚠ 스레드 하나의 상세 파일(`.channel/스레드/`)은 두지 않는다(10c-4). 스레드의 상세는 DB 의 메시지가 원본이고 `channel.read` 로 읽는다.
 *
 * ⚠ **토큰은 추정으로 센다.** 도메인은 모델의 토크나이저를 모르므로 글자 수로 추정한다(`roughTokens`). 상한은 모두 이 추정으로 계산한다.
 * ⚠ 날짜는 그 채널의 시간대로 센다. 서버가 UTC 로 실행돼도 서울의 밤 11시에 끝난 스레드는 그날 일지에 선다.
 */
export const CHANNEL_DIR = ".channel";

export const SETTINGS_PATH = `${CHANNEL_DIR}/설정.json`;

/** 없앤 채널 요약의 상한(추정 토큰). 팀 · 프로젝트의 MEMORY.md 와 브리핑의 메모리 몫이 이어받는다 */
export const SUMMARY_TOKEN_LIMIT = 2_000;

const ALNUM = /[A-Za-z0-9]/;

/**
 * 추정 토큰. 한글과 그 밖의 ASCII 밖 글자는 한 글자에 1.5, 영문과 숫자는 한 글자에 0.3, 빈칸 · 문장 부호 · 줄바꿈은 0.6 으로 센다.
 *
 * ⚠ 비율은 실물의 토큰 세기(`count_tokens`, Haiku 5.5)에 맞췄다. 마크다운 요약 425자가 405 토큰(추정 398), 한국어 문장 97자가
 *    103 토큰(추정 122), 영어 문장 114자가 40 토큰(추정 41)이었다(`docs/findings.md`). 한글 사이의 빈칸과 부호가 따로 토큰이 되어
 *    영어처럼 네 글자에 하나로 세면 절반 가까이 모자란다.
 * ⚠ 넉넉히 센다. 상한을 넘을 듯할 때 거절하는 쪽으로 틀리는 편이 브리핑이 넘치는 쪽보다 낫다.
 */
export const roughTokens = (text: string): number =>
{
    let tenths = 0;

    for (const char of text)
    {
        if ((char.codePointAt(0) ?? 0) >= 0x80)
        {
            tenths += 15;
        }
        else
        {
            tenths += ALNUM.test(char) ? 3 : 6;
        }
    }

    return Math.ceil(tenths / 10);
};

/** 추정 토큰이 `limit` 를 넘지 않는 가장 긴 앞부분. 넘지 않으면 그대로 돌려준다 */
export const clipTokens = (text: string, limit: number): string =>
{
    if (roughTokens(text) <= limit)
    {
        return text;
    }

    const chars = [...text];
    let low = 0;
    let high = chars.length;

    while (low < high)
    {
        const middle = Math.ceil((low + high) / 2);

        if (roughTokens(chars.slice(0, middle).join("")) <= limit)
        {
            low = middle;
        }
        else
        {
            high = middle - 1;
        }
    }

    return chars.slice(0, low).join("");
};

/** 채널을 모델과 주고받는 표기. 드라이브 도구의 공간 번호와 같은 꼴이라 채널의 공간을 그대로 가리킨다 */
export const channelKey = (channel: ChannelScope): string => (channel.kind === "team" ? `team:${channel.teamId}` : `project:${channel.projectId}`);

const KEY = /^(team|project):([^\s:]+)$/;

/** 채널 표기를 채널로 옮긴다. 꼴이 맞지 않으면 `undefined` 다 */
export const channelOfKey = (key: string): ChannelScope | undefined =>
{
    const matched = KEY.exec(key);
    const [, kind, id = ""] = matched ?? [];

    switch (kind)
    {
        case "team":
            return { kind: "team", teamId: id };
        case "project":
            return { kind: "project", projectId: id };
        default:
            return undefined;
    }
};

const TITLE_LIMIT = 40;

/**
 * 구성원의 멘션(`@이름`)을 모두 뺀 텍스트. 뺀 곳에는 빈칸 하나를 둔다.
 *
 * ⚠ 이름이 긴 구성원부터 뺀다. 「리서처」를 먼저 빼면 「@리서처 2」의 「2」가 남는다.
 */
export const stripMentions = (text: string, names: ReadonlyArray<string>): string =>
    [...names]
        .filter((name) => name !== "")
        .sort((left, right) => right.length - left.length)
        .reduce((rest, name) => rest.split(`@${name}`).join(" "), text);

/** 스레드의 제목. 뿌리 메시지의 첫 줄에서 구성원의 멘션을 빼고 40자까지 자른다 */
export const threadTitle = (text: string, names: ReadonlyArray<string>): string =>
{
    const line = stripMentions(text, names).split("\n").map((each) => each.replace(/\s+/g, " ").trim()).find((each) => each !== "") ?? "";
    const chars = [...line];

    return chars.length === 0 ? "스레드" : chars.slice(0, TITLE_LIMIT).join("").trim();
};

const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterOf = (timezone: string): Intl.DateTimeFormat =>
{
    const zone = validTimezone(timezone) ? timezone : "UTC";
    const cached = formatters.get(zone);

    if (cached !== undefined)
    {
        return cached;
    }

    const made = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

    formatters.set(zone, made);

    return made;
};

const partsOf = (at: Date, timezone: string): Readonly<Record<string, string>> =>
    Object.fromEntries(formatterOf(timezone).formatToParts(at).map((part) => [part.type, part.value]));

/** 그 시간대의 날짜(`2026-11-05`). 모르는 시간대면 UTC 로 센다 */
export const localDay = (at: Date, timezone: string): string =>
{
    const parts = partsOf(at, timezone);

    return `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
};

/** 그 시간대의 시각(`14:32`) */
export const localTime = (at: Date, timezone: string): string =>
{
    const parts = partsOf(at, timezone);

    return `${String(Number(parts["hour"]) % 24).padStart(2, "0")}:${parts["minute"]}`;
};

/** 일지의 날짜를 세는 시간대의 기본값 */
export const DEFAULT_TIMEZONE = "Asia/Seoul";

/** `.channel/설정.json` 의 모양. 일지의 날짜를 셀 시간대 하나다. 옛 파일에 남은 다른 칸(하루 끝 정리의 `daily`)은 읽지 않는다 */
export const ChannelSettings = Schema.Struct({
    timezone: Schema.optionalKey(Schema.String),
});

export type ChannelSettings = typeof ChannelSettings.Type;

/** 채널의 하루: 일지의 날짜를 셀 시간대. 설정을 읽지 못했으면 기본값으로 실행되고 `issue` 에 이유를 담는다 */
export interface ChannelRhythm
{
    readonly timezone: string;
    readonly issue?: string;
}

const DEFAULT_RHYTHM: ChannelRhythm = { timezone: DEFAULT_TIMEZONE };

const decodeSettings = Schema.decodeUnknownResult(ChannelSettings);

const parsed = (raw: string): unknown =>
{
    try
    {
        return JSON.parse(raw);
    }
    catch
    {
        return undefined;
    }
};

/**
 * 설정 파일의 텍스트로 채널의 하루를 정한다. 파일이 없으면 기본값(서울)이다.
 *
 * ⚠ 틀린 설정은 기본값으로 실행된다. 사람이 파일을 잘못 고쳤다고 일지가 멈추면 그날 일이 사라진다.
 */
export const rhythmOf = (raw: string | undefined): ChannelRhythm =>
{
    if (raw === undefined)
    {
        return DEFAULT_RHYTHM;
    }

    const decoded = decodeSettings(parsed(raw));

    if (Result.isFailure(decoded))
    {
        return { ...DEFAULT_RHYTHM, issue: "설정을 읽지 못해 기본값으로 돌아요." };
    }

    const timezone = decoded.success.timezone;

    if (timezone !== undefined && !validTimezone(timezone))
    {
        return { ...DEFAULT_RHYTHM, issue: "시간대가 틀려 기본값으로 돌아요." };
    }

    return { timezone: timezone ?? DEFAULT_TIMEZONE };
};
