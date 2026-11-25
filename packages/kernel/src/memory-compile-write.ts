import {
    dropDuplicateFacts,
    finishedContent,
    MEMORY_INDEX,
    namedPlan,
    planFacts,
    toolPathOf,
    type ExtractedFact,
    type FilePlan,
    type MemoryPlace,
} from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { readDriveFile, writeDriveFile, type DriveCaller } from "./drive";
import { markContested } from "./memory-contest";
import type { CompileOutcome, Compiler, ReadPlace } from "./memory-compiler";

/**
 * 정리기의 쓰기 쪽: 모은 사실을 파일마다 계획해 한 번씩 고쳐 쓴다(2026-11-12, 실물 시험의 ④ ⑤). MEMORY.md 는 쓰지 않는다. 정리기가 쓰는 프로젝트의
 * MEMORY.md 는 코디네이터의 자리다(2026-11-18).
 * 날것을 잡고 묶는 흐름은 `memory-compile.ts` 다.
 */

/** 고쳐 쓴 것 하나. 충돌이면 표시만 하고, 아니면 쓸 글과 (이름을 지었으면 바뀐) 계획이다 */
type Drafted =
    | { readonly kind: "write"; readonly plan: FilePlan; readonly content: string; readonly baseVersion: number }
    | { readonly kind: "contested"; readonly path: string }
    | { readonly kind: "skip" };

/** 사실 하나와 그 사실을 낸 날것의 번호 */
export interface SourcedFact
{
    readonly fact: ExtractedFact;
    readonly captureId: string;
}

/**
 * 충돌을 낸 날것(2026-11-12). 모델이 돌려준 주장 글이 사실 하나와 같으면 그 사실의 날것이고, 아니면 그 파일의 주장을 낸 날것이 하나뿐일 때 그 날것이다.
 * ⚠ 둘 다 아니면(글이 다르고 그 파일에 날것이 여럿) 어느 날것의 주장인지 알 수 없어 묶음의 첫 날것으로 적는다. 그 버전의 출처(`alsoCaptureIds`)에는 모두 남는다.
 * `sourced` 는 비지 않는다(사실이 없는 묶음은 `writeFacts` 를 호출하지 않는다)
 */
const originOf = (sourced: ReadonlyArray<SourcedFact>, claim: string, claims: ReadonlyArray<string>): string =>
{
    const exact = sourced.find((each) => each.fact.claim === claim);
    const behind = new Set(sourced.filter((each) => claims.includes(each.fact.claim)).map((each) => each.captureId));
    const [only] = behind;

    return exact?.captureId ?? (behind.size === 1 && only !== undefined ? only : sourced[0]?.captureId ?? "");
};

/**
 * 모은 사실을 파일마다 한 번씩 고쳐 써서 버전 하나로 쓴다(2026-11-12, 실물 시험의 ⑤). 시계 한 번에 같은 자리로 간 날것들의 사실을 함께 계획하므로, 한 파일의
 * 버전은 사실마다가 아니라 한 번 오른다.
 */
export const writeFacts = async (sourced: ReadonlyArray<SourcedFact>, read: ReadonlyArray<ReadPlace>, targets: ReadonlyArray<MemoryPlace>, compiler: Compiler, by: DriveCaller, config: KernelConfig, now: Date): Promise<CompileOutcome> =>
{
    const facts = sourced.map((each) => each.fact);
    const plans = planFacts(dropDuplicateFacts(facts, new Map(read.flatMap((each) => (each.view.index === undefined ? [] : [[each.place.root, each.view.index] as const])))), targets, new Map(read.map((each) => [each.place.root, each.files])));
    const taken = new Map(read.map((each) => [each.place.root, new Set([...each.files.map((file) => file.path), ...plans.filter((plan) => plan.place.root === each.place.root).map((plan) => plan.path)])]));
    const written: Array<string> = [];
    const contested: Array<string> = [];

    const draft = async (plan: FilePlan): Promise<Drafted> =>
    {
        const view = read.find((each) => each.place.root === plan.place.root)?.view;
        const current = await readDriveFile(plan.place.space, plan.path, by, config);

        if (view === undefined || (current !== undefined && current.content === null))
        {
            return { kind: "skip" };
        }

        const rewritten = await compiler.rewrite({ place: view, path: toolPathOf(plan.place, plan.path), name: plan.name, description: plan.description, type: plan.type, ...(current === undefined || current.content === null ? {} : { current: current.content }), claims: plan.claims, named: plan.named });
        const used = taken.get(plan.place.root) ?? new Set<string>();
        const settled = namedPlan(plan, rewritten.content, used);
        const content = finishedContent(settled, rewritten.content);

        used.delete(plan.path);
        used.add(settled.path);

        if (content === undefined)
        {
            return { kind: "skip" };
        }

        const clash = rewritten.contested?.[0];

        if (current !== undefined && clash !== undefined && plan.path !== MEMORY_INDEX)
        {
            const mark = await markContested(plan.place.space, plan.path, { version: current.version, claim: clash.claim, existing: clash.existing, proposal: content, captureId: originOf(sourced, clash.claim, plan.claims) }, by, config, now);

            if (mark.kind === "conflict")
            {
                throw new Error(`정리하는 사이 ${toolPathOf(plan.place, plan.path)} 가 바뀌었어요`);
            }

            return mark.kind === "marked" ? { kind: "contested", path: toolPathOf(plan.place, plan.path) } : { kind: "skip" };
        }

        return { kind: "write", plan: settled, content, baseVersion: current?.version ?? 0 };
    };

    const put = async (plan: FilePlan, content: string, baseVersion: number): Promise<void> =>
    {
        const outcome = await writeDriveFile(plan.place.space, { path: plan.path, content, baseVersion }, by, config, now);

        if (outcome?.kind === "conflict")
        {
            throw new Error(`정리하는 사이 ${toolPathOf(plan.place, plan.path)} 가 바뀌었어요`);
        }

        // ⚠ 드라이브에 닿지 못했으면 던져 이 묶음을 다시 할 일로 둔다(정리는 세 번까지 다시 한다)
        if (outcome?.kind === "unavailable")
        {
            throw new Error(`드라이브에 연결하지 못해 ${toolPathOf(plan.place, plan.path)} 를 쓰지 못했어요`);
        }

        if (outcome?.kind === "written")
        {
            written.push(toolPathOf(plan.place, plan.path));
        }
    };

    for (const plan of plans)
    {
        const drafted = await draft(plan);

        if (drafted.kind === "contested")
        {
            contested.push(drafted.path);
        }

        if (drafted.kind !== "write")
        {
            continue;
        }

        await put(drafted.plan, drafted.content, drafted.baseVersion);
    }

    return { written, contested };
};
