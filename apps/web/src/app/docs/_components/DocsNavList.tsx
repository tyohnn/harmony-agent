import Link from "next/link";

import { cn } from "@os-playground/ui/lib/utils";

import { DOC_GROUPS, docHref } from "../_lib/nav";

/**
 * 문서의 차례. 그룹 이름 아래에 페이지가 한 줄씩 서고, 지금 페이지는 강조된다. 넓은 화면의 왼쪽 칸과 좁은 화면의 서랍이 함께 쓴다.
 * 지금 주소를 모르는 동안(`active` 가 없다)에는 강조 없이 같은 모양으로 선다.
 */
export function DocsNavList({ active, onNavigate }: { readonly active?: string; readonly onNavigate?: () => void })
{
    return (
        <nav aria-label="문서 목록" className="flex flex-col gap-6 text-sm">
            {DOC_GROUPS.map((group) => (
                <div key={group.title} className="flex flex-col gap-1">
                    <h2 className="px-3 pb-1 text-xs font-semibold text-foreground">{group.title}</h2>
                    <ul className="flex flex-col gap-0.5 border-l border-border">
                        {group.pages.map((page) =>
                        {
                            const href = docHref(page.slug);
                            const current = active === href;

                            return (
                                <li key={page.slug}>
                                    <Link
                                        href={href}
                                        onClick={onNavigate}
                                        aria-current={current ? "page" : undefined}
                                        className={cn(
                                            "-ml-px flex border-l px-3 py-1.5 transition-colors",
                                            current
                                                ? "border-primary font-medium text-primary"
                                                : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                                        )}
                                    >
                                        {page.title}
                                    </Link>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </nav>
    );
}
