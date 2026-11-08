import { Schema } from "effect";

import { DeploymentRunRow, InstanceRow } from "./agentsApi";
import { paths } from "./paths";
import { read } from "./request";

/**
 * 배포 상세 화면이 읽는 창구: 배포 하나와 실행 기록(세션의 쪽을 더한 것).
 */
const DeploymentAgent = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** 에이전트의 지금(최신) 버전 */
    version: Schema.Number,
    archived: Schema.Boolean,
    versions: Schema.Array(Schema.Number),
});

export const DeploymentDetail = Schema.Struct({ deployment: InstanceRow, agent: DeploymentAgent });

export type DeploymentDetail = typeof DeploymentDetail.Type;

/** 실행 한 줄에 연 세션이 고정한 에이전트 버전과 세션의 지금 상태를 더한 것 */
export const RunWithSession = Schema.Struct({
    ...DeploymentRunRow.fields,
    agentVersion: Schema.optionalKey(Schema.Number),
    sessionStatus: Schema.optionalKey(Schema.String),
});

export type RunWithSession = typeof RunWithSession.Type;

export const deploymentDetail = (id: string): Promise<DeploymentDetail | undefined> => read(DeploymentDetail, paths.instanceApi(id));

export const deploymentRunsWithSession = (id: string): Promise<ReadonlyArray<RunWithSession> | undefined> => read(Schema.Array(RunWithSession), paths.instanceRunsApi(id));
