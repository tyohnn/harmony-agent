"use client";

import { useState } from "react";
import { Schema } from "effect";

import { CATEGORY_LIMIT, STORE_CATEGORIES } from "@os-playground/apps";
import { Button } from "@os-playground/ui/components/button";
import { Checkbox } from "@os-playground/ui/components/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@os-playground/ui/components/dialog";

import { ErrorText } from "@/components/screen/ErrorText";
import { paths } from "@/lib/paths";
import { json, send } from "@/lib/request";

/**
 * 독립 스킬을 스토어에 올리는 창(2026-11-10). 카테고리를 네 개까지 고르고 올리면 지금 판이 심사 줄로 선다. 올린 뒤에는 심사자가 게시하기 전까지 탐색에 서지 않는다.
 */
const Made = Schema.Struct({ id: Schema.String, status: Schema.String });

export function SkillPublishDialog({ skillId, open, onOpenChange, onSent }: { readonly skillId: string; readonly open: boolean; readonly onOpenChange: (open: boolean) => void; readonly onSent: () => void })
{
    const [chosen, setChosen] = useState<ReadonlyArray<string>>([]);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const toggle = (category: string, on: boolean): void => setChosen(on ? [...chosen, category] : chosen.filter((each) => each !== category));

    const submit = (): void =>
    {
        setSaving(true);
        setError(null);
        void send(Made, paths.skillPublishApi(skillId), json("POST", { categories: chosen })).then((sent) =>
        {
            setSaving(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            setChosen([]);
            onOpenChange(false);
            onSent();
        });
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>스토어에 올리기</DialogTitle>
                    <DialogDescription>지금 판이 심사를 거쳐 게시되면 모든 조직의 탐색에 서고, 다른 조직이 추가하면 복사돼요.</DialogDescription>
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
                    <Button disabled={saving} onClick={submit}>올리기</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
