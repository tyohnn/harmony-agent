/** 패키지의 머리가 설 줄인가. 묶음이 있는 줄이 첫 줄이거나 앞 줄과 묶음이 다르면 머리가 선다 */
export const startsGroup = (items: ReadonlyArray<{ readonly group?: string }>, index: number): boolean =>
    items[index]?.group !== undefined && (index === 0 || items[index - 1]?.group !== items[index]?.group);
