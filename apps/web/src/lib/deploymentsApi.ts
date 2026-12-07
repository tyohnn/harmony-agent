import { Schema } from "effect";

import { AgentInstanceRow } from "./agentsApi";

/**
 * 고용한 에이전트 상세 화면이 받는 값의 모양: 고용한 에이전트 하나와 그 에이전트 정의(또는 공유받은 게시본). 서버가 창구의 답을 이 모양으로 읽는다(`agents/_lib/loadAgents.ts`).
 */
const DeploymentAgent = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** 에이전트의 지금(최신) 버전 */
    version: Schema.Number,
    archived: Schema.Boolean,
    versions: Schema.Array(Schema.Number),
});

/** 공유받아 고용한 에이전트가 가리키는 게시본(2026-11-23). `newer` 는 공유 중인 새 버전이다(「새 버전」 배지와 「업데이트」) */
const DeploymentListing = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** 지금 공유 중인 버전 */
    version: Schema.Number,
    status: Schema.String,
    newer: Schema.optionalKey(Schema.Number),
    /** 마켓에서 고용했으면 올린 쪽의 이름(조직 이름이나 「기본 제공」, 2026-11-23) */
    publisherName: Schema.optionalKey(Schema.String),
});

/** 내 정의로 고용했으면 `agent`, 공유받아 고용했으면 `listing` 이 선다 */
export const DeploymentDetail = Schema.Struct({ deployment: AgentInstanceRow, agent: Schema.optionalKey(DeploymentAgent), listing: Schema.optionalKey(DeploymentListing) });

export type DeploymentDetail = typeof DeploymentDetail.Type;
