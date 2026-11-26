import { createHash } from "node:crypto";

import type { HiggsSpaces } from "@os-playground/agents";

/**
 * Higgs(프로젝트 공간의 드라이브)를 커널에 넣는 자리(`docs/decisions/2026-11-26-Higgs-를-패키지로-묶어-서버-안에서-부른다.md`).
 *
 * 포트의 모양은 `@os-playground/agents` 의 `store-higgs.ts` 가, 구현(엔진과 저장)은 `@os-playground/higgs` 가 갖는다. 앱이 그 구현을 지어
 * `installHiggs` 로 넣는다. 저장(`installStore`)과 같은 길이다. 프로젝트 공간을 Higgs 에 두면 바이트와 이력은 Higgs 가 갖고, 드라이브의 줄은 Harmony 의 색인이다.
 */
export {
    HiggsUnavailable,
    type HiggsAccessLevel,
    type HiggsAuthor,
    type HiggsChange,
    type HiggsChunk,
    type HiggsConflict,
    type HiggsFile,
    type HiggsOpen,
    type HiggsOutcome,
    type HiggsSession,
    type HiggsSpaces,
} from "@os-playground/agents";

export const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/**
 * 커널에 넣은 Higgs. 세션과 드라이브 이름의 머리(`higgsDriveName` 의 `prefix`)다. 커널의 설정(`KernelEnv.higgs`)에 실린다.
 */
export interface HiggsInstall
{
    readonly spaces: HiggsSpaces;
    readonly prefix: string;
}
