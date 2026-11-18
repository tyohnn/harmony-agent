import { Option, Schema } from "effect";

import { dmKindOf, type DmKind } from "./dmThreads";
import { sessionEnvironmentOf, type SessionEnvironment } from "./environments";

/**
 * 세션 화면이 서버에서 읽은 세션 요약(`GET /api/sessions/[id]`)에서 꺼내 쓰는 것. 페이지가 읽어 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 읽지 못했거나 모양이 틀리면 모든 칸이 비어 있다(`EMPTY_SUMMARY`). 화면은 제목을 「세션」으로 두고, 이벤트 흐름이 404 면 「세션을 찾을 수 없어요」를 그린다.
 */
export interface SessionSummaryView
{
    readonly title: string | null;
    /** 세션을 연 때(ms). 이벤트의 시각(`at`)은 이 때부터 잰 ms 다 */
    readonly startedAt: number | undefined;
    readonly environment: SessionEnvironment | undefined;
    readonly dmKind: DmKind;
    /** 인스턴스로 연 세션이면 그 인스턴스 */
    readonly instanceId: string | undefined;
    readonly agentVersion: number | undefined;
    /** 다른 사람이 만든 프로젝트의 세션이라 보기만 한다(2026-11-18). 입력칸과 승인 단추 대신 「보기만 할 수 있어요」가 선다 */
    readonly viewOnly: boolean;
}

export const EMPTY_SUMMARY: SessionSummaryView = { title: null, startedAt: undefined, environment: undefined, dmKind: { kind: "none" }, instanceId: undefined, agentVersion: undefined, viewOnly: false };

const Fields = Schema.Struct({
    title: Schema.optionalKey(Schema.String),
    startedAt: Schema.optionalKey(Schema.String),
    instanceId: Schema.optionalKey(Schema.String),
    agentVersion: Schema.optionalKey(Schema.Number),
    viewOnly: Schema.optionalKey(Schema.Boolean),
});

const decodeFields = Schema.decodeUnknownOption(Fields);

export const sessionSummaryOf = (body: unknown): SessionSummaryView =>
{
    const fields = Option.getOrUndefined(decodeFields(body));
    const started = fields?.startedAt === undefined ? Number.NaN : Date.parse(fields.startedAt);

    return {
        title: fields?.title ?? null,
        startedAt: Number.isFinite(started) ? started : undefined,
        environment: sessionEnvironmentOf(body),
        dmKind: dmKindOf(body),
        instanceId: fields?.instanceId,
        agentVersion: fields?.agentVersion,
        viewOnly: fields?.viewOnly === true,
    };
};

/** 머리의 둘째 글. 「카피라이터 · v2」처럼 그 배포의 이름과 고정한 정의의 버전이다. 이름을 읽지 못했으면 「에이전트」다 */
export const instanceNote = (name: string | undefined, agentVersion: number | undefined): string => `${name ?? "에이전트"}${agentVersion === undefined ? "" : ` · v${agentVersion}`}`;
