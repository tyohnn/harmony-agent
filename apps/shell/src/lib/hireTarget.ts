import type { AgentConfig } from "@os-playground/agents";

import { madeBy } from "./agentMarket";
import type { MarketAgent, SharedAgent } from "./agentsApi";

/**
 * 고용 화면(`agents/shared/_components/SharedHireForm`)이 받는 게시본 하나. 조직 공유(`/agents/shared/[id]`)와 마켓플레이스(`/agents/market/[id]`, 2026-11-23)가
 * 같은 화면을 쓰고, 어느 쪽인지(`kind`)는 고용하는 창구와 글만 가른다.
 *
 * ⚠ 서버의 페이지가 창구의 답을 이 모양으로 옮겨 넘긴다. 클라이언트 모듈(`"use client"`)의 함수는 서버가 부르지 못하므로 화면 파일이 아니라 여기 둔다.
 */
export interface HireTarget
{
    readonly kind: "shared" | "market";
    readonly id: string;
    readonly name: string;
    readonly description?: string;
    /** 고용할 버전. 아직 심사를 통과하지 않은 내 마켓 게시본이면 없다 */
    readonly version?: number;
    readonly hireable: boolean;
    /** 제목 옆의 꼬리표(「내가 공유함」 · 올린 쪽의 이름) */
    readonly tags: ReadonlyArray<string>;
    readonly config: AgentConfig;
    readonly apps: ReadonlyArray<{ readonly id: string; readonly name: string; readonly added: boolean }>;
}

/** 조직에 공유된 에이전트를 고용 화면의 값으로 옮긴다 */
export const sharedTarget = (shared: SharedAgent | undefined): HireTarget | undefined =>
    shared === undefined
        ? undefined
        : {
            kind: "shared",
            id: shared.listing.id,
            name: shared.listing.name,
            ...(shared.listing.description === undefined ? {} : { description: shared.listing.description }),
            version: shared.listing.version,
            hireable: shared.listing.status === "published",
            tags: shared.mine ? ["내가 공유함"] : [],
            config: shared.config,
            apps: shared.apps,
        };

/** 마켓플레이스의 에이전트를 고용 화면의 값으로 옮긴다 */
export const marketTarget = (market: MarketAgent | undefined): HireTarget | undefined =>
    market === undefined
        ? undefined
        : {
            kind: "market",
            id: market.entry.id,
            name: market.entry.name,
            ...(market.entry.description === undefined ? {} : { description: market.entry.description }),
            ...(market.entry.version === undefined ? {} : { version: market.entry.version }),
            hireable: market.hireable,
            tags: [madeBy(market.entry.publisherName), ...(market.entry.mine ? ["내가 게시함"] : [])],
            config: market.config,
            apps: market.apps,
        };
