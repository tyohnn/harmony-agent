import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";

import { buttonVariants } from "@os-playground/ui/components/button";

import { paths } from "@/lib/paths";
import { supabaseServer } from "@/lib/supabase/server";

/**
 * 공개 화면(첫 화면 · 블로그 · 문서 · 새 소식)의 머리. 네 화면이 같은 머리를 달아야 한 사이트로 읽힌다.
 * 문서는 이 머리 아래에 제 사이드바를 세운다(`docs/layout.tsx`). 새 소식은 머리와 발치 사이에 판의 피드가 선다(`changelog/layout.tsx`).
 *
 * ⚠ **페이지를 여는 것은 링크로 그리고 모양만 버튼으로 입힌다**(`buttonVariants`). `Button` 에 링크를 끼우면
 *    `role="button"` 이 붙어 스크린리더가 링크를 단추로 읽는다.
 * ⚠ **세션을 읽는 조각만 `<Suspense>` 안쪽이다.** 나머지 머리와 본문은 프리렌더되고, 오른쪽 단추 하나만 요청 때 선다.
 *    로그인한 사람에게는 「앱 열기」, 아니면 「로그인」이다. 기다리는 동안은 「로그인」을 세운다. 눌러도 미들웨어가
 *    로그인한 사람을 제자리로 돌려보낸다.
 */
const NAV = [
    { label: "문서", href: paths.docs() },
    { label: "블로그", href: paths.blog() },
    { label: "새 소식", href: paths.changelog() },
] as const;

/**
 * 머리 아래에 사이드바를 세우는 틀(문서)이 바깥 상자에 다는 머리의 높이. 사이드바가 이만큼 내려 서고 본문의
 * 스크롤 상자가 이만큼 줄어든다.
 * ⚠ 머리의 `h-14` 와 같은 값이다. 하나를 고치면 다른 하나도 고친다.
 */
export const SITE_HEADER_HEIGHT = "[--site-header-height:3.5rem]";

export function SiteHeader({ current }: { readonly current?: string } = {})
{
    return (
        <header className="border-border bg-background sticky top-0 z-20 flex h-14 shrink-0 items-center gap-6 border-b px-6">
            <Link href={paths.landing()} className="font-semibold">OS Playground</Link>
            <nav aria-label="사이트" className="text-muted-foreground flex items-center gap-4 text-sm">
                {NAV.map((item) => (
                    <Link
                        key={item.href}
                        href={item.href}
                        aria-current={item.href === current ? "page" : undefined}
                        className="hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:font-medium"
                    >
                        {item.label}
                    </Link>
                ))}
            </nav>
            <div className="ml-auto">
                <AccountButton />
            </div>
        </header>
    );
}

/** 머리 오른쪽의 단추 하나 */
function AccountButton()
{
    return (
        <Suspense fallback={<SignInButton />}>
            <SessionButton />
        </Suspense>
    );
}

function SignInButton()
{
    return <Link data-slot="button" className={buttonVariants({ variant: "outline", size: "sm" })} href={paths.login()}>로그인</Link>;
}

async function SessionButton()
{
    await connection();

    const supabase = await supabaseServer();
    const { data } = await supabase.auth.getUser();

    return data.user === null
        ? <SignInButton />
        : <Link data-slot="button" className={buttonVariants({ size: "sm" })} href={paths.home()}>앱 열기</Link>;
}
