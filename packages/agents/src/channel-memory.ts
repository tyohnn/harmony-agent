import { Result, Schema } from "effect";

import type { ChannelScope } from "./channel";
import { validTimezone, type Schedule } from "./cron";
import { validSchedule } from "./deployment";

/**
 * 채널의 기억(10c). 채널 요약은 그 채널의 드라이브 공간(팀 채널은 팀 공간, 프로젝트 채널은 프로젝트 공간)의 `.channel/` 에 날짜별
 * 층을 더해 둔다(`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 3번).
 *
 * - `.channel/요약.md`: 늘 브리핑에 들어가는 지금 상태. 코디네이터만 `summary.update` 로 고쳐 쓰고, 2천 토큰쯤을 넘기면 거절한다.
 * - `.channel/요약/<날짜>.md`: 그날의 일지. 스레드의 차례가 끝날 때마다 커널이 몇 줄을 덧붙이고, 하루 끝에 코디네이터가 정리한다.
 * - `.channel/스레드/<날짜>-<제목>.md`: 스레드 하나의 상세. 브리핑에는 넣지 않고 필요할 때 꺼내 읽는다.
 * - `.channel/설정.json`: 하루 한 번 코디네이터를 깨우는 때(8단계 일정의 모양)와 날짜를 셀 시간대.
 *
 * ⚠ **토큰은 어림으로 센다.** 도메인은 모델의 토크나이저를 모르므로 글자 수로 어림한다(`roughTokens`). 상한은 모두 이 어림으로 잰다.
 * ⚠ 날짜는 그 채널의 시간대로 센다. 서버가 UTC 로 돌아도 서울의 밤 11시에 끝난 스레드는 그날 일지에 선다.
 */
export const CHANNEL_DIR = ".channel";

export const SUMMARY_PATH = `${CHANNEL_DIR}/요약.md`;

export const SETTINGS_PATH = `${CHANNEL_DIR}/설정.json`;

/** 채널의 캔버스. 채널 화면의 「캔버스」 탭이 여는 문서 하나다 */
export const CANVAS_PATH = "캔버스.md";

/** `summary.update` 가 받는 요약의 상한(어림 토큰) */
export const SUMMARY_TOKEN_LIMIT = 2_000;

/** 하루 일지의 상한(어림 토큰). 넘으면 차례마다 한 줄의 색인만 더한다 */
export const DIGEST_TOKEN_LIMIT = 6_000;

/** 스레드 파일의 상한(어림 토큰). 넘으면 가운데 차례를 빼고 그 수를 적는다 */
export const THREAD_FILE_TOKEN_LIMIT = 12_000;

const ALNUM = /[A-Za-z0-9]/;

/**
 * 어림 토큰. 한글과 그 밖의 ASCII 밖 글자는 한 글자에 1.5, 영문과 숫자는 한 글자에 0.3, 빈칸 · 문장 부호 · 줄바꿈은 0.6 으로 센다.
 *
 * ⚠ 비율은 실물의 토큰 세기(`count_tokens`, Haiku 5.5)에 맞췄다. 마크다운 요약 425자가 405 토큰(어림 398), 한국어 문장 97자가
 *    103 토큰(어림 122), 영어 문장 114자가 40 토큰(어림 41)이었다(`docs/findings.md`). 한글 사이의 빈칸과 부호가 따로 토큰이 되어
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

/** 어림 토큰이 `limit` 를 넘지 않는 가장 긴 앞부분. 넘지 않으면 그대로 돌려준다 */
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

export type SummaryVerdict =
    | { readonly kind: "fits"; readonly tokens: number }
    | { readonly kind: "too_long"; readonly tokens: number; readonly limit: number };

