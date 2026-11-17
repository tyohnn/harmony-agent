import { attr, descendants, relAttr, imageUrl, kid, kids, mainPart, openZip, readXml, relsOf, walk, type Zip } from "./ooxml";

/**
 * PPTX 를 슬라이드마다 상자의 목록으로 읽는다. 상자는 텍스트 상자 · 그림 · 표이고, 위치와 크기는 슬라이드에 대한 비율이다.
 *
 * ⚠ 옮기는 것은 위치 · 텍스트(크기 · 굵게 · 기울임 · 색 · 맞춤) · 단색 채우기 · 그림 · 표의 텍스트다. 테마 색 · 그러데이션 · 도형의 모양 ·
 *    차트 · SmartArt · 애니메이션은 옮기지 않는다. 미리 보기는 무엇이 들었는지 알아보는 데까지다.
 * ⚠ 자리 표시자(제목 · 본문)는 슬라이드에 위치가 없으면 레이아웃, 그다음 마스터의 같은 자리 표시자에서 위치를 빌린다.
 * ⚠ 슬라이드는 앞의 `MAX_SLIDES` 장만 읽는다.
 */
export const MAX_SLIDES = 100;

export interface Run
{
    readonly text: string;
    readonly size?: number;
    readonly bold: boolean;
    readonly italic: boolean;
    readonly color?: string;
}

export interface Paragraph
{
    readonly runs: ReadonlyArray<Run>;
    readonly align: "left" | "center" | "right" | "justify";
}

