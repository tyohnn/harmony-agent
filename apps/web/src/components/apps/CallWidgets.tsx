"use client";

import type { Call } from "@os-playground/session";

import { AppWidget } from "./AppWidget";

/**
 * 도구 호출 묶음 아래에 서는 앱의 화면들. 화면이 붙은 호출이 없으면 아무것도 그리지 않는다.
 *
 * ⚠ 대화(`components/transcript`)는 도구 호출을 그리는 자리에서 이것 하나만 호출한다. 나머지는 이 폴더가 갖는다.
 */
export function CallWidgets({ calls }: { readonly calls: ReadonlyArray<Call> })
{
    const widgets = calls.flatMap((call) => (call.widget === undefined ? [] : [{ id: call.id, widget: call.widget, inputPartial: call.inputPartial === true }]));

    if (widgets.length === 0)
    {
        return null;
    }

    return (
        <div className="flex flex-col gap-3 pt-2">
            {widgets.map(({ id, widget, inputPartial }) => <AppWidget key={id} toolUseId={id} widget={widget} inputPartial={inputPartial} />)}
        </div>
    );
}
