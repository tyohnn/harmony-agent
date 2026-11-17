import type { CaptureKind, CompileFile, ExtractedFact, MemoryPlace, MemoryType, Rewritten } from "@os-playground/agents";

/**
 * 백그라운드 정리기의 포트(`Compiler`)와 정리기가 모델에 보이는 모양. 실물은 `compiler-anthropic.ts`, 테스트는 가짜를 넣는다.
 * 흐름은 `memory-compile.ts`, 파일마다 고쳐 쓰는 일은 `memory-compile-write.ts` 에 있다.
 */

/** 범위 하나를 모델에 보이는 것 */
export interface CompilePlace
{
    readonly root: string;
    readonly kind: MemoryPlace["kind"];
    /** 그 범위의 PROFILE.md. 없으면 비운다 */
    readonly profile?: string;
    /** 그 범위의 MEMORY.md */
    readonly index?: string;
    /** 메모리 파일의 줄(경로 · 이름 · 설명 · type) */
    readonly files: ReadonlyArray<string>;
}

export interface ExtractInput
{
    readonly kind: CaptureKind;
    readonly text: string;
    readonly places: ReadonlyArray<CompilePlace>;
}

export interface RewriteInput
{
    readonly place: CompilePlace;
    /** 메모리 도구의 경로 */
    readonly path: string;
    readonly name: string;
    readonly description: string;
    readonly type: MemoryType;
    /** 지금 파일의 텍스트. 새 파일이면 없다 */
    readonly current?: string;
    readonly claims: ReadonlyArray<string>;
    /** 거짓이면 새 파일의 이름 · 설명이 임시 값이라, 모델이 frontmatter 에 이름과 설명을 지어 적는다(2026-11-12) */
    readonly named: boolean;
}

/** 정리기의 모델. 사실을 뽑고, 파일 하나를 고쳐 쓴다 */
export interface Compiler
{
    extract(input: ExtractInput): Promise<ReadonlyArray<ExtractedFact>>;
    rewrite(input: RewriteInput): Promise<Rewritten>;
}

export interface CompileOutcome
{
    readonly written: ReadonlyArray<string>;
    readonly contested: ReadonlyArray<string>;
}

/** 정리기가 읽은 범위 하나: 범위 · 모델에 보일 것 · 메모리 파일 */
export type ReadPlace = { readonly place: MemoryPlace; readonly view: CompilePlace; readonly files: ReadonlyArray<CompileFile> };
