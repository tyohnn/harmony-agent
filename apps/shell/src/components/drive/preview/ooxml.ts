import JSZip from "jszip";

/**
 * 오피스 파일(DOCX · PPTX · XLSX)은 XML 을 담은 zip 이다. 미리 보기 프레임이 그 안을 읽는 공용 걸음.
 *
 * ⚠ 이름공간 접두사는 파일마다 다를 수 있어 요소는 항상 로컬 이름으로 찾는다.
 * ⚠ 관계(`.rels`)의 대상은 그 부분의 폴더에서 푼 상대 경로다. `/` 로 시작하면 꾸러미의 뿌리부터다. 바깥(`TargetMode="External"`)은 따르지 않는다.
 */
export type Zip = JSZip;

export const openZip = (bytes: ArrayBuffer): Promise<Zip> => JSZip.loadAsync(bytes);

export const readXml = async (zip: Zip, path: string): Promise<Document | undefined> =>
{
    const text = await zip.file(path)?.async("string");

    if (text === undefined)
    {
        return undefined;
    }

    const doc = new DOMParser().parseFromString(text, "application/xml");

    return doc.getElementsByTagName("parsererror").length > 0 ? undefined : doc;
};

/** 바로 아래 자식 가운데 로컬 이름이 맞는 것들 */
export const kids = (element: Element | undefined, name: string): ReadonlyArray<Element> =>
    element === undefined ? [] : Array.from(element.children).filter((child) => child.localName === name);

export const kid = (element: Element | undefined, name: string): Element | undefined => kids(element, name)[0];

/** 자손 가운데 로컬 이름이 맞는 것들(문서 턴) */
export const descendants = (element: Element | Document | undefined, name: string): ReadonlyArray<Element> =>
    element === undefined ? [] : Array.from(element.getElementsByTagNameNS("*", name));

/** `a/b/c` 처럼 자식을 차례로 따라간다 */
export const walk = (element: Element | undefined, ...names: ReadonlyArray<string>): Element | undefined =>
    names.reduce<Element | undefined>((at, name) => kid(at, name), element);

/** 접두사와 상관없이 로컬 이름으로 속성을 읽는다(`r:id` · `r:embed` 처럼) */
export const attr = (element: Element | undefined, name: string): string | undefined =>
{
    if (element === undefined)
    {
        return undefined;
    }

    const plain = element.getAttribute(name);

    if (plain !== null)
    {
        return plain;
    }

    return Array.from(element.attributes).find((one) => one.localName === name)?.value;
};

/**
 * 관계 번호(`r:id` · `r:embed`). 이름공간이 붙은 속성만 본다.
 * ⚠ `<p:sldId id="256" r:id="rId2">` 처럼 같은 로컬 이름의 맨 속성이 함께 있으면 `attr` 은 맨 속성을 읽는다
 */
export const relAttr = (element: Element | undefined, name: string): string | undefined =>
    element === undefined ? undefined : Array.from(element.attributes).find((one) => one.localName === name && one.namespaceURI !== null)?.value;

export const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/") + 1);

/** 부분 안의 상대 경로를 꾸러미 안의 경로로 푼다 */
export const resolvePart = (base: string, target: string): string =>
{
    const joined = target.startsWith("/") ? target.slice(1) : `${folderOf(base)}${target}`;
    const parts: Array<string> = [];

    for (const piece of joined.split("/"))
    {
        if (piece === "..")
        {
            parts.pop();
        }
        else if (piece !== "." && piece !== "")
        {
            parts.push(piece);
        }
    }

    return parts.join("/");
};

/** 한 부분의 관계: 번호 → 꾸러미 안의 경로(바깥 대상은 뺀다) */
export const relsOf = async (zip: Zip, part: string): Promise<ReadonlyMap<string, { readonly path: string; readonly type: string }>> =>
{
    const relsPath = `${folderOf(part)}_rels/${part.slice(part.lastIndexOf("/") + 1)}.rels`;
    const doc = await readXml(zip, relsPath);
    const found = new Map<string, { readonly path: string; readonly type: string }>();

    for (const rel of descendants(doc, "Relationship"))
    {
        const id = attr(rel, "Id");
        const target = attr(rel, "Target");

        if (id !== undefined && target !== undefined && attr(rel, "TargetMode") !== "External")
        {
            found.set(id, { path: resolvePart(part, target), type: attr(rel, "Type") ?? "" });
        }
    }

    return found;
};

/** 꾸러미의 본 문서(`officeDocument` 관계의 대상) */
export const mainPart = async (zip: Zip, fallback: string): Promise<string> =>
{
    const rels = await relsOf(zip, "");

    return Array.from(rels.values()).find((rel) => rel.type.endsWith("/officeDocument"))?.path ?? fallback;
};

const IMAGE_TYPES: Readonly<Record<string, string>> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    svg: "image/svg+xml",
};

/**
 * 꾸러미 안의 그림 하나를 `blob:` 주소로 만든다. 그림이 아니면(EMF · WMF 등) `undefined` 다.
 * ⚠ SVG 도 `<img>` 로만 그려서 그 안의 스크립트는 실행되지 않는다
 */
export const imageUrl = async (zip: Zip, path: string): Promise<string | undefined> =>
{
    const type = IMAGE_TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];
    const bytes = type === undefined ? undefined : await zip.file(path)?.async("uint8array");

    return bytes === undefined ? undefined : URL.createObjectURL(new Blob([bytes.slice()], { type }));
};
