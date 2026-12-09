"use client";

import { useId, useState, useTransition } from "react";

import { ruleLines, RULE_LINE_LIMITS } from "@os-playground/agents";
import { Button } from "@os-playground/ui/components/button";
import { Label } from "@os-playground/ui/components/label";
import { Textarea } from "@os-playground/ui/components/textarea";

import { saveProjectRulesAction } from "@/app/(app)/_lib/projectActions";
import { ErrorText } from "@/components/screen/ErrorText";
import type { ProjectRules } from "@/lib/projectApi";

/**
 * 프로젝트의 규칙(2026-11-18). 「이렇게 하라 / 하지 마라」는 약속을 한 줄에 하나씩 적고, 에이전트의 규칙과 함께 시스템 프롬프트의 「## 규칙」에 실린다.
 * 사실은 규칙이 아니라 메모리에 둔다.
 *
 * ⚠ 규칙은 서버가 창을 열 때 읽어 넘기고 저장은 Server Action 이다. 고칠 수 없는 사람에게는 목록만 선다. 빈 줄 · 겹친 줄은 저장할 때 걷는다(`ruleLines`).
 */
export function RulesField({ projectId, rules }: {
    readonly projectId: string;
    /** 서버가 읽은 규칙. 읽지 못했으면 칸을 세우지 않는다 */
    readonly rules: ProjectRules | undefined;
})
{
    const fieldId = useId();
    const [saved, setSaved] = useState<ProjectRules | undefined>(rules);
    const [draft, setDraft] = useState((rules?.rules ?? []).join("\n"));
    const [error, setError] = useState<string | null>(null);
    const [saving, startSaving] = useTransition();

    if (saved === undefined)
    {
        return null;
    }

    if (!saved.editable)
    {
        return (
            <section aria-label="규칙" className="flex flex-col gap-1">
                <h3 className="text-[length:var(--ui-text-sm)] font-medium">규칙</h3>
                {saved.rules.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 규칙이 없어요.</p>
                    : <ul className="list-disc pl-5 text-[length:var(--ui-text-sm)]">{saved.rules.map((rule) => <li key={rule}>{rule}</li>)}</ul>}
            </section>
        );
    }

    const lines = ruleLines(draft);
    const unchanged = lines.join("\n") === saved.rules.join("\n");

    return (
        <form
            aria-label="규칙"
            className="flex flex-col gap-1.5"
            onSubmit={(event) =>
            {
                event.preventDefault();
                startSaving(async () =>
                {
                    setError(null);

                    const sent = await saveProjectRulesAction(projectId, lines);

                    if (!sent.ok)
                    {
                        setError(sent.error);

                        return;
                    }

                    setSaved(sent.value);
                    setDraft(sent.value.rules.join("\n"));
                });
            }}
        >
            <Label htmlFor={fieldId}>규칙</Label>
            <Textarea id={fieldId} rows={4} placeholder={"한 줄에 하나씩 적어요\n예: 마감 전날에는 배포하지 않아요"} value={draft} onChange={(event) => setDraft(event.target.value)} />
            <div className="flex items-center gap-3">
                <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{lines.length}/{RULE_LINE_LIMITS.count}줄 · 사실은 메모리에 적어요</span>
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <Button type="submit" size="sm" variant="outline" className="ml-auto" disabled={saving || unchanged}>규칙 저장</Button>
            </div>
        </form>
    );
}
