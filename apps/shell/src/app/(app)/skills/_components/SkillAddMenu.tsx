"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ChevronDown, Pencil, Plus, Upload } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";

import { SkillCreateDialog } from "./SkillCreateDialog";

/**
 * 사용자 지정 › 스킬 위 줄 오른쪽 끝의 「+ 추가」 메뉴(실물 Claude 의 같은 버튼): 스킬 업로드(업로드 화면으로) · 스킬 만들기(다이얼로그).
 *
 * ⚠ 실물에는 「Claude 로 만들기」가 하나 더 있다. 새 세션을 말과 함께 여는 방법이 아직 없어 두지 않았다.
 */
export function SkillAddMenu()
{
    const router = useRouter();
    const [creating, setCreating] = useState(false);

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}><Plus data-icon="inline-start" aria-hidden />추가<ChevronDown data-icon="inline-end" aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => router.push(paths.skillUpload())}><Upload aria-hidden />스킬 업로드</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setCreating(true)}><Pencil aria-hidden />스킬 만들기</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <SkillCreateDialog open={creating} onOpenChange={setCreating} onCreated={(id) => router.push(paths.skill(id))} />
        </>
    );
}
