import { Schema } from "effect";

import { AgentInstanceRow } from "./agentsApi";

/**
 * 배포된 에이전트 상세 화면이 받는 값의 모양: 배포된 에이전트 하나와 그 에이전트 정의. 서버가 창구의 답을 이 모양으로 읽는다(`agents/_lib/loadAgents.ts`).
 */
const DeploymentAgent = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** 에이전트의 지금(최신) 버전 */
    version: Schema.Number,
    archived: Schema.Boolean,
    versions: Schema.Array(Schema.Number),
});

/** `managed` 는 하모니의 내부 줄(agent_instance)일 때만 참이다. 화면은 상세 대신 빈 화면을 세운다(2026-11-19) */
export const DeploymentDetail = Schema.Struct({ deployment: AgentInstanceRow, agent: DeploymentAgent, managed: Schema.optionalKey(Schema.Boolean) });

export type DeploymentDetail = typeof DeploymentDetail.Type;
