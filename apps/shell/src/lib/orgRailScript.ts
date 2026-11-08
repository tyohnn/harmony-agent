/**
 * 첫 그림 전에 조직 레일을 숨길지 정하는 짧은 스크립트. 루트 레이아웃이 `<head>` 에 싣는다.
 *
 * ⚠ 키는 `(app)/_components/orgRailToggle.ts` 와 같다. 저장소가 막히면 아무것도 하지 않아 레일이 보인다.
 */
export const ORG_RAIL_SCRIPT = "try{if(localStorage.getItem(\"os-playground:org-rail\")===\"hidden\")document.documentElement.dataset.orgRail=\"hidden\"}catch(e){}";
