import {
    dropDuplicateFacts,
    finishedContent,
    MEMORY_INDEX,
    memoryLinks,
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
 * 정리기의 쓰기 쪽: 모은 사실을 파일마다 계획해 한 번씩 고쳐 쓰고, 새 파일을 DM 의 MEMORY.md 에 잇는다(2026-11-12, 실물 시험의 ④ ⑤).
 * 날것을 잡고 묶는 흐름은 `memory-compile.ts` 다.
 */

/** 새로 쓴 파일을 MEMORY.md 에 잇는 줄. 이미 가리키는 이름은 빼고, 텍스트 끝에 붙인 텍스트를 돌려준다. 붙일 줄이 없으면 `undefined` 다 */
const withLinks = (text: string, fresh: ReadonlyArray<FilePlan>): string | undefined =>
{
    const linked = memoryLinks(text);
    const lines = fresh.filter((plan) => !linked.includes(plan.name)).map((plan) => `- [[${plan.name}]]: ${plan.description}`);

    return lines.length === 0 ? undefined : `${text.replace(/\s*$/, "")}${text.trim() === "" ? "" : "\n"}${lines.join("\n")}\n`;
};

/**
 * 새 파일을 DM 의 MEMORY.md 에 한 줄로 잇는다. 이미 가리키면 둔다. 이번에 MEMORY.md 를 고쳐 쓴 계획이 있으면 그 버전에 함께 실었으므로 따로 쓰지 않는다
 * (2026-11-12, 실물 시험의 ⑤: 한 번에 MEMORY.md 의 버전이 둘 오르지 않게)
 */
const linkIndex = async (place: MemoryPlace, fresh: ReadonlyArray<FilePlan>, by: DriveCaller, config: KernelConfig, now: Date): Promise<void> =>
{
    // ⚠ 팀 · 프로젝트의 MEMORY.md 에는 잇지 않는다. 그 채널의 코디네이터가 고치는 몫이다. (에이전트 공간은 정리기가 아예 쓰지 않는다)
    if (place.kind !== "dm" || fresh.length === 0)
    {
        return;
    }

    const current = await readDriveFile(place.space, MEMORY_INDEX, by, config);
    const content = withLinks(current?.content ?? "", fresh);

    if (content !== undefined)
    {
        await writeDriveFile(place.space, { path: MEMORY_INDEX, content, baseVersion: current?.version ?? 0 }, by, config, now);
    }
};

/** 고쳐 쓴 것 하나. 충돌이면 표시만 하고, 아니면 쓸 텍스트와 (이름을 지었으면 바뀐) 계획이다 */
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
 * 충돌을 낸 날것(2026-11-12). 모델이 돌려준 주장 텍스트가 사실 하나와 같으면 그 사실의 날것이고, 아니면 그 파일의 주장을 낸 날것이 하나뿐일 때 그 날것이다.
 * ⚠ 둘 다 아니면(텍스트가 다르고 그 파일에 날것이 여럿) 어느 날것의 주장인지 알 수 없어 그룹의 첫 날것으로 적는다. 그 버전의 출처(`alsoCaptureIds`)에는 모두 남는다.
 * `sourced` 는 비지 않는다(사실이 없는 그룹은 `writeFacts` 를 호출하지 않는다)
 */
const originOf = (sourced: ReadonlyArray<SourcedFact>, claim: string, claims: ReadonlyArray<string>): string =>
{
    const exact = sourced.find((each) => each.fact.claim === claim);
    const behind = new Set(sourced.filter((each) => claims.includes(each.fact.claim)).map((each) => each.captureId));
    const [only] = behind;

    return exact?.captureId ?? (behind.size === 1 && only !== undefined ? only : sourced[0]?.captureId ?? "");
};

/**
 * 모은 사실을 파일마다 한 번씩 고쳐 써서 버전 하나로 쓴다(2026-11-12, 실물 시험의 ⑤). 시계 한 번에 같은 범위로 간 날것들의 사실을 함께 계획하므로, 한 파일의
 * 버전은 사실마다가 아니라 한 번 오른다. DM 의 MEMORY.md 는 새 파일의 줄까지 담아 마지막에 한 번 쓴다.
 */
export const writeFacts = async (sourced: ReadonlyArray<SourcedFact>, read: ReadonlyArray<ReadPlace>, targets: ReadonlyArray<MemoryPlace>, compiler: Compiler, by: DriveCaller, config: KernelConfig, now: Date): Promise<CompileOutcome> =>
{
    const facts = sourced.map((each) => each.fact);
    const plans = planFacts(dropDuplicateFacts(facts, new Map(read.flatMap((each) => (each.view.index === undefined ? [] : [[each.place.root, each.view.index] as const])))), targets, new Map(read.map((each) => [each.place.root, each.files])));
    const taken = new Map(read.map((each) => [each.place.root, new Set([...each.files.map((file) => file.path), ...plans.filter((plan) => plan.place.root === each.place.root).map((plan) => plan.path)])]));
    const written: Array<string> = [];
    const contested: Array<string> = [];
    const fresh: Array<FilePlan> = [];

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

    const put = async (plan: FilePlan, content: string, baseVersion: number): Promise<boolean> =>
    {
        const outcome = await writeDriveFile(plan.place.space, { path: plan.path, content, baseVersion }, by, config, now);

        if (outcome?.kind === "conflict")
        {
            throw new Error(`정리하는 사이 ${toolPathOf(plan.place, plan.path)} 가 바뀌었어요`);
        }

        if (outcome?.kind === "written")
        {
            written.push(toolPathOf(plan.place, plan.path));
        }

        return outcome?.kind === "written";
    };

    // ⚠ MEMORY.md 는 맨 뒤다. 새 파일의 이름이 정해진 뒤 그 줄까지 담아 한 번에 쓴다
    for (const plan of [...plans.filter((each) => each.path !== MEMORY_INDEX), ...plans.filter((each) => each.path === MEMORY_INDEX)])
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

        const linked = drafted.plan.path === MEMORY_INDEX && drafted.plan.place.kind === "dm"
            ? withLinks(drafted.content, fresh.filter((each) => each.place.root === drafted.plan.place.root)) ?? drafted.content
            : drafted.content;

        if ((await put(drafted.plan, linked, drafted.baseVersion)) && !drafted.plan.existing && drafted.plan.path !== MEMORY_INDEX)
        {
            fresh.push(drafted.plan);
        }
    }

    for (const place of targets)
    {
        const indexWritten = written.includes(toolPathOf(place, MEMORY_INDEX));

        if (!indexWritten)
        {
            await linkIndex(place, fresh.filter((plan) => plan.place.root === place.root), by, config, now);
        }
    }

    return { written, contested };
};
