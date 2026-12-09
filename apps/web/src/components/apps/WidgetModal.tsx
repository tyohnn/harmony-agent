"use client";

import { Dialog, DialogContent, DialogTitle } from "@os-playground/ui/components/dialog";

import { WidgetFrame } from "./WidgetFrame";
import type { ModalRequest, WidgetHost } from "./WidgetStage";

/**
 * 화면이 연 모달(`window.openai.requestModal`). 같은 앱의 화면 프레임을 대화 위의 대화 상자에 띄운다.
 *
 * ⚠ 모달 안의 화면은 `window.openai.view` 가 `{ mode: "modal", params }` 다. 화면이 닫기(`requestClose`)를 호출하거나 사람이 닫으면
 *    모달이 닫힌다. 프레임을 주지 않았으면 그 화면의 프레임을 다시 띄운다(OpenAI 문서).
 * ⚠ 모달의 화면도 같은 도구 호출의 넣은 값과 답을 받고, 화면 상태도 같은 도구 호출의 것을 쓴다.
 */
export function WidgetModal({ host, request }: { readonly host: WidgetHost; readonly request: ModalRequest })
{
    const cached = host.resources.get(request.toolUseId);
    const name = cached?.ok === true ? cached.value.name ?? request.widget.tool : request.widget.tool;

    return (
        <Dialog open onOpenChange={(open) => (open ? undefined : host.closeModal())}>
            <DialogContent data-slot="app-widget-modal" className="flex h-[70vh] max-w-3xl flex-col gap-3 sm:max-w-3xl">
                <DialogTitle>{name}</DialogTitle>
                <WidgetFrame
                    key={`${request.toolUseId} ${request.uri}`}
                    host={host}
                    toolUseId={request.toolUseId}
                    widget={request.widget}
                    place="inline"
                    inputPartial={false}
                    variant={{ kind: "modal", uri: request.uri, ...(request.params === undefined ? {} : { params: request.params }) }}
                />
            </DialogContent>
        </Dialog>
    );
}
