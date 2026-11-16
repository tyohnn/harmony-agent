"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ChevronDown, Pencil, Plus, Upload } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";

import { SkillCreateDialog } from "./SkillCreateDialog";

/**
 * 조직 앱 페이지의 「스킬 추가」 메뉴(2026-11-16, 실물 Claude 의 같은 단추): 스킬 업로드(업로드 화면으로) · 스킬 만들기(창). 둘 다 이 조직 앱에 더한다.
 *
 * ⚠ 실물에는 「Claude 로 만들기」가 하나 더 있다. 새 세션을 말과 함께 여는 길이 아직 없어 두지 않았다.
 */
export function SkillAddMenu({ appId }: { readonly appId: string })
{
    const router = useRouter();
    const [creating, setCreating] = useState(false);

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}><Plus data-icon="inline-start" aria-hidden />스킬 추가<ChevronDown data-icon="inline-end" aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => router.push(paths.skillUpload(appId))}><Upload aria-hidden />스킬 업로드</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setCreating(true)}><Pencil aria-hidden />스킬 만들기</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <SkillCreateDialog appId={appId} open={creating} onOpenChange={setCreating} onCreated={(id) => router.push(paths.skill(id))} />
        </>
    );
}
