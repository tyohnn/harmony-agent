/**
 * 메모리. Managed Agents 의 메모리 저장소처럼 세션 사이에 남는 작은 글 파일들이다(`memstore_` · `mem_` · `memver_`).
 *
 * ⚠ **바꿀 때마다 불변 판이 쌓인다.** 판은 무엇을 했는지(`created` · `modified` · `deleted`)와 누가 했는지(세션 · 사람 · 앱)를 적는다.
 *    앱은 9단계의 `memory.write` 로 그 배포의 메모리 가운데 앱의 폴더(`apps/<앱>/`)에 쓰고, 판에는 앱과 앱을 부른 세션이 남는다.
 * ⚠ 파일 하나는 100KB 까지다. 경로는 저장소 안의 상대 경로이고 `..` 로 나가지 못한다.
 * ⚠ 세션에는 저장소가 작업 폴더의 `.memory/<저장소 이름>/` 으로 펼쳐지고, 시스템 프롬프트에 그 자리를 알리는 짧은 글이 붙는다.
 *    Managed Agents 의 자체 호스팅 샌드박스가 저장소를 내려받아 맞추는 방식과 같다.
 */
export interface MemoryStore
{
    readonly id: string;
    readonly tenantId: string;
    readonly name: string;
    readonly description?: string;
    readonly createdAt: string;
}

export interface Memory
{
    readonly storeId: string;
    /** 기억의 범위(12b): `org` · `team:<번호>` · `project:<번호>` · `person:<사람 번호>`. 범위 없이 적은 지난 기억은 `org` 다 */
    readonly scope: string;
    readonly path: string;
    readonly content: string;
    readonly updatedAt: string;
}

export type MemoryActor =
    | { readonly type: "session_actor"; readonly sessionId: string }
    | { readonly type: "user_actor"; readonly userId: string }
    | { readonly type: "app_actor"; readonly appId: string; readonly sessionId: string };

export interface MemoryVersion
{
    readonly id: string;
    readonly storeId: string;
    readonly scope: string;
    readonly path: string;
    readonly operation: "created" | "modified" | "deleted";
    readonly content: string | null;
    readonly actor: MemoryActor;
    readonly createdAt: string;
}

export const MEMORY_LIMIT = 100 * 1024;

/** 조직 공개 범위의 열쇠(12b). 범위 없이 적은 지난 기억도 이 범위다. 범위의 모양과 고르는 규칙은 `audience.ts` 에 있다 */
export const ORG_MEMORY = "org";

export const MEMORY_DIR = ".memory";

/** 저장소 안의 경로로 쓸 수 있는지. 상대 경로이고, 나가지 않고, 빈 조각이 없어야 한다 */
export const validMemoryPath = (path: string): boolean =>
{
    const parts = path.split("/");

    return path !== "" && !path.startsWith("/") && parts.every((part) => part !== "" && part !== "." && part !== "..");
};

export const fitsMemory = (content: string): boolean => new TextEncoder().encode(content).length <= MEMORY_LIMIT;

/** 저장소를 펼친 자리를 알리는 시스템 프롬프트의 한 단락 */
export const memoryNote = (store: Pick<MemoryStore, "name" | "description">): string =>
    [
        `메모리 저장소 「${store.name}」가 작업 폴더의 ${MEMORY_DIR}/${store.name}/ 에 있습니다.`,
        store.description === undefined ? "" : store.description,
        "일을 시작하기 전에 읽고, 다음 세션에도 남길 것은 그 폴더의 파일로 적으세요. 비밀번호나 열쇠는 적지 마세요.",
    ].filter((line) => line !== "").join(" ");
