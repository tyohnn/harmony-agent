/**
 * e2e 가 띄우는 서버의 포트. 창은 `E2E_PORT`(기본 3801), 본보기 앱은 그 포트에 19 를 더한 자리(기본 3820), 가짜 브라우저 스트림(13b)은
 * 23 을 더한 자리(기본 3824)다.
 *
 * ⚠ 다른 작업 트리가 e2e 를 함께 돌리면 `E2E_PORT` 만 바꿔도 본보기 앱의 포트가 따라 바뀐다. 본보기 앱만 따로 옮길 때는
 *    `E2E_APP_PORT` 를 준다.
 */
export const E2E_PORT = Number(process.env.E2E_PORT ?? "3801");

export const SAMPLE_APP_PORT = Number(process.env.E2E_APP_PORT ?? String(E2E_PORT + 19));

export const SAMPLE_APP_URL = `http://127.0.0.1:${SAMPLE_APP_PORT}`;

/** 가짜 브라우저 스트림(`e2e/browser-stream.mjs`). 창의 커널은 `KERNEL_BROWSER_STREAM_URL` 로 이 주소를 돌려준다 */
export const BROWSER_STREAM_PORT = Number(process.env.E2E_BROWSER_STREAM_PORT ?? String(E2E_PORT + 23));

export const BROWSER_STREAM_URL = `http://127.0.0.1:${BROWSER_STREAM_PORT}`;
