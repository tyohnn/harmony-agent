/* tslint:disable */
/* eslint-disable */

/**
 * 바이트를 조각으로 자른 끝 자리들. 마지막 값은 바이트의 길이다. 빈 바이트면 비어 있다.
 */
export function chunk_ends(data: Uint8Array | number[]): Uint32Array;

/**
 * 이 경로를 내용으로 합치는 엔진이 있는가. 없으면 양쪽이 다르게 고친 파일은 충돌이다.
 */
export function has_engine(path: string): boolean;

/**
 * base 에서 갈라진 head 와 mine 을 합친 바이트. 합치지 못하면 까닭을 담아 던진다.
 * base 가 없으면 양쪽이 따로 만든 파일이다.
 */
export function merge(path: string, base: Uint8Array | number[] | null | undefined, head: Uint8Array | number[], mine: Uint8Array | number[]): Uint8Array;
