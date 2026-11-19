import { Option, Schema } from "effect";

import { canonical, parse } from "./json";

/**
 * 테이프를 뜰 시나리오(2026-11-09, `docs/decisions/2026-11-09-녹화는-모델-대리-창구에서-뜨고-재생은-도구를-진짜로-실행한다.md`).
 * `recordings/<이름>/scenario.json` 의 모양과 검사, 세션을 여는 메시지, 지문을 둔다. 테이프의 줄과 짝짓기는 `tape.ts` 가 갖는다.
 */

/** 팀 채널에서 호출할 배포된 에이전트의 이름. 멘션(`@이름`)으로 가리키므로 띄어쓰기 없이 한 낱말이다 */
const AgentName = Schema.String.check(Schema.isPattern(/^\S+$/));

/** 시나리오의 이름. 폴더 이름이 되므로 소문자 · 숫자 · 붙임표만 받는다 */
const ScenarioName = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/));

export const Scenario = Schema.Struct({
    name: ScenarioName,
    description: Schema.String,
    /** 입력칸의 모델 키(`haiku-5.5`). 새 시나리오는 Haiku 5.5 로 뜬다 */
    model: Schema.String,
    effort: Schema.optionalKey(Schema.String),
    /** 권한 방식. 없으면 묻는 쪽(`default`)으로 뜨고 재생한다 */
    mode: Schema.optionalKey(Schema.Literals(["auto", "default"])),
    /**
     * 무엇을 세우는가. 새 배포된 에이전트와의 DM 과 하모니 DM 둘이다. 새 배포된 에이전트는 이름과 에이전트 정의의 지침(`system`)을 정할 수 있다. 하모니의 에이전트 정의는 조직이 고치지 못해 지침을 받지 않는다
     */
    setup: Schema.Union([
        Schema.Struct({
            kind: Schema.Literal("dm"),
            name: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
            system: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
            /**
             * 정의가 적을 스킬(2026-11-18). 설치한 앱의 스킬을 가리키는 꼴 `<앱 번호>:<스킬 이름>` 이다. 실행 주체가 추가하지 않은 앱을 가리키면 그 턴이
             * `apps.missing` 으로 알린다
             */
            skills: Schema.optionalKey(Schema.Array(Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]*:[^\s:]+$/)))),
        }),
        Schema.Struct({ kind: Schema.Literal("harmony") }),
        /** 팀 채널(2026-11-10). 새 조직에 팀을 세우고 팀 코디네이터(`lead`)와 팀원을 배포된 에이전트로 둔다. 말은 그 채널(프로젝트가 있으면 프로젝트 채널) 본문에 남긴다 */
        Schema.Struct({
            kind: Schema.Literal("team-channel"),
            team: Schema.String.check(Schema.isMinLength(1)),
            lead: AgentName,
            members: Schema.Array(AgentName),
            /** 그 팀으로 열 프로젝트(2026-11-10). 있으면 말은 프로젝트 채널에 남기고, 팀 코디네이터가 프로젝트의 코디네이터를 맡는다 */
            project: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1))),
        }),
    ]),
    /** `fresh` 면 새 조직을 세워 그 조직에서 뜬다(2026-11-10). 재생하는 e2e 도 새 조직에서 같은 이름으로 세워 이름표가 맞게 한다 */
    org: Schema.optionalKey(Schema.Literal("fresh")),
    /** 뜨기 전에 세울 팀. 만든 사람(나)은 늘 팀원이고, `agent` 면 받는 배포된 에이전트도 팀원이다. 새 조직에서만 세운다 */
    teams: Schema.optionalKey(Schema.Array(Schema.Struct({ name: Schema.String.check(Schema.isMinLength(1)), members: Schema.Array(Schema.Literals(["me", "agent"])) }))),
    /** 뜨기 전에 설치할 본보기 앱(2026-11-09). 뜨는 명령이 본보기 앱 서버를 함께 띄운다 */
    apps: Schema.optionalKey(Schema.Array(Schema.Literal("sample-todo"))),
    /**
     * 턴마다 보낼 메시지. `upload` 는 시나리오 폴더에 둔 파일 하나의 이름이다(폴더 밖을 가리키지 못하게 이름만 받는다). `interruptAfterMs` 면
     * 그 말을 보낸 뒤 그만큼 지나 「멈추기」를 누른다(실행되는 명령을 멈추는 장면). `comment` 가 있으면 말로 보내지 않고 그 세션의 마지막 앱 화면에서
     * 그 요소(이름표 · 참조)에 댓글로 단다(2b). 댓글이 세션의 에이전트를 멘션하면 그 턴이 실행된다.
     */
    messages: Schema.Array(Schema.Union([Schema.Struct({
        text: Schema.String.check(Schema.isMinLength(1)),
        upload: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[\w-][\w.-]*$/))),
        interruptAfterMs: Schema.optionalKey(Schema.Number.check(Schema.isGreaterThan(0))),
        /** 앞 DM 을 보관하고 같은 배포된 에이전트와의 새 DM 에서 이 메시지를 보낸다. 앞 대화의 맥락 없이 메모리로만 기억하는지 재는 장면이다 */
        newSession: Schema.optionalKey(Schema.Literal(true)),
        comment: Schema.optionalKey(Schema.Struct({ label: Schema.String.check(Schema.isMinLength(1)), ref: Schema.String })),
    }),
    /** 팀 채널에서 앞서 남긴 말(그 턴)의 스레드를 사람이 「완료하기」로 끝낸다. 말이 아니라 세션을 열지 않는다 */
    Schema.Struct({ complete: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)) }),
    ])).check(Schema.isMinLength(1)),
    /** 승인 카드에 할 답. 없으면 허용이다. `always` 는 「항상 허용」이라 같은 명령을 다음 턴에 다시 묻지 않는다 */
    approvals: Schema.optionalKey(Schema.Literals(["allow", "always", "deny"])),
});

