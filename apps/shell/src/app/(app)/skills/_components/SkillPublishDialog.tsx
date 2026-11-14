"use client";

import { useState, useTransition } from "react";

import { CATEGORY_LIMIT, STORE_CATEGORIES } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { ErrorText } from "@/components/screen/ErrorText";
import { publishSkillAction } from "@/app/(app)/_lib/skillActions";

/**
 * 독립 스킬을 스토어에 올리는 창(2026-11-10). 카테고리를 네 개까지 선택하고 업로드하면 지금 버전이 심사 줄로 선다. 업로드한 뒤에는 심사자가 게시하기 전까지 탐색에 서지 않는다.
 *
 * ⚠ 업로드는 Server Action 이다. 성공하면 서버가 상세를 다시 그려 「스토어 심사 중」 배지가 선다(2026-11-12).
 */
export function SkillPublishDialog({ skillId, open, onOpenChange }: { readonly skillId: string; readonly open: boolean; readonly onOpenChange: (open: boolean) => void })
{
    const [chosen, setChosen] = useState<ReadonlyArray<string>>([]);
    const [saving, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    const toggle = (category: string, on: boolean): void => setChosen(on ? [...chosen, category] : chosen.filter((each) => each !== category));

    const submit = (): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            const sent = await publishSkillAction(skillId, chosen);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setChosen([]);
            onOpenChange(false);
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>스토어에 업로드</DialogTitle>
                    <DialogDescription>심사를 거쳐 게시하면 다른 조직이 이 스킬을 추가할 수 있어요.</DialogDescription>
                </DialogHeader>
                <fieldset className="flex flex-col gap-2">
                    <legend className="text-[length:var(--ui-text-sm)] font-medium">{`카테고리 (${CATEGORY_LIMIT}개까지)`}</legend>
                    <div className="grid max-h-64 grid-cols-2 gap-x-4 gap-y-2 overflow-y-auto">
                        {STORE_CATEGORIES.map((category) =>
                        {
                            const on = chosen.includes(category);

                            return (
                                <label key={category} className="flex items-center gap-2 text-[length:var(--ui-text-sm)]">
                                    <Checkbox checked={on} disabled={saving || (!on && chosen.length >= CATEGORY_LIMIT)} onCheckedChange={(next) => toggle(category, next === true)} />
                                    {category}
                                </label>
                            );
                        })}
                    </div>
                </fieldset>
                {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
                <DialogFooter>
                    <Button variant="ghost" onClick={() => onOpenChange(false)}>닫기</Button>
                    <Button disabled={saving} onClick={submit}>업로드</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
