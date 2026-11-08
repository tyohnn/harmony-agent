"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import { instanceMemory, type MemoryView } from "@/lib/agentsApi";
import { paths } from "@/lib/paths";

/**
 * 배포 상세 › 구성의 「메모리」. 배포의 메모리 저장소와 지금의 기억 파일들을 보인다.
 */
export function DeploymentMemory({ deploymentId }: { readonly deploymentId: string })
{
    const [view, setView] = useState<MemoryView | undefined | null>(null);

    useEffect(() =>
    {
        void instanceMemory(deploymentId).then(setView);
    }, [deploymentId]);

    if (view === null || view === undefined)
    {
        return <p className="text-muted-foreground">{view === null ? "메모리를 읽는 중이에요." : "메모리를 읽지 못했어요."}</p>;
    }

    return (
        <div data-slot="memory" className="flex flex-col gap-2 rounded-md bg-muted/40 p-3 text-[length:var(--ui-text-sm)]">
            <p className="text-muted-foreground">메모리 저장소 「{view.store.name}」 · 홈의 <code className="font-mono">.memory/{view.store.name}/</code></p>
            <Link href={paths.driveSpace({ kind: "agent", instanceId: deploymentId })} className="self-start text-primary underline-offset-4 hover:underline">드라이브에서 보기</Link>
            {view.memories.length === 0
                ? <p className="text-muted-foreground">아직 적은 기억이 없어요. 세션에서 그 폴더에 적은 파일이 여기에 쌓여요.</p>
                : view.memories.map((memory) => (
                    <div key={memory.path} className="flex flex-col gap-1">
                        <span className="font-mono">{memory.path}</span>
                        <pre className="whitespace-pre-wrap rounded bg-background px-2 py-1 font-mono text-[length:var(--ui-text-xs)]">{memory.content}</pre>
                    </div>
                ))}
        </div>
    );
}
