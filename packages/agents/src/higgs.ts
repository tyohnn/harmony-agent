import { audienceCoversSpace } from "./audience-write";
import { audienceSeesSpace } from "./audience";
import { canRead, canWrite, type Roster, type SpaceScope } from "./drive";
import type { Actor } from "./roster";
import type { Audience } from "./visibility";

/**
 * Higgs 에 둔 프로젝트 공간의 판정(`docs/research/higgs-연동-계획.md`).
 *
 * Higgs 는 Harmony 를 모른다. 누가 그 공간에 닿는지는 여기서 정해 Higgs 세션의 접근으로 넘기고, Higgs 는 요청이 그 접근 안인지만 본다.
 * 판정은 지금의 드라이브 판정(`canRead` · `canWrite` · 청중)을 그대로 지난다(INV-AGENT-01).
 */

/** Higgs 세션의 접근. `none` 이면 세션을 열지 않는다 */
export type HiggsAccess = "none" | "read" | "read_write";

/** 드라이브 이름의 한 칸에 쓰지 못하는 글자. 칸을 가르는 `:` 와 Higgs 주소의 경로 글자다 */
const UNSAFE = /[:/\\?#%\s]/;

/**
 * 프로젝트 공간의 Higgs 드라이브 이름. Higgs 조직 하나가 Harmony 배포 하나라(2026-11-25 사용자 결정) 조직을 가르는 것은 이 이름의 조직 칸이다.
 *
 * ⚠ 서버가 가진 값(설정의 조직 · 프로젝트의 줄)으로 짓기만 하고, 들어온 이름을 풀어 읽지 않는다. 칸에 구분자가 들면 짓지 않는다(`undefined`).
 * 배포 머리는 로컬 · 미리 보기 · 프로덕션이 같은 Higgs 를 써도 겹치지 않게 한다.
 */
export const higgsDriveName = (input: { readonly prefix: string; readonly tenantId: string; readonly projectId: string }): string | undefined =>
{
    const fieldOk = (value: string): boolean => value !== "" && !UNSAFE.test(value) && !value.includes("..");

    return fieldOk(input.tenantId) && fieldOk(input.projectId) && !UNSAFE.test(input.prefix) ? `${input.prefix}${input.tenantId}:${input.projectId}` : undefined;
};

/**
 * 판정받는 쪽이 그 공간에 갖는 Higgs 접근. 세션이면 그 세션의 청중(`audience`)을 함께 준다.
 *
 * - 읽지 못하거나 청중이 볼 수 없는 공간은 `none` 이다.
 * - 쓸 수 있고 청중보다 넓지 않으면 `read_write`, 아니면 `read` 다.
 */
export const higgsAccess = (roster: Roster, actor: Actor, space: SpaceScope, audience?: Audience): HiggsAccess =>
{
    if (!canRead(roster, actor, space) || (audience !== undefined && !audienceSeesSpace(audience, space, roster)))
    {
        return "none";
    }

    return canWrite(roster, actor, space) && (audience === undefined || audienceCoversSpace(audience, space, roster)) ? "read_write" : "read";
};
