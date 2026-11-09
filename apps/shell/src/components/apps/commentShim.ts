/**
 * 화면 댓글(2026-11-09, 2a)을 위해 화면의 문서에 함께 심는 스크립트. `window.openai` 흉내(`OPENAI_SHIM`) 바로 뒤에 같은 함수 안에서 돌아
 * 흉내의 `host` · `notify` 를 함께 쓴다.
 *
 * ⚠ **댓글 모드가 꺼져 있으면 아무것도 보내지 않는다.** 사람이 틀의 댓글 단추를 켠 동안만(`os/comment-mode`) 누름과 고른 글을 창으로 보낸다.
 *    켠 동안에는 화면 본래의 누름(링크 · 단추)을 막는다. 고르려고 누른 것이 앱의 일을 하면 안 된다.
 * ⚠ 고정점은 셋이다. 요소를 누르면 이름표(`aria-label` 이나 보이는 글) · 참조(태그와 차례로 지은 선택자) · 누른 자리의 % 를, 글을 고르면 그 글을 보낸다.
 *    입력칸 · 글 상자 · 편집할 수 있는 칸 안의 고르기는 보내지 않는다. 사람이 쓰는 중인 값이 창으로 새지 않게 한다.
 * ⚠ **핀은 화면 안에 세운다.** 창이 보낸 핀(`os/pins`)을 고정점 자리에 문서 좌표로 세워 앱 안에서 스크롤해도 따라가게 한다. 고정점을 찾지 못한 핀은
 *    세우지 않는다. 보이는 자리 밖에 선 핀의 수를 알려(`os/pins-offscreen`) 창이 「댓글 더 보기 n」을 세운다.
 * ⚠ **스스로 고르는 화면**(`ui/initialize` 에 `os-playground/comments` 를 적은 화면, 창이 `self` 로 알린다)이면 고르지도 핀을 세우지도 않고
 *    `os:comment-mode` · `os:pins` 사건으로만 전한다. 그런 화면은 고정점(점 · 요소 · 글)을 제가 보낸다.
 * ⚠ 준비되면 `os/comments-ready` 를 알린다. 창이 그 뒤에 지금의 모드와 핀을 보낸다.
 * ⚠ 몸은 글이다. `OPENAI_SHIM` 과 같은 까닭으로 번들러가 손대지 않게 둔다. 테스트는 작은 가짜 DOM 에서 같은 글을 돌린다.
 */
