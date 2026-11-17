/**
 * 입력칸(textarea) 안의 글자 위치가 화면의 어디에 서는지. textarea 는 커서의 좌표를 주지 않으므로, 같은 글꼴 · 안쪽 여백 · 줄바꿈의 보이지 않는
 * 거울 상자에 그 위치까지의 텍스트를 적고 끝에 둔 표식의 위치를 측정한다.
 *
 * ⚠ 돌려주는 좌표는 textarea 의 왼쪽 위에서 측정한 것이고 스크롤을 뺐다. 줄의 위(`top`)와 줄의 높이(`height`)를 함께 준다.
 */
const COPIED = [
    "boxSizing", "width", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textTransform", "wordSpacing", "tabSize",
] as const;

export interface CaretPoint
{
    readonly left: number;
    readonly top: number;
    readonly height: number;
}

export const caretPoint = (field: HTMLTextAreaElement, index: number): CaretPoint =>
{
    const style = window.getComputedStyle(field);
    const mirror = document.createElement("div");
    const marker = document.createElement("span");

    for (const key of COPIED)
    {
        mirror.style[key] = style[key];
    }

    mirror.style.position = "absolute";
    mirror.style.visibility = "hidden";
    mirror.style.whiteSpace = "pre-wrap";
    mirror.style.overflowWrap = "break-word";
    mirror.style.top = "0";
    mirror.style.left = "-9999px";
    mirror.textContent = field.value.slice(0, index);
    // ⚠ 표식에 글자 하나를 두어 줄 끝의 빈칸에서도 높이가 선다
    marker.textContent = "\u200b";
    mirror.appendChild(marker);
    document.body.appendChild(mirror);

    const point = { left: marker.offsetLeft - field.scrollLeft, top: marker.offsetTop - field.scrollTop, height: marker.offsetHeight };

    mirror.remove();

    return point;
};
