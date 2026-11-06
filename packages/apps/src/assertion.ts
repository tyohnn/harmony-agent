/**
 * 채널의 신원 증서(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md` 「채널의 연결」 1단계). 에이전트는
 * 비밀번호로 로그인하지 않는다. 커널이 이 칸들을 서명해(ES256) 앱의 인가 서버 토큰 끝점에 RFC 7523 의 JWT bearer grant 로 내밀고, 인가 서버는 짧은
 * 접근 토큰을 준다. 칸을 정하는 일은 여기의 순수 함수가, 서명과 부르기는 커널이 한다.
 *
 * | 칸 | 무엇 |
 * |---|---|
 * | `iss` | 우리 창의 주소. 공개 열쇠는 `<iss>/.well-known/jwks.json` 에 선다 |
 * | `sub` | 채널의 신원. 코디네이터의 에이전트 이메일이 생기기 전까지는 채널의 주소(`<iss>/channels/<종류>/<번호>`)다 |
 * | `act` | 실제로 부른 배포(RFC 8693 의 `act`). 상대는 감사 기록에만 쓴다 |
 * | `aud` | 상대의 토큰 끝점 |
 * | `iat` · `exp` · `jti` | 5분 안에 끝나고 한 번만 쓴다 |
 * | `os:tenant` · `os:channel` | 조직과 채널의 번호 |
 * | `os:audience` | 그 채널의 사람 구성원 가운데 이 앱에 자기 연결을 맺은 사람들의 상대 쪽 사용자 번호(`sub`) |
 * | `os:unlinked` | 자기 연결을 맺지 않은 사람 구성원의 수. 상대는 그 사람을 「아무것도 볼 수 없는 사람」으로 세어 교집합을 비운다 |
 * | `scope` | 청하는 범위 |
 *
 * ⚠ **이름 · 이메일은 싣지 않는다.** 상대는 자기가 준 사용자 번호만 받는다. 양쪽의 이메일을 맞추지 않는다.
 * ⚠ 갱신 토큰은 받지 않는다. 끝나면 다시 내민다. 구성원이 바뀌면 다음 증서부터 반영된다.
 */
export const JWT_BEARER = "urn:ietf:params:oauth:grant-type:jwt-bearer";

export const ASSERTION_TTL_SEC = 300;

export interface AssertionInput
{
    readonly issuer: string;
    readonly subject: string;
    /** 부른 배포의 주소. 사람 없는 부름이면 없다 */
    readonly actor?: string;
    readonly tokenEndpoint: string;
    readonly tenantId: string;
    readonly channel: string;
    readonly subjects: ReadonlyArray<string>;
    readonly unlinked: number;
    readonly scope?: string;
    readonly now: Date;
    readonly jti: string;
}

/** 증서의 칸. 구성원 번호는 차례와 상관없게 정렬하고 겹친 것을 뺀다 */
export const assertionClaims = (input: AssertionInput): Readonly<Record<string, unknown>> =>
{
    const iat = Math.floor(input.now.getTime() / 1000);

    return {
        iss: input.issuer,
        sub: input.subject,
        aud: input.tokenEndpoint,
        iat,
        exp: iat + ASSERTION_TTL_SEC,
        jti: input.jti,
        ...(input.actor === undefined ? {} : { act: { sub: input.actor } }),
        "os:tenant": input.tenantId,
        "os:channel": input.channel,
        "os:audience": audienceOf(input.subjects),
        "os:unlinked": input.unlinked,
        ...(input.scope === undefined ? {} : { scope: input.scope }),
    };
};

const audienceOf = (subjects: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(subjects)].sort();

/** 증서가 실은 구성원의 지문. 금고에 받아 둔 토큰이 지금 구성원으로 받은 것인지 견준다 */
export const audienceMark = (subjects: ReadonlyArray<string>, unlinked: number): string => `${audienceOf(subjects).join(" ")}|${unlinked}`;

/** 토큰 끝점에 보낼 본문(RFC 7523 §2.1). `resource` 를 함께 실어(RFC 8707) 그 앱 서버에만 쓰는 토큰을 받는다 */
export const assertionBody = (input: { readonly assertion: string; readonly resource: string; readonly scope?: string }): Readonly<Record<string, string>> => ({
    grant_type: JWT_BEARER,
    assertion: input.assertion,
    resource: input.resource,
    ...(input.scope === undefined ? {} : { scope: input.scope }),
});
