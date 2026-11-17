/** 패키지의 헤더가 설 줄인가. 그룹이 있는 줄이 첫 줄이거나 앞 줄과 그룹이 다르면 헤더가 선다 */
export const startsGroup = (items: ReadonlyArray<{ readonly group?: string }>, index: number): boolean =>
    items[index]?.group !== undefined && (index === 0 || items[index - 1]?.group !== items[index]?.group);
