import type { ReactNode } from "react";

/**
 * 실패를 알리는 한 줄. 화면마다 손으로 적던 `<p role="alert" className="… text-destructive">` 를 한곳에 둔다.
 *
 * ⚠ 크기는 둘이다. 화면 전체가 실패했을 때는 `md`(본문 크기), 칸 · 카드 하나가 실패했을 때는 `sm` 이다.
 */
const SIZE = { md: "", sm: "text-[length:var(--ui-text-sm)]" } as const;

export function ErrorText({ size = "md", children }: { readonly size?: keyof typeof SIZE; readonly children: ReactNode })
{
    return <p role="alert" className={`${SIZE[size]} text-destructive`.trim()}>{children}</p>;
}
