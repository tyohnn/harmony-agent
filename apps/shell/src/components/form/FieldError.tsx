import type { ReactNode } from "react";

import { Info } from "@os-playground/ui/icons";

/**
 * 칸 아래의 오류 한 줄. 칸에는 `aria-invalid` 를 주어 테두리를 붉게 하고, 이 문구는 `id` 로 칸의 `aria-describedby` 에 잇는다.
 *
 * ⚠ 칸 하나의 문제에 쓴다. 양식 전체가 실패한 한 줄은 `ErrorText` 가 맡는다.
 */
export function FieldError({ id, children }: { readonly id: string; readonly children: ReactNode })
{
    return (
        <p id={id} role="alert" className="flex items-start gap-1.5 text-[length:var(--ui-text-sm)] text-destructive">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>{children}</span>
        </p>
    );
}

/** 칸에 붙일 속성. 오류가 있으면 붉은 테두리와 오류 문구의 연결을 켠다 */
export const invalidProps = (id: string, error: string | undefined): { readonly "aria-invalid"?: true; readonly "aria-describedby"?: string } =>
    error === undefined ? {} : { "aria-invalid": true, "aria-describedby": id };