/** 요약이 상한 안에 드는가. 빈 요약은 받는다(코디네이터가 지금 상태를 비울 수도 있다) */
export const summaryVerdict = (content: string): SummaryVerdict =>
{
    const tokens = roughTokens(content);

    return tokens <= SUMMARY_TOKEN_LIMIT ? { kind: "fits", tokens } : { kind: "too_long", tokens, limit: SUMMARY_TOKEN_LIMIT };
};

/** 채널을 모델과 주고받는 글. 드라이브 도구의 공간 번호와 같은 꼴이라 채널의 공간을 그대로 가리킨다 */
export const channelKey = (channel: ChannelScope): string => (channel.kind === "team" ? `team:${channel.teamId}` : `project:${channel.projectId}`);

const KEY = /^(team|project):([^\s:]+)$/;

/** 채널의 글을 채널로 옮긴다. 꼴이 맞지 않으면 `undefined` 다 */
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

/** 그날의 일지 */
export const digestPath = (day: string): string => `${CHANNEL_DIR}/요약/${day}.md`;

const UNSAFE = /[\\/:*?"<>|#%\u0000-\u001f]/g;

/** 파일 이름에 쓸 제목. 경로를 깨는 글자는 빼고 빈칸은 붙임표로 잇는다 */
export const fileSlug = (title: string): string =>
{
    const slug = title.replace(UNSAFE, " ").replace(/^[\s.]+/, "").trim().replace(/\s+/g, "-");

    return slug === "" ? "스레드" : slug;
};

/** 스레드 하나의 상세. 날짜는 뿌리 메시지를 남긴 날이라 차례가 늘어도 같은 파일을 고친다 */
export const threadFilePath = (day: string, title: string): string => `${CHANNEL_DIR}/스레드/${day}-${fileSlug(title)}.md`;

const TITLE_LIMIT = 40;

/**
 * 구성원의 멘션(`@이름`)을 모두 뺀 글. 뺀 자리에는 빈칸 하나를 둔다.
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

/** 하루 한 번 코디네이터를 깨우는 일정의 기본값. 그 시간대의 하루가 끝나기 직전에 그날 일지를 정리한다 */
export const DEFAULT_DAILY: Schedule = { expression: "50 23 * * *", timezone: "Asia/Seoul" };

/** `.channel/설정.json` 의 모양. `daily` 가 `null` 이면 하루 한 번 깨우지 않는다 */
export const ChannelSettings = Schema.Struct({
    timezone: Schema.optionalKey(Schema.String),
    daily: Schema.optionalKey(Schema.NullOr(Schema.Struct({ expression: Schema.String, timezone: Schema.String }))),
});

export type ChannelSettings = typeof ChannelSettings.Type;

/** 채널의 하루: 날짜를 셀 시간대와 하루 한 번 깨우는 일정. 설정을 읽지 못했으면 기본값으로 돌고 `issue` 에 까닭을 싣는다 */
export interface ChannelRhythm
{
    readonly timezone: string;
    readonly daily?: Schedule;
    readonly issue?: string;
}

const DEFAULT_RHYTHM: ChannelRhythm = { timezone: DEFAULT_DAILY.timezone, daily: DEFAULT_DAILY };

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
 * 설정 파일의 글로 채널의 하루를 정한다. 파일이 없으면 기본값(서울 · 밤 11시 50분)이다.
 *
 * ⚠ 틀린 설정은 기본값으로 돈다. 사람이 파일을 잘못 고쳤다고 일지가 멈추면 그날 일이 사라진다.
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

    const settings = decoded.success;
    const daily = settings.daily;

    if (daily !== undefined && daily !== null && !validSchedule(daily))
    {
        return { ...DEFAULT_RHYTHM, issue: "일정의 cron 이나 시간대가 틀려 기본값으로 돌아요." };
    }

    const timezone = settings.timezone !== undefined && validTimezone(settings.timezone) ? settings.timezone : (daily?.timezone ?? DEFAULT_DAILY.timezone);

    return daily === null ? { timezone } : { timezone, daily: daily ?? { ...DEFAULT_DAILY, timezone } };
};
