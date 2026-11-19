import { defaultEnvironmentDraft } from "./environment";
import type { Runner } from "./runner";
import type { NewEnvironment } from "./store-environments";
import { audienceOf, type SessionSeat } from "./visibility";

/**
 * 환경은 만든 사람의 것이다(2026-11-19, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md` 「환경도 사람의 것」).
 * 사람은 환경을 여러 개 만들 수 있고, 그중 하나가 그 사람의 기본 환경이다.
 *
 * ⚠ **주인만 환경을 보고(목록 · 상세) 설정 · 컴퓨터 · 비밀 · 이름을 바꾸며 보관하고 삭제한다.** 조직 소유자도 남의 환경은 보지도 바꾸지도 못한다.
 *    환경을 함께 쓰는 일이 없어서, 볼 수 있으면 곧 내 것이다. 커널은 남의 환경을 없는 환경으로 답한다(404).
 * ⚠ 사람 없이 실행되는 길은 어느 환경의 주인도 아니다. 그런 턴은 배포에 적힌 환경으로 돈다(커널의 `environmentOfTurn`).
 */
export const ownsEnvironment = (person: { readonly userId: string } | undefined, environment: { readonly createdBy: string }): boolean =>
    person !== undefined && person.userId === environment.createdBy;

/**
 * 그 사람의 기본 환경으로 세울 줄. 처음 필요할 때(목록 · 환경을 고르지 않은 배포 · 배포 없는 세션) 세우고, DB 가 (조직, 사람)마다 하나로 지킨다.
 * 설정은 지금 하는 일을 그대로 적은 기본 설정(`defaultEnvironmentDraft`)이다.
 */
export const newDefaultEnvironment = (userId: string, id: string, now: string): NewEnvironment => ({ ...defaultEnvironmentDraft(), id, now, createdBy: userId });

/** 비밀을 실을지 재는 턴의 재료. `written` 은 그 환경이 배포에 적힌 환경인지다(아니면 실행 주체의 기본 환경이다) */
export interface SecretsTurn
{
    readonly runner: Runner;
    readonly seat: SessionSeat;
    readonly written: boolean;
}

/**
 * 이 자리의 턴에 이 환경의 비밀을 싣는가(보안 리뷰 2026-11-19).
 *
 * 1. 그 턴의 실행 주체(`runnerOf`)가 환경의 주인일 때만 싣는다. 배포를 볼 수 있는 다른 사람이 턴을 시작해도, 사람 없이 실행된 턴이어도 비밀 없이 돈다.
 *    설정과 컴퓨터는 비밀이 아니라 그대로 따른다.
 * 2. 실행 주체의 기본 환경(환경이 적히지 않은 배포 · 배포 없는 세션)은 그 사람 하나가 보는 자리(DM · 사람이 연 세션)에서만 싣는다. 채널 세션은 여러
 *    사람이 쓰는 자리라 말을 보낸 사람의 비밀이 그 셸에 들어가면 안 된다.
 */
export const carriesEnvironmentSecrets = (turn: SecretsTurn, environment: { readonly createdBy: string }): boolean =>
    ownsEnvironment(turn.runner.kind === "person" ? turn.runner : undefined, environment) && (turn.written || audienceOf(turn.seat).kind === "person");
