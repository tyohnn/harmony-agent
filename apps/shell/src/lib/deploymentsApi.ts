import { Schema } from "effect";

import { AgentInstanceRow } from "./agentsApi";

/**
 * 고용한 에이전트 상세 화면이 받는 값의 모양: 고용한 에이전트 하나와 그 에이전트 정의. 서버가 창구의 답을 이 모양으로 읽는다(`agents/_lib/loadAgents.ts`).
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
