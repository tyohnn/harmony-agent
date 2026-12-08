"use client";

import { Suspense, useState } from "react";

import { Button } from "@os-playground/ui/components/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@os-playground/ui/components/sheet";
import { Menu } from "@os-playground/ui/icons";

import { DocsNav } from "./DocsNav";
import { DocsNavList } from "./DocsNavList";

/** 좁은 화면에서 왼쪽 칸 대신 여는 차례의 서랍. 페이지를 고르면 닫힌다 */
export function DocsMobileNav()
{
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);

    return (
        <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger render={<Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="문서 목록 열기" />}>
                <Menu aria-hidden />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 overflow-y-auto">
                <SheetHeader>
                    <SheetTitle>문서</SheetTitle>
                </SheetHeader>
                <div className="px-4 pb-8">
                    <Suspense fallback={<DocsNavList onNavigate={close} />}>
                        <DocsNav onNavigate={close} />
                    </Suspense>
                </div>
            </SheetContent>
        </Sheet>
    );
}
