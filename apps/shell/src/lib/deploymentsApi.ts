import { Schema } from "effect";

import { DeploymentRunRow, AgentInstanceRow } from "./agentsApi";

/**
 * 배포된 에이전트 상세 화면이 받는 값의 모양: 배포된 에이전트 하나와 실행 기록(세션의 쪽을 더한 것). 서버가 창구의 답을 이 모양으로 읽는다(`agents/_lib/loadAgents.ts` · `loadTabs.ts`).
 */
const DeploymentAgent = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** 에이전트의 지금(최신) 버전 */
    version: Schema.Number,
    archived: Schema.Boolean,
    versions: Schema.Array(Schema.Number),
});

export const DeploymentDetail = Schema.Struct({ deployment: AgentInstanceRow, agent: DeploymentAgent });

export type DeploymentDetail = typeof DeploymentDetail.Type;

/** 실행 한 줄에 연 세션이 고정한 에이전트 버전과 세션의 지금 상태를 더한 것 */
export const RunWithSession = Schema.Struct({
    ...DeploymentRunRow.fields,
    agentVersion: Schema.optionalKey(Schema.Number),
    sessionStatus: Schema.optionalKey(Schema.String),
});

export type RunWithSession = typeof RunWithSession.Type;
