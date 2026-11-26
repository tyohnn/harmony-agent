/**
 * Higgs 의 엔진(`engine/` 의 Rust 를 WASM 으로 지은 `wasm/`). 조각을 자르고, 양쪽이 같은 파일을 다르게 고쳤을 때 형식의 단위로 합친다.
 *
 * ⚠ **`wasm/` 은 지은 결과물이다.** 엔진의 Rust 를 고치면 `npm run build:engine -w @os-playground/higgs` 로 다시 짓고 함께 커밋한다.
 * ⚠ 조각의 자리는 엔진이 고정한 값으로 정한다. 같은 바이트는 언제나 같은 조각이 되어, 같은 내용은 한 번만 저장된다.
 * ⚠ 합치는 단위: CSV 는 칸, JSONL 은 덧붙인 줄, Markdown 은 줄, 한글 문서(hwp · hwpx)는 문단. 그 밖의 형식은 내용으로 합치지 않는다.
 * ⚠ WASM 은 처음 부를 때 읽는다(5MB). 커널을 가져오기만 하는 길(콘솔 · 다른 창구)이 그 파일을 읽지 않는다.
 */

export type MergeResult =
    | { readonly ok: true; readonly bytes: Uint8Array }
    | { readonly ok: false; readonly reason: string };

export interface HiggsEngine
{
    /** 조각마다의 끝 자리. 마지막 값은 바이트의 길이이고, 빈 바이트면 비어 있다 */
    chunkEnds(bytes: Uint8Array): Promise<ReadonlyArray<number>>;
    /** 이 경로를 내용으로 합치는 엔진이 있는가 */
    canMerge(path: string): Promise<boolean>;
    /** base 에서 갈라진 head 와 mine 을 합친다. base 가 없으면 양쪽이 따로 만든 파일이다 */
    merge(path: string, base: Uint8Array | undefined, head: Uint8Array, mine: Uint8Array): Promise<MergeResult>;
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : "합치지 못했습니다");

let loaded: Promise<typeof import("../wasm/higgs_wasm.js")> | undefined;

const wasm = (): Promise<typeof import("../wasm/higgs_wasm.js")> => (loaded ??= import("../wasm/higgs_wasm.js"));

export const higgsEngine: HiggsEngine = {
    chunkEnds: async (bytes) => Array.from((await wasm()).chunk_ends(bytes)),
    canMerge: async (path) => (await wasm()).has_engine(path),
    merge: async (path, base, head, mine) =>
    {
        const engine = await wasm();

        try
        {
            return { ok: true, bytes: engine.merge(path, base, head, mine) };
        }
        catch (error)
        {
            return { ok: false, reason: reasonOf(error) };
        }
    },
};
