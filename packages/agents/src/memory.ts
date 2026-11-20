/**
 * 옛 메모리 저장소(`os.memory_store` · `os.memory` · `os.memory_version`). Managed Agents 의 메모리 저장소처럼 세션 사이에 남는 작은 글 파일들이었다.
 *
 * ⚠ **2026-11-06 부터 쓰지 않는다.** 메모리는 드라이브 공간의 `memory/` 폴더다(`memory-folder.ts`). 이 표는 옮기는 길(커널의 `memory-move.ts`)만 읽고,
 *    고용할 때 서는 저장소는 고용한 에이전트 표의 참조 때문에 남는다. 표를 삭제하는 일은 다음 마이그레이션의 몫이다.
 *
 * ⚠ **바꿀 때마다 불변 버전이 쌓인다.** 버전은 무엇을 했는지(`created` · `modified` · `deleted`)와 누가 했는지(세션 · 사람 · 앱)를 적는다.
 *    앱은 9단계의 `memory.write` 로 그 고용한 에이전트의 메모리 가운데 앱의 폴더(`apps/<앱>/`)에 쓰고, 버전에는 앱과 앱을 호출한 세션이 남는다.
 * ⚠ 파일 하나는 100KB 까지다. 경로는 저장소 안의 상대 경로이고 `..` 로 나가지 못한다.
 * ⚠ 세션에는 저장소가 작업 폴더의 `.memory/<저장소 이름>/` 으로 펼쳐지고, 시스템 프롬프트에 그 자리를 알리는 짧은 글이 붙는다.
 *    Managed Agents 의 자체 호스팅 샌드박스가 저장소를 다운로드해 맞추는 방식과 같다.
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

/** 옛 기억의 조직 공개 범위의 키(12b). 범위 없이 적은 지난 기억도 이 범위다 */
export const ORG_MEMORY = "org";

/** 2026-11-06 전에 홈에 기억을 펼치던 폴더. 지금은 펼치지 않고, 본보기 저장소를 홈에 펼칠 때 이 폴더를 건너뛴다 */
export const MEMORY_DIR = ".memory";

/** 저장소 안의 경로로 쓸 수 있는지. 상대 경로이고, 나가지 않고, 빈 조각이 없어야 한다 */
export const validMemoryPath = (path: string): boolean =>
{
    const parts = path.split("/");

    return path !== "" && !path.startsWith("/") && parts.every((part) => part !== "" && part !== "." && part !== "..");
};

export const fitsMemory = (content: string): boolean => new TextEncoder().encode(content).length <= MEMORY_LIMIT;
