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
 * ⚠ 사람 없이 실행되는 길은 어느 환경의 주인도 아니다. 그런 턴은 고용한 에이전트에 적힌 환경으로 돈다(커널의 `environmentOfTurn`).
 * ⚠ 주인이 빈 글인 설정(실행 주체가 없는 턴의 기본 설정, 커널의 `NO_ENVIRONMENT`)은 누구의 것도 아니다. 번호가 빈 사람도 주인으로 보지 않는다.
 *    호출하는 쪽이 그 설정을 먼저 걸러도, 판정이 스스로 막아 빈 글끼리 맞아 떨어지지 않게 한다.
 */
export const ownsEnvironment = (person: { readonly userId: string } | undefined, environment: { readonly createdBy: string }): boolean =>
    person !== undefined && person.userId !== "" && person.userId === environment.createdBy;

/**
 * 그 사람의 기본 환경으로 세울 줄. 처음 필요할 때(목록 · 환경을 고르지 않은 고용한 에이전트 · 고용한 에이전트 없는 세션) 세우고, DB 가 (조직, 사람)마다 하나로 지킨다.
 * 설정은 지금 하는 일을 그대로 적은 기본 설정(`defaultEnvironmentDraft`)이다.
 */
export const newDefaultEnvironment = (userId: string, id: string, now: string): NewEnvironment => ({ ...defaultEnvironmentDraft(), id, now, createdBy: userId });

/** 비밀을 실을지 재는 턴의 재료. `written` 은 그 환경이 고용한 에이전트에 적힌 환경인지다(아니면 실행 주체의 기본 환경이다) */
export interface SecretsTurn
{
    readonly runner: Runner;
    readonly seat: SessionSeat;
    /** 그 턴을 시작한 사람(그 턴을 연 말의 말한 이, 세션의 `speakerOf`). 트리거 · 재실행 · 알림 · 전한 말처럼 사람 없이 시작한 턴에는 없다 */
    readonly starter?: string;
    readonly written: boolean;
    /**
     * 자리 없이 연 고용한 에이전트의 세션(지금 실행 · 앱이 청한 재실행)이고 그 고용한 에이전트가 맡은 프로젝트가 하나인가. 그런 세션은 그 프로젝트를 만든 사람만 턴을 시작한다
     * (커널의 `controlsSession` 이 다른 사람을 `view-only` 로 막고 고용한 에이전트는 고용한 사람만 움직이며(`ownsDeployment`, 2026-11-20), 사람 없이 시작한 턴의 실행 주체도 만든 사람이다)
     */
    readonly projectRun: boolean;
}

/**
 * 이 자리의 턴에 이 환경의 비밀을 싣는가(보안 리뷰 2026-11-19).
 *
 * 1. 그 턴의 실행 주체(`runnerOf`)가 환경의 주인일 때만 싣는다. 고용한 에이전트를 볼 수 있는 다른 사람이 턴을 시작해도, 사람 없이 실행된 턴이어도
 *    비밀 없이 돈다. 설정과 컴퓨터는 비밀이 아니라 그대로 따른다.
 * 2. 그 턴을 시작한 사람(`starter`)이 있으면 그 사람이 실행 주체여야 한다. 실행 주체는 자리(프로젝트 · 세션을 연 사람)로 정해져, 말을 보낸 사람과 다를 수 있다.
 *    조직 소유자는 남이 연 세션도 보고 말을 보낼 수 있어서, 그 턴에 세션을 연 사람의 비밀이 실리면 소유자가 셸로 읽는다(보안 리뷰 2026-11-20).
 * 3. 그 자리에서 턴을 시작하는 사람이 실행 주체 하나뿐이어야 한다. 비밀은 셸에 실려 다음 턴이 읽을 수 있는 자리(작업 폴더 · 프로세스)에 남을 수 있어서다.
 *    - 프로젝트 채널의 세션: 프로젝트는 만든 사람 한 명의 것이고 그 사람만 말하며(`canControlProject`), 트리거가 연 스레드의 턴도 실행 주체가 만든
 *      사람이다(2026-11-17 「대화의 주체는 사람 한 명이다」). 고용한 에이전트에 적힌 환경이든 실행 주체의 기본 환경이든 싣는다.
 *    - 사람이 연 세션(채널 밖, 2026-11-17 전의 DM 과 그 스레드): 그 세션을 연 사람이 시작한 턴에만 싣는다. 사람 없이 실행한 턴(재실행 · 알림)은
 *      남이 보낸 말에서 이어졌을 수 있어 싣지 않는다.
 *    - 사람 없이 연 그 프로젝트를 맡은 고용한 에이전트의 세션(`projectRun`): 만든 사람만 턴을 시작한다. 고용한 에이전트에 적힌 환경만 싣는다.
 *    - 맡은 프로젝트가 없는 고용한 에이전트의 자리 없는 세션: 여러 사람이 턴을 시작할 수 있어 싣지 않는다(팀 채널은 2026-11-20 에 걷었다).
 */
export const carriesEnvironmentSecrets = (turn: SecretsTurn, environment: { readonly createdBy: string }): boolean =>
{
    const runner = turn.runner.kind === "person" ? turn.runner : undefined;

    if (runner === undefined || !ownsEnvironment(runner, environment) || (turn.starter !== undefined && turn.starter !== runner.userId))
    {
        return false;
    }

    const audience = audienceOf(turn.seat);

    return (audience.kind === "person" && turn.starter !== undefined)
        || (audience.kind === "channel" && audience.channel.kind === "project")
        || (turn.written && turn.projectRun && audience.kind === "org");
};