export const COMMENT_SHIM = String.raw`
var comments = { on: false, self: false, pins: [], offscreen: -1, hovered: null, outline: "", selected: false, layer: null, queued: false };
var doc = window.document;

function nodeOf(target)
{
    return target && target.nodeType === 3 ? target.parentElement : target;
}

function within(el, test)
{
    var node = nodeOf(el);

    while (node)
    {
        if (test(node)) { return true; }
        node = node.parentElement;
    }

    return false;
}

function isPin(el) { return within(el, function (node) { return node.getAttribute && node.getAttribute("data-os-pin") !== null; }); }

function editable(el)
{
    return within(el, function (node)
    {
        var tag = node.tagName ? String(node.tagName).toLowerCase() : "";

        return tag === "input" || tag === "textarea" || node.isContentEditable === true;
    });
}

function labelOf(el)
{
    var aria = el.getAttribute ? el.getAttribute("aria-label") : null;
    var text = aria || el.innerText || el.textContent || "";

    return String(text).replace(/\s+/g, " ").trim().slice(0, 80);
}

function refOf(el)
{
    var parts = [];
    var node = el;

    while (node && node.tagName && String(node.tagName).toLowerCase() !== "html" && String(node.tagName).toLowerCase() !== "body")
    {
        var tag = String(node.tagName).toLowerCase();

        if (node.id && /^[A-Za-z][\w-]*$/.test(node.id))
        {
            parts.unshift(tag + "#" + node.id);
            break;
        }

        var parent = node.parentElement;
        var same = 0;
        var index = 0;
        var siblings = parent && parent.children ? parent.children : [];

        for (var i = 0; i < siblings.length; i += 1)
        {
            if (siblings[i].tagName === node.tagName)
            {
                same += 1;
                if (siblings[i] === node) { index = same; }
            }
        }

        parts.unshift(same > 1 ? tag + ":nth-of-type(" + index + ")" : tag);
        node = parent;
    }

    while (parts.length > 1 && parts.join(" > ").length > 200) { parts.shift(); }

    return parts.join(" > ").slice(0, 200);
}

function percent(value) { return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10; }

function rectOf(r) { return { left: r.left, top: r.top, width: r.width, height: r.height }; }

function unhover()
{
    if (comments.hovered && comments.hovered.style) { comments.hovered.style.outline = comments.outline; }
    comments.hovered = null;
}

function picking() { return comments.on && !comments.self; }

window.addEventListener("mouseover", function (event)
{
    var el = nodeOf(event.target);

    if (!picking() || !el || !el.style || isPin(el)) { return; }

    unhover();
    comments.hovered = el;
    comments.outline = el.style.outline || "";
    el.style.outline = "2px solid #3b82f6";
}, true);

window.addEventListener("mouseup", function ()
{
    var selection = picking() && window.getSelection ? window.getSelection() : null;
    var text = selection && !selection.isCollapsed ? String(selection.toString()) : "";

    if (text.trim() === "" || editable(selection.anchorNode) || isPin(selection.anchorNode)) { return; }

    comments.selected = true;
    notify("os/anchor", { anchor: { kind: "text", text: text }, rect: rectOf(selection.getRangeAt(0).getBoundingClientRect()) });
}, true);

window.addEventListener("click", function (event)
{
    var el = nodeOf(event.target);

    if (!picking() || !el || isPin(el)) { return; }

    event.preventDefault();
    event.stopPropagation();

    if (comments.selected)
    {
        comments.selected = false;

        return;
    }

    var r = el.getBoundingClientRect();
    var anchor = { kind: "element", label: labelOf(el), ref: refOf(el) };

    if (r.width > 0 && r.height > 0)
    {
        anchor.point = { x: percent((event.clientX - r.left) / r.width * 100), y: percent((event.clientY - r.top) / r.height * 100) };
    }

    notify("os/anchor", { anchor: anchor, rect: rectOf(r) });
}, true);

function query(ref)
{
    try { return ref ? doc.querySelector(ref) : null; } catch (error) { return null; }
}

function textSpot(text)
{
    if (!doc.createTreeWalker || !doc.createRange) { return null; }

    var needle = String(text).slice(0, 40);
    var walker = doc.createTreeWalker(doc.body, 4);
    var node = walker.nextNode();

    while (node)
    {
        var at = String(node.nodeValue || "").indexOf(needle);

        if (at >= 0)
        {
            var range = doc.createRange();

            range.setStart(node, at);
            range.setEnd(node, at + needle.length);

            var r = range.getBoundingClientRect();

            return { x: r.left + r.width, y: r.top };
        }

        node = walker.nextNode();
    }

    return null;
}

/** 핀이 설 자리(보이는 칸의 좌표). 찾지 못하면 null */
function spotOf(anchor)
{
    if (!anchor) { return null; }

    if (anchor.kind === "element")
    {
        var el = query(anchor.ref);

        if (!el) { return null; }

        var r = el.getBoundingClientRect();

        return anchor.point ? { x: r.left + r.width * anchor.point.x / 100, y: r.top + r.height * anchor.point.y / 100 } : { x: r.left + r.width, y: r.top };
    }

    if (anchor.kind === "point")
    {
        var root = doc.documentElement;

        return { x: root.scrollWidth * anchor.x / 100 - (window.scrollX || 0), y: root.scrollHeight * anchor.y / 100 - (window.scrollY || 0) };
    }

    return anchor.kind === "text" ? textSpot(anchor.text) : null;
}

function clear(node)
{
    while (node.firstChild) { node.removeChild(node.firstChild); }
}

function pinButton(pin, spot)
{
    var button = doc.createElement("button");

    button.setAttribute("type", "button");
    button.setAttribute("data-os-pin", pin.threadId);
    button.setAttribute("aria-label", "댓글 보기");
    button.style.cssText = "position:absolute;display:flex;gap:0;padding:2px;border-radius:999px;border:1px solid rgba(0,0,0,.2);background:#1f2937;cursor:pointer;transform:translate(-50%,-100%);";
    button.style.left = (spot.x + (window.scrollX || 0)) + "px";
    button.style.top = (spot.y + (window.scrollY || 0)) + "px";

    (pin.faces || []).forEach(function (face, index)
    {
        var dot = doc.createElement("span");

        dot.textContent = face;
        dot.style.cssText = "display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:999px;font:600 10px/1 system-ui,sans-serif;color:#111;background:" + (index === 0 ? "#facc15" : "#fb923c") + ";";
        button.appendChild(dot);
    });

    button.addEventListener("click", function (event)
    {
        event.preventDefault();
        event.stopPropagation();
        notify("os/pin-open", { threadId: pin.threadId, rect: rectOf(button.getBoundingClientRect()) });
    });

    return button;
}

function renderPins()
{
    comments.queued = false;

    if (comments.self || !doc || !doc.body) { return; }

    if (!comments.layer)
    {
        comments.layer = doc.createElement("div");
        comments.layer.setAttribute("data-os-pins", "");
        comments.layer.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;";
        doc.body.appendChild(comments.layer);
    }

    clear(comments.layer);

    var hidden = 0;
    var height = window.innerHeight || 0;

    comments.pins.forEach(function (pin)
    {
        var spot = spotOf(pin.anchor);

        if (!spot) { return; }

        if (spot.y < 0 || spot.y > height) { hidden += 1; }
        comments.layer.appendChild(pinButton(pin, spot));
    });

    if (hidden !== comments.offscreen)
    {
        comments.offscreen = hidden;
        notify("os/pins-offscreen", { count: hidden });
    }
}

function schedule()
{
    if (comments.queued || comments.pins.length === 0) { return; }

    comments.queued = true;

    if (typeof window.requestAnimationFrame === "function") { window.requestAnimationFrame(renderPins); } else { renderPins(); }
}

window.addEventListener("scroll", schedule);
window.addEventListener("resize", schedule);

if (typeof window.MutationObserver === "function" && doc && doc.body)
{
    new window.MutationObserver(function (mutations)
    {
        var mine = mutations.every(function (mutation) { return comments.layer && comments.layer.contains(mutation.target); });

        if (!mine) { schedule(); }
    }).observe(doc.body, { childList: true, subtree: true, characterData: true });
}

window.addEventListener("message", function (event)
{
    var message = event.data;

    if (event.source !== host || !message || message.jsonrpc !== "2.0") { return; }

    var params = message.params || {};

    if (message.method === "os/comment-mode")
    {
        comments.on = params.on === true;
        comments.self = params.self === true;

        if (!picking()) { unhover(); }
        if (doc && doc.documentElement && doc.documentElement.style) { doc.documentElement.style.cursor = picking() ? "crosshair" : ""; }
        if (comments.self) { window.dispatchEvent(new window.CustomEvent("os:comment-mode", { detail: { on: comments.on } })); }

        return;
    }

    if (message.method === "os/pins")
    {
        comments.pins = Array.isArray(params.pins) ? params.pins : [];

        if (comments.self)
        {
            window.dispatchEvent(new window.CustomEvent("os:pins", { detail: { pins: comments.pins } }));

            return;
        }

        renderPins();
    }
});

// 문서가 서기 전에 창이 보낸 모드와 핀은 닿지 않는다. 준비됐다고 알리면 창이 지금의 모드와 핀을 다시 보낸다
notify("os/comments-ready", {});
`;
