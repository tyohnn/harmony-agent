import { personHolder, type CredentialHolder } from "@os-playground/apps";

/**
 * 턴을 실행하는 주체(실행 주체, 2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`).
 * 턴은 실행 주체가 추가한 앱과 그 사람의 연결로만 실행된다. 에이전트 정의가 적은 앱 · 스킬은 정의일 뿐이고, 무엇을 싣는지는 실행 주체가 정한다.
 *
 * ⚠ **실행 주체를 정하는 판정은 이 함수 하나다**(`runnerOf`). 프로젝트의 기획이 아직 논의 중이라 규칙이 바뀔 수 있다. 커널은 턴의 재료(프로젝트 · 시작한 사람 ·
 *    DM 의 주인)를 모아 넘기기만 하고 스스로 정하지 않는다.
 */
export type Runner =
    | { readonly kind: "person"; readonly userId: string }
    /** 사람도 프로젝트도 없는 턴. 앱을 싣지 않는다 */
    | { readonly kind: "nobody" };

export const NOBODY: Runner = { kind: "nobody" };

/** 실행 주체를 정하는 재료. 커널이 세션의 기록과 그 턴의 메시지에서 모은다 */
export interface TurnOrigin
{
    /**
     * 그 턴이 선 프로젝트. 프로젝트 채널의 세션 · 스레드이거나, 자리 없이 실행된 배포의 턴이면 그 배포가 코디네이터인 프로젝트다. `createdBy` 는 프로젝트를
     * 만든 사람이고, 이 칸을 들이기 전에 만든 프로젝트에는 없다
     */
    readonly project?: { readonly createdBy?: string };
    /** 그 턴을 시작한 사람(사람이 보낸 메시지의 보낸 이). 일정 · 웹훅 · 앱 이벤트 · 알림으로 실행한 턴에는 없다 */
    readonly starter?: string;
    /** DM · DM 스레드 · 사람이 연 세션이면 그 대화를 연 사람 */
    readonly dmOwner?: string;
}

/**
 * 그 턴의 실행 주체.
 *
 * 1. 프로젝트의 턴(사람이 보낸 말 · 일정 · 웹훅 · 앱 이벤트 모두)은 프로젝트를 만든 사람이다. 만든 사람을 모르는 옛 프로젝트는 아무도 아니다.
 * 2. DM 과 사람이 연 세션의 턴은 그 대화를 연 사람이다(재실행 · 스레드 끝 알림으로 실행한 턴도). DM 은 그 사람의 대화라서, 남의 DM 을 보는 소유자가
 *    화면의 도구를 호출해도 그 DM 을 연 사람의 것이다.
 * 3. 그 밖에 사람이 시작한 턴(채널의 말)은 그 사람이다.
 * 4. 사람도 프로젝트도 없는 턴은 아무도 아니다(`nobody`). 앱을 싣지 않는다.
 *
 * ⚠ 프로젝트 안에서는 구성원이 말을 보내도 만든 사람의 앱과 연결로 실행된다. 같은 프로젝트의 턴이 보낸 사람마다 다른 앱으로 실행되지 않게 한다.
 */
export const runnerOf = (origin: TurnOrigin): Runner =>
{
    if (origin.project !== undefined)
    {
        return origin.project.createdBy === undefined ? NOBODY : { kind: "person", userId: origin.project.createdBy };
    }

    const person = origin.dmOwner ?? origin.starter;

    return person === undefined ? NOBODY : { kind: "person", userId: person };
};

/** 실행 주체의 사람 번호. 아무도 아니면 `undefined` 다 */
export const runnerPerson = (runner: Runner): string | undefined => (runner.kind === "person" ? runner.userId : undefined);

/** 실행 주체의 연결이 든 금고의 줄. 연결은 사람마다만이고, 아무도 아니면 어느 줄도 싣지 않는다 */
export const runnerHolder = (runner: Runner): CredentialHolder | undefined => (runner.kind === "person" ? personHolder(runner.userId) : undefined);
