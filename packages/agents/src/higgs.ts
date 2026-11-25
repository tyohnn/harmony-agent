import { audienceCoversSpace } from "./audience-write";
import { audienceSeesSpace } from "./audience";
import { canRead, canWrite, type Roster, type SpaceScope } from "./drive";
import type { Actor } from "./roster";
import type { Audience } from "./visibility";

/**
 * Higgs 에 둔 프로젝트 공간의 판정(`docs/decisions/2026-11-25-프로젝트-공간을-Higgs-에-둔다.md`).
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

/**
 * 드라이브 경로(`memory/MEMORY.md`)를 Higgs 경로(`/memory/MEMORY.md`)로.
 *
 * ⚠ **Higgs 로 가는 경로는 NFC 다.** Higgs 는 유니코드 정규화를 하지 않아 NFC 와 NFD 의 같은 이름이 다른 파일이 되므로 클라이언트가 맞춰 보낸다.
 *    Harmony 의 색인도 Higgs 공간이면 NFC 경로로 적는다(커널의 `higgsPathOf`).
 */
export const toHiggsPath = (path: string): string => `/${path.normalize("NFC")}`;

/** Higgs 경로를 드라이브 경로로. 뿌리 밖이면 `undefined` 다. 다른 클라이언트가 NFD 로 썼어도 색인은 NFC 경로로 적는다 */
export const fromHiggsPath = (path: string): string | undefined => path.startsWith("/") && path.length > 1 ? path.slice(1).normalize("NFC") : undefined;

/** 색인의 파일 하나: 드라이브 경로와 그 지금 버전의 Higgs 해시 */
export interface HiggsIndexedFile
{
    readonly path: string;
    readonly hash: string | undefined;
}

/** Higgs main 의 파일 하나 */
export interface HeadFile
{
    readonly path: string;
    readonly hash: string;
    readonly size: number;
}

export interface IndexPlan
{
    /** 새 버전을 적을 파일(없던 파일이나 해시가 다른 파일) */
    readonly upsert: ReadonlyArray<HeadFile>;
    /** 색인에서 뺄 드라이브 경로(main 에 없는 파일) */
    readonly remove: ReadonlyArray<string>;
}

/**
 * 색인을 Higgs main 에 맞출 계획. 색인과 main 을 견주므로 두 번 셈해도 같고, commit 뒤 색인 전에 멈췄어도 다음 셈이 따라잡는다.
 * 드라이브 경로로 읽지 못하는 Higgs 경로(뿌리)는 건너뛴다.
 *
 * ⚠ main 에 NFC 와 NFD 의 같은 이름이 함께 있으면(Harmony 밖의 클라이언트가 NFD 로 썼다) 색인은 NFC 로 쓴 파일 하나를 적는다. 둘 사이를 오가며 버전을
 *    쌓지 않게 한다.
 */
export const indexPlan = (index: ReadonlyArray<HiggsIndexedFile>, head: ReadonlyArray<HeadFile>): IndexPlan =>
{
    const known = new Map(index.map((file) => [file.path, file.hash]));
    const present = new Set<string>();
    const upsert: HeadFile[] = [];

    const chosen = new Map<string, HeadFile>();

    for (const file of head)
    {
        const path = fromHiggsPath(file.path);
        if (path !== undefined && (!chosen.has(path) || file.path === file.path.normalize("NFC")))
        {
            chosen.set(path, file);
        }
    }

    for (const [path, file] of chosen)
    {
        present.add(path);
        if (known.get(path) !== file.hash)
        {
            upsert.push({ ...file, path });
        }
    }

    return { upsert, remove: index.filter((file) => !present.has(file.path)).map((file) => file.path) };
};
