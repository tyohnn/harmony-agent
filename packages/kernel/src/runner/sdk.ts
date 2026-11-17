import type { Options, Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

/**
 * 실행기가 쓰는 SDK 의 진입점. 실물은 Agent SDK 의 `query()` 이고, 테스트는 녹화를 다시 내는 가짜(`testing/fake-sdk.ts`)를 넣는다.
 *
 * ⚠ 실행기가 쓰는 것만 적는다. 메시지의 흐름 · 멈추기 · 작업 멈추기 · 문맥 재기다.
 */
export type SdkSession = AsyncIterable<SDKMessage> & Pick<Query, "interrupt" | "stopTask" | "getContextUsage">;

export type SdkQuery = (params: { readonly prompt: string | AsyncIterable<SDKUserMessage>; readonly options: Options }) => SdkSession;