export type Scenario = typeof Scenario.Type;

/** 시나리오 파일을 읽는다. 모르는 칸이 있거나 모양이 맞지 않으면 `undefined` 다 */
export const decodeScenario = (text: string): Scenario | undefined =>
{
    const scenario = Option.getOrUndefined(Schema.decodeUnknownOption(Scenario)(parse(text), { onExcessProperty: "error" }));
    const openers = scenario === undefined ? [] : sessionOpeners(scenario).map((opener) => opener.trim());

    // ⚠ 팀 채널도 새 조직에서만 세운다. 「완료하기」는 팀 채널에서 앞서 남긴 말만 가리킨다
    if (scenario !== undefined && scenario.setup.kind === "team-channel" && scenario.org !== "fresh")
    {
        return undefined;
    }

    if (scenario?.messages.some((message, at) => "complete" in message && (scenario.setup.kind !== "team-channel" || message.complete >= at || !("text" in (scenario.messages[message.complete] ?? {})))) === true)
    {
        return undefined;
    }

    // ⚠ 팀은 새 조직에서만 세운다. 시드 조직에는 같은 이름의 팀이 쌓여 이름표가 차례로 밀린다
    if (scenario?.teams !== undefined && scenario.org !== "fresh")
    {
        return undefined;
    }

    // ⚠ 세션을 여는 메시지가 겹치면 재생이 몇 번째 세션인지 가리지 못해 뒤 세션이 앞 세션의 줄을 가져간다
    return new Set(openers).size === openers.length ? scenario : undefined;
};

/** FNV-1a 64비트. 도메인이라 런타임의 해시를 쓰지 않는다. 지문은 보안이 아니라 바뀌었는지만 가린다 */
const fnv64 = (text: string): string =>
{
    let hash = 0xcbf29ce484222325n;

    for (const byte of new TextEncoder().encode(text))
    {
        hash ^= BigInt(byte);
        hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
    }

    return hash.toString(16).padStart(16, "0");
};

/** 세션을 여는 메시지들. 첫 메시지와 새 DM 에서 보내는 말이다. 재생은 세션의 첫 메시지가 이 가운데 하나면 이 시나리오의 테이프로 실행된다 */
export const sessionOpeners = (scenario: Scenario): ReadonlyArray<string> =>
{
    const said = scenario.messages.flatMap((message) => ("text" in message ? [message] : []));

    if (scenario.setup.kind !== "team-channel")
    {
        return said.flatMap((message, index) => (index === 0 || message.newSession === true ? [message.text] : []));
    }

    // ⚠ 팀원을 멘션한 말은 그 팀원의 스레드 세션을 연다. 그 세션의 첫 메시지는 멘션을 뗀 글이다. 나머지 말은 팀 코디네이터의 채널 세션 하나로 가서 첫 메시지만 연다
    const members = scenario.setup.members;
    const calledOf = (text: string): string | undefined =>
    {
        const mention = /^@(\S+)\s+([\s\S]+)$/.exec(text);

        return mention !== null && members.includes(mention[1] ?? "") ? mention[2] : undefined;
    };
    const firstChannel = said.findIndex((message) => calledOf(message.text) === undefined);

    return said.flatMap((message, index) => [calledOf(message.text) ?? (index === firstChannel ? message.text : undefined)].filter((text): text is string => text !== undefined));
};

/** 시나리오의 지문. 띄어쓰기와 칸의 차례는 지문을 바꾸지 않는다 */
export const scenarioHash = (scenario: Scenario): string => fnv64(canonical(scenario));
