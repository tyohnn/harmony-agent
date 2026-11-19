"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@os-playground/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@os-playground/ui/components/dropdown-menu";
import { ChevronDown, Pencil, Plus, Upload } from "@os-playground/ui/icons";

import { paths } from "@/lib/paths";

import { SkillCreateDialog } from "./SkillCreateDialog";
import { SkillUploadDialog } from "./SkillUploadDialog";

/**
 * 조직 앱 상세의 「스킬 추가」 메뉴(2026-11-16, 실물 Claude 의 같은 단추): 스킬 업로드(파일 · ZIP 창) · 스킬 만들기(창). 둘 다 이 조직 앱에 더한다.
 * 만들면 그 스킬의 `SKILL.md` 를 연 「파일」 탭으로 간다(2026-11-17).
 *
 * ⚠ 실물에는 「Claude 로 만들기」가 하나 더 있다. 새 세션을 말과 함께 여는 길이 아직 없어 두지 않았다.
 */
export function SkillAddMenu({ appId }: { readonly appId: string })
{
    const router = useRouter();
    const [creating, setCreating] = useState(false);
    const [uploading, setUploading] = useState(false);

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}><Plus data-icon="inline-start" aria-hidden />스킬 추가<ChevronDown data-icon="inline-end" aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setUploading(true)}><Upload aria-hidden />스킬 업로드</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setCreating(true)}><Pencil aria-hidden />스킬 만들기</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <SkillCreateDialog appId={appId} open={creating} onOpenChange={setCreating} onCreated={(skill) => router.push(paths.appFiles(appId, `skills/${skill.name}/SKILL.md`))} />
            <SkillUploadDialog appId={appId} open={uploading} onOpenChange={setUploading} />
        </>
    );
}