interface Frame
{
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export type Box = Frame & (
    | { readonly kind: "text"; readonly paragraphs: ReadonlyArray<Paragraph>; readonly fill?: string; readonly size: number; readonly anchor: "top" | "middle" | "bottom" }
    | { readonly kind: "image"; readonly src: string }
    | { readonly kind: "table"; readonly rows: ReadonlyArray<ReadonlyArray<string>>; readonly size: number }
);

export interface Slide
{
    readonly background?: string;
    readonly boxes: ReadonlyArray<Box>;
}

export interface Deck
{
    /** 슬라이드의 폭과 높이(pt) */
    readonly width: number;
    readonly height: number;
    readonly slides: ReadonlyArray<Slide>;
    readonly truncated: boolean;
}

const EMU_PER_PT = 12700;

type Place = (frame: Frame) => Frame;

const color = (holder: Element | undefined): string | undefined =>
{
    const value = attr(walk(holder, "solidFill", "srgbClr"), "val");

    return value !== undefined && /^[0-9a-f]{6}$/i.test(value) ? `#${value}` : undefined;
};

const frameOf = (xfrm: Element | undefined): Frame | undefined =>
{
    const off = kid(xfrm, "off");
    const ext = kid(xfrm, "ext");

    if (off === undefined || ext === undefined)
    {
        return undefined;
    }

    return { x: Number(attr(off, "x") ?? 0), y: Number(attr(off, "y") ?? 0), w: Number(attr(ext, "cx") ?? 0), h: Number(attr(ext, "cy") ?? 0) };
};

/** 자리 표시자의 키. 번호가 있으면 번호로, 없으면 종류로 짝을 찾는다 */
interface PlaceholderKey
{
    readonly type: string;
    readonly idx?: string;
}

const placeholderOf = (shape: Element): PlaceholderKey | undefined =>
{
    const ph = descendants(kids(shape, "nvSpPr")[0] ?? kids(shape, "nvPicPr")[0], "ph")[0];

    if (ph === undefined)
    {
        return undefined;
    }

    const idx = attr(ph, "idx");

    return { type: attr(ph, "type") ?? "body", ...(idx === undefined ? {} : { idx }) };
};

const isTitle = (key: PlaceholderKey | undefined): boolean => key?.type === "title" || key?.type === "ctrTitle";

/** 레이아웃 · 마스터에 선 자리 표시자들의 위치 */
const placeholderFrames = (doc: Document | undefined): ReadonlyArray<{ readonly key: PlaceholderKey; readonly frame: Frame }> =>
    descendants(doc, "sp").flatMap((shape) =>
    {
        const key = placeholderOf(shape);
        const frame = frameOf(walk(shape, "spPr", "xfrm"));

        return key === undefined || frame === undefined ? [] : [{ key, frame }];
    });

const findFrame = (list: ReadonlyArray<{ readonly key: PlaceholderKey; readonly frame: Frame }>, key: PlaceholderKey): Frame | undefined =>
    (key.idx === undefined ? undefined : list.find((one) => one.key.idx === key.idx)?.frame)
    ?? list.find((one) => one.key.type === key.type || (isTitle(one.key) && isTitle(key)))?.frame;

const paragraphsOf = (body: Element | undefined): ReadonlyArray<Paragraph> =>
    kids(body, "p").map((paragraph) =>
    {
        const algn = attr(kid(paragraph, "pPr"), "algn");
        const runs = Array.from(paragraph.children).flatMap((child): ReadonlyArray<Run> =>
        {
            if (child.localName === "br")
            {
                return [{ text: "\n", bold: false, italic: false }];
            }

            if (child.localName !== "r" && child.localName !== "fld")
            {
                return [];
            }

            const props = kid(child, "rPr");
            const size = attr(props, "sz");
            const fill = color(props);

            return [{
                text: kid(child, "t")?.textContent ?? "",
                bold: attr(props, "b") === "1",
                italic: attr(props, "i") === "1",
                ...(size === undefined ? {} : { size: Number(size) / 100 }),
                ...(fill === undefined ? {} : { color: fill }),
            }];
        });

        return { runs, align: algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : "left" };
    });

/** 마스터의 글자 크기(pt): 제목 · 본문 · 그 밖 */
interface Sizes
{
    readonly title: number;
    readonly body: number;
    readonly other: number;
}

const sizeIn = (styles: Element | undefined, name: string, fallback: number): number =>
{
    const size = attr(walk(styles, name, "lvl1pPr", "defRPr"), "sz");

    return size === undefined ? fallback : Number(size) / 100;
};

interface Context
{
    readonly zip: Zip;
    readonly rels: ReadonlyMap<string, { readonly path: string; readonly type: string }>;
    readonly inherited: ReadonlyArray<{ readonly key: PlaceholderKey; readonly frame: Frame }>;
    readonly sizes: Sizes;
}

const shapesOf = async (tree: Element | undefined, place: Place, context: Context): Promise<ReadonlyArray<Box>> =>
{
    const boxes: Array<Box> = [];

    for (const shape of Array.from(tree?.children ?? []))
    {
        switch (shape.localName)
        {
            case "sp":
            {
                const key = placeholderOf(shape);
                const own = frameOf(walk(shape, "spPr", "xfrm"));
                const frame = own ?? (key === undefined ? undefined : findFrame(context.inherited, key));
                const body = kid(shape, "txBody");
                const fill = color(kid(shape, "spPr"));
                const paragraphs = paragraphsOf(body);
                const hasText = paragraphs.some((paragraph) => paragraph.runs.some((run) => run.text.trim() !== ""));
                const anchor = attr(kid(body, "bodyPr"), "anchor");

                if (frame !== undefined && (hasText || fill !== undefined))
                {
                    boxes.push({
                        ...place(frame),
                        kind: "text",
                        paragraphs,
                        ...(fill === undefined ? {} : { fill }),
                        size: isTitle(key) ? context.sizes.title : key === undefined ? context.sizes.other : context.sizes.body,
                        anchor: anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : anchor === undefined && isTitle(key) ? "middle" : "top",
                    });
                }

                break;
            }
            case "pic":
            {
                const frame = frameOf(walk(shape, "spPr", "xfrm"));
                const target = context.rels.get(relAttr(walk(shape, "blipFill", "blip"), "embed") ?? "");
                const src = target === undefined ? undefined : await imageUrl(context.zip, target.path);

                if (frame !== undefined && src !== undefined)
                {
                    boxes.push({ ...place(frame), kind: "image", src });
                }

                break;
            }
            case "graphicFrame":
            {
                const frame = frameOf(kid(shape, "xfrm"));
                const table = descendants(shape, "tbl")[0];

                if (frame !== undefined && table !== undefined)
                {
                    const rows = kids(table, "tr").map((row) => kids(row, "tc").map((cell) => paragraphsOf(kid(cell, "txBody")).map((paragraph) => paragraph.runs.map((run) => run.text).join("")).join("\n")));

                    boxes.push({ ...place(frame), kind: "table", rows, size: context.sizes.other });
                }

                break;
            }
            case "grpSp":
            {
                const xfrm = walk(shape, "grpSpPr", "xfrm");
                const outer = frameOf(xfrm);
                const chOff = kid(xfrm, "chOff");
                const chExt = kid(xfrm, "chExt");

                if (outer === undefined || chOff === undefined || chExt === undefined)
                {
                    boxes.push(...await shapesOf(shape, place, context));
                    break;
                }

                const cx = Number(attr(chOff, "x") ?? 0);
                const cy = Number(attr(chOff, "y") ?? 0);
                const sx = outer.w / (Number(attr(chExt, "cx") ?? 0) || 1);
                const sy = outer.h / (Number(attr(chExt, "cy") ?? 0) || 1);

                boxes.push(...await shapesOf(shape, (inner) => place({ x: outer.x + (inner.x - cx) * sx, y: outer.y + (inner.y - cy) * sy, w: inner.w * sx, h: inner.h * sy }), context));
                break;
            }
            default:
                break;
        }
    }

    return boxes;
};

export const readDeck = async (bytes: ArrayBuffer): Promise<Deck> =>
{
    const zip = await openZip(bytes);
    const main = await mainPart(zip, "ppt/presentation.xml");
    const [presentation, rels] = await Promise.all([readXml(zip, main), relsOf(zip, main)]);
    const size = walk(presentation?.documentElement, "sldSz");
    const widthEmu = Number(attr(size, "cx") ?? 12192000);
    const heightEmu = Number(attr(size, "cy") ?? 6858000);
    const ids = descendants(walk(presentation?.documentElement, "sldIdLst"), "sldId");
    const place: Place = (frame) => ({ x: frame.x / widthEmu, y: frame.y / heightEmu, w: frame.w / widthEmu, h: frame.h / heightEmu });
    const slides: Array<Slide> = [];

    for (const id of ids.slice(0, MAX_SLIDES))
    {
        const path = rels.get(relAttr(id, "id") ?? "")?.path;

        if (path === undefined)
        {
            continue;
        }

        const [doc, slideRels] = await Promise.all([readXml(zip, path), relsOf(zip, path)]);
        const layoutPath = Array.from(slideRels.values()).find((rel) => rel.type.endsWith("/slideLayout"))?.path;
        const layoutRels = layoutPath === undefined ? undefined : await relsOf(zip, layoutPath);
        const masterPath = layoutRels === undefined ? undefined : Array.from(layoutRels.values()).find((rel) => rel.type.endsWith("/slideMaster"))?.path;
        const [layout, master] = await Promise.all([layoutPath === undefined ? undefined : readXml(zip, layoutPath), masterPath === undefined ? undefined : readXml(zip, masterPath)]);
        const styles = walk(master?.documentElement, "txStyles");
        const background = color(walk(doc?.documentElement, "cSld", "bg", "bgPr")) ?? color(walk(layout?.documentElement, "cSld", "bg", "bgPr")) ?? color(walk(master?.documentElement, "cSld", "bg", "bgPr"));
        const boxes = await shapesOf(walk(doc?.documentElement, "cSld", "spTree"), place, {
            zip,
            rels: slideRels,
            inherited: [...placeholderFrames(layout), ...placeholderFrames(master)],
            sizes: { title: sizeIn(styles, "titleStyle", 44), body: sizeIn(styles, "bodyStyle", 28), other: sizeIn(styles, "otherStyle", 18) },
        });

        slides.push({ ...(background === undefined ? {} : { background }), boxes });
    }

    return { width: widthEmu / EMU_PER_PT, height: heightEmu / EMU_PER_PT, slides, truncated: ids.length > MAX_SLIDES };
};
