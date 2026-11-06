"use client";

import type { AppPermission, ConsentItem } from "@os-playground/apps";
import { Switch } from "@os-playground/ui/components/switch";

/**
 * 앱의 권한 동의(9단계). 앱이 청한 권한마다 이름 · 한 줄 설명 · 켜고 끄는 단추가 선다. 설치할 때와 설치한 앱의 권한을 고칠 때 함께 쓴다.
 *
 * ⚠ 줄은 커널이 정한다(`@os-playground/apps` 의 `consentItems`). 이 조각은 켠 것을 위로 알리기만 하고 저장하지 않는다.
 * ⚠ 다른 화면(앱 › 설치한 앱의 설치 · 권한 대화 상자)이 끼워 쓴다. 바깥 틀과 저장 단추는 끼우는 쪽이 갖는다.
 */
export function AppConsent({ items, chosen, onToggle, disabled = false }: {
    readonly items: ReadonlyArray<ConsentItem>;
    readonly chosen: ReadonlySet<AppPermission>;
    readonly onToggle: (permission: AppPermission, on: boolean) => void;
    readonly disabled?: boolean;
})
{
    if (items.length === 0)
    {
        return <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">따로 허용할 권한이 없어요.</p>;
    }

    return (
        <ul aria-label="권한" className="flex flex-col divide-y rounded-lg border">
            {items.map((item) => (
                <li key={item.permission} data-permission={item.permission} className="flex items-center gap-3 px-4 py-3">
                    <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">{item.title}</span>
                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{item.description}</span>
                    </span>
                    <Switch aria-label={item.title} checked={chosen.has(item.permission)} disabled={disabled} onCheckedChange={(on) => onToggle(item.permission, on)} />
                </li>
            ))}
        </ul>
    );
}

/**
 * 「개발자에게 대화 보여 주기」(7d-3). 스토어의 앱에만 서고 기본은 꺼짐이다. 켜면 그 앱을 만든 개발자가 콘솔에서 이 조직의 대화를 가명으로,
 * 앱이 대화를 읽도록 허용한 범위(`conversation.read`) 안에서 본다. 권한과 따로 묻는다.
 */
export function ShareConversations({ checked, onChange, disabled = false }: { readonly checked: boolean; readonly onChange: (on: boolean) => void; readonly disabled?: boolean })
{
    return (
        <div data-slot="share-conversations" className="flex items-center gap-3 rounded-lg border px-4 py-3">
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">개발자에게 대화 보여 주기</span>
                <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">켜면 이 앱을 만든 개발자가 이 조직에서 앱과 나눈 대화를 볼 수 있어요. 사람과 에이전트 이름은 가리고, 앱이 대화를 읽도록 허용한 범위까지만 보여요.</span>
            </span>
            <Switch aria-label="개발자에게 대화 보여 주기" checked={checked} disabled={disabled} onCheckedChange={onChange} />
        </div>
    );
}

/** 켠 권한의 모음을 하나 바꾼 새 모음. 끼우는 쪽의 상태를 고칠 때 쓴다 */
export const toggled = (chosen: ReadonlySet<AppPermission>, permission: AppPermission, on: boolean): ReadonlySet<AppPermission> =>
{
    const next = new Set(chosen);

    if (on)
    {
        next.add(permission);
    }
    else
    {
        next.delete(permission);
    }

    return next;
};
