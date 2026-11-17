/**
 * pdf.js 의 워커 꾸러미는 타입을 담지 않는다. 미리 보기는 그 처리기를 `globalThis.pdfjsWorker` 에 두기만 하므로 이름 하나만 적는다.
 */
declare module "pdfjs-dist/build/pdf.worker.min.mjs"
{
    export const WorkerMessageHandler: object;
}
