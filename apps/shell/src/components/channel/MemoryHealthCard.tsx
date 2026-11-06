"use client";

import type { MemoryHealth } from "@os-playground/agents";

import { healthLabel, healthTone } from "@/lib/memoryHealth";

/** 공간 하나의 메모리 건강도(2026-11-06). 점수와 한마디, 손볼 것의 제안이다. 점수는 도메인의 `memoryHealth` 가 낸다 */
export function MemoryHealthCard({ health }: { readonly health: MemoryHealth })
{
    return (
        <section aria-label="메모리 건강도" className="flex flex-col gap-2 rounded-md border p-4">
            <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tabular-nums">{health.score}</span>
                <span className="text-sm text-muted-foreground">점 · {healthTone(health.score)}</span>
            </div>
            {health.issues.length === 0 ? null : (
                <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
                    {health.issues.map((issue) => <li key={issue.kind}>{healthLabel(issue)}</li>)}
                </ul>
            )}
        </section>
    );
}
