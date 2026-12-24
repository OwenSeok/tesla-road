# 401 비교 모드

- `engine.ts`: 사람 운전과 V2V 협력을 비교하는 시뮬레이션 (동쪽 방향. 도로 구조는 `road.ts`)
- `results.json`, `why.json`: `npm run bench401`, `npm run why401`로 다시 만드는 결과
- `map.json`: 실제 지도. 원본을 `node scripts/build-map401.mjs <폴더>`로 줄인 것

## 지도 데이터

© OpenStreetMap contributors. [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/)로 제공되며,
이를 가공한 `map.json`도 같은 라이선스를 따른다. 2026-12-23에 Overpass API로 받았다
(위도 43.640~43.785, 경도 -79.640~-79.370: 고속도로와 진출입로, 간선도로, 공원·물·활주로).

`road.ts`의 차로 수, 갈림길 위치, 진입로 길이(`RAMPS`)는 같은 지도 자료를 보고 옮긴 것이다. 나들목별 교통량과 급행을 고르는 비율은 가정값이다.
`public/sim401/*.json`은 화면을 바로 열기 위한 출발 상태로, 엔진이나 도로를 바꾸면 `npm run warm401`로 다시 만든다.
