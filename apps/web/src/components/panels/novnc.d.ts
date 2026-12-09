/**
 * noVNC(`@novnc/novnc`)는 타입을 싣지 않는다. 데스크톱 사이드 패널이 쓰는 것만 적는다(2026-11-23, 1.7.0 의 `core/rfb.js`).
 * 열린 WebSocket 을 그대로 받는다. 문지기에게 키를 먼저 보낸 뒤 넘긴다.
 */
declare module "@novnc/novnc"
{
    export default class RFB extends EventTarget
    {
        constructor(target: HTMLElement, urlOrChannel: string | WebSocket, options?: { readonly shared?: boolean });
        viewOnly: boolean;
        scaleViewport: boolean;
        resizeSession: boolean;
        background: string;
        disconnect(): void;
        focus(): void;
    }
}
