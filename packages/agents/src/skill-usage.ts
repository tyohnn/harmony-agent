import type { SkillUsage } from "./store-skill-usage";

/**
 * 스킬 사용의 순수 규칙(2026-11-10). 스킬을 가리키는 키 문자열과 세는 기간이다.
 *
 * ⚠ 키 문자열은 DB 의 값이다(`os.skill_call.skill`): 앱의 스킬은 `app:<앱 번호>`, 독립 스킬은 `skill:<번호>`.
 */
export type SkillRef = { readonly kind: "app"; readonly appId: string } | { readonly kind: "skill"; readonly skillId: string };

export const skillKey = (ref: SkillRef): string => (ref.kind === "app" ? `app:${ref.appId}` : `skill:${ref.skillId}`);

/** 도입률과 활동을 세는 기간(일) */
export const USAGE_DAYS = 30;

export const usageSince = (now: Date): string => new Date(now.getTime() - USAGE_DAYS * 24 * 60 * 60 * 1000).toISOString();

/** 모델이 호출한 스킬 이름(`플러그인:이름` 또는 `이름`)을 키로 바꾼다. `플러그인` 은 앱 번호이고, 이름만 있으면 독립 스킬을 이름으로 찾아야 해서 `undefined` 를 준다 */
export const appSkillKey = (called: string): string | undefined =>
{
    const at = called.indexOf(":");

    return at > 0 ? `app:${called.slice(0, at)}` : undefined;
};

export type { SkillUsage };
