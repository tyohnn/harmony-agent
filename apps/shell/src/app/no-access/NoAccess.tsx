"use client";

import { useState } from "react";

import { AuthScreen } from "@os-playground/blocks/auth-screen";
import { Button } from "@os-playground/ui/components/button";

import { CreateOrgDialog } from "@/app/(app)/_components/CreateOrgDialog";
import { logout } from "@/lib/meApi";
import { paths } from "@/lib/paths";

/**
 * 들어왔지만 어느 조직의 구성원도 아닌 사람의 자리. 조직을 새로 만들거나(12c) 다른 계정으로 들어갈 수 있게 로그아웃을 둔다.
 *
 * ⚠ 조직에서 빠진 사람도 여기로 온다. 초대를 다시 받으면 링크로 들어온다.
 */
export function NoAccess()
{
    const [creating, setCreating] = useState(false);

    return (
        <AuthScreen brand={{ strong: "OS", rest: "Playground" }}>
            <h2 className="mt-10 text-lg font-semibold">속한 조직이 없어요</h2>
            <p className="mt-2 text-sm text-muted-foreground">조직의 소유자에게 초대를 부탁하거나 새 조직을 만들어 주세요.</p>
            <div className="mt-6 flex gap-2">
                <Button type="button" onClick={() => setCreating(true)}>조직 만들기</Button>
                <Button type="button" variant="outline" onClick={() => void logout().then(() => window.location.assign(paths.login()))}>로그아웃</Button>
            </div>
            <CreateOrgDialog open={creating} onOpenChange={setCreating} />
        </AuthScreen>
    );
}
