import { attr, descendants, relAttr, kid, kids, mainPart, openZip, readXml, relsOf, walk } from "./ooxml";

/**
 * XLSX 를 시트마다 글자의 표로 읽는다. 셀의 값(공유 문자열 · 바로 적은 텍스트 · 수 · 참거짓 · 오류)만 옮기고 서식 · 수식 · 병합 · 그림은 옮기지 않는다.
 *
 * ⚠ 수는 날짜 서식(내장 14~22 · 45~47, 또는 y · m · d 가 든 사용자 서식)이 걸렸을 때만 날짜로 적는다. 그 밖의 수는 서식 없이 적는다.
 * ⚠ 시트마다 앞의 `MAX_ROWS` 줄 · `MAX_COLS` 칸만 읽고 넘친 것은 `truncated` 로 알린다. 미리 보기가 큰 파일에 멈추지 않게 한다.
 */
export const MAX_ROWS = 500;
export const MAX_COLS = 50;

export interface Sheet
{
    readonly name: string;
    readonly rows: ReadonlyArray<ReadonlyArray<string>>;
    readonly truncated: boolean;
}

/** `B12` 의 칸 글자를 0 부터 세는 칸 번호로 옮긴다. 칸 글자가 없으면 `undefined` */
export const columnIndex = (reference: string): number | undefined =>
{
    const letters = /^([A-Z]+)/i.exec(reference)?.[1]?.toUpperCase();

    if (letters === undefined)
    {
        return undefined;
    }

    return Array.from(letters).reduce((sum, letter) => sum * 26 + (letter.charCodeAt(0) - 64), 0) - 1;
};

/** 칸 번호를 헤더 글자(`A` · `Z` · `AA`)로 옮긴다 */
export const columnName = (index: number): string =>
{
    let rest = index + 1;
    let name = "";

    while (rest > 0)
    {
        const digit = (rest - 1) % 26;

        name = `${String.fromCharCode(65 + digit)}${name}`;
        rest = Math.floor((rest - 1) / 26);
    }

    return name;
};

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** 서식이 날짜 · 시각인가. 따옴표 안의 텍스트와 `[색]` · `[$-ko]` 같은 꾸밈은 빼고 본다 */
export const isDateFormat = (id: number, code: string | undefined): boolean =>
{
    if (BUILTIN_DATE_FORMATS.has(id))
    {
        return true;
    }

    if (code === undefined)
    {
        return false;
    }

    const bare = code.replace(/"[^"]*"/g, "").replace(/\[[^\]]*\]/g, "").replace(/\\./g, "");

    return /[ymdhs]/i.test(bare) && !/^general$/i.test(bare.trim());
};

/** 1900 체계의 일련번호를 `YYYY-MM-DD`(시각이 있으면 ` HH:MM`)로 적는다 */
export const serialDate = (serial: number): string =>
{
    // ⚠ 엑셀은 1900-02-29 가 있는 것처럼 센다. 그래서 1899-12-30 을 0 으로 두면 3월부터 맞는다
    const millis = Math.round((serial - 25569) * 86400) * 1000;
    const date = new Date(millis);
    const day = date.toISOString().slice(0, 10);
    const time = date.toISOString().slice(11, 16);

    return time === "00:00" ? day : `${day} ${time}`;
};

/** 수를 적는다. 부동소수의 꼬리(0.30000000000000004)는 열두 자리에서 자른다 */
export const numberText = (value: string): string =>
{
    const number = Number(value);

    return Number.isFinite(number) ? String(Number(number.toPrecision(12))) : value;
};

const textOf = (element: Element | undefined): string =>
    element === undefined ? "" : descendants(element, "t").filter((t) => t.parentElement?.localName !== "rPh").map((t) => t.textContent ?? "").join("");

export const readWorkbook = async (bytes: ArrayBuffer): Promise<ReadonlyArray<Sheet>> =>
{
    const zip = await openZip(bytes);
    const book = await mainPart(zip, "xl/workbook.xml");
    const [workbook, rels] = await Promise.all([readXml(zip, book), relsOf(zip, book)]);
    const relList = Array.from(rels.values());
    const stringsPath = relList.find((rel) => rel.type.endsWith("/sharedStrings"))?.path;
    const stylesPath = relList.find((rel) => rel.type.endsWith("/styles"))?.path;
    const [stringsDoc, stylesDoc] = await Promise.all([stringsPath === undefined ? undefined : readXml(zip, stringsPath), stylesPath === undefined ? undefined : readXml(zip, stylesPath)]);
    const strings = kids(stringsDoc?.documentElement, "si").map(textOf);
    const codes = new Map(descendants(walk(stylesDoc?.documentElement, "numFmts"), "numFmt").map((format) => [Number(attr(format, "numFmtId")), attr(format, "formatCode")]));
    const dateStyles = kids(walk(stylesDoc?.documentElement, "cellXfs"), "xf").map((xf) =>
    {
        const id = Number(attr(xf, "numFmtId") ?? "0");

        return isDateFormat(id, codes.get(id));
    });
    const sheets = descendants(walk(workbook?.documentElement, "sheets"), "sheet");

    return Promise.all(sheets.map(async (sheet): Promise<Sheet> =>
    {
        const path = rels.get(relAttr(sheet, "id") ?? "")?.path;
        const doc = path === undefined ? undefined : await readXml(zip, path);
        const rows: Array<Array<string>> = [];
        let truncated = false;
        let width = 0;

        for (const row of kids(walk(doc?.documentElement, "sheetData"), "row"))
        {
            const at = Number(attr(row, "r") ?? rows.length + 1) - 1;

            if (at >= MAX_ROWS)
            {
                truncated = true;
                break;
            }

            const cells: Array<string> = [];

            kids(row, "c").forEach((cell, order) =>
            {
                const column = columnIndex(attr(cell, "r") ?? "") ?? order;

                if (column >= MAX_COLS)
                {
                    truncated = true;

                    return;
                }

                const type = attr(cell, "t") ?? "n";
                const value = kid(cell, "v")?.textContent ?? "";
                const style = Number(attr(cell, "s") ?? "0");

                cells[column] = type === "s"
                    ? (strings[Number(value)] ?? "")
                    : type === "inlineStr"
                        ? textOf(kid(cell, "is"))
                        : type === "b"
                            ? (value === "1" ? "TRUE" : "FALSE")
                            : type === "n" && value !== "" && dateStyles[style] === true
                                ? serialDate(Number(value))
                                : type === "n" && value !== ""
                                    ? numberText(value)
                                    : value;
            });

            rows[at] = Array.from(cells, (cell) => cell ?? "");
            width = Math.max(width, cells.length);
        }

        return { name: attr(sheet, "name") ?? "", rows: Array.from(rows, (row) => [...(row ?? []), ...Array<string>(Math.max(0, width - (row?.length ?? 0))).fill("")]), truncated };
    }));
};
