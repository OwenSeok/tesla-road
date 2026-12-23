# 401 비교 모드

- `engine.ts`: 사람 운전과 V2V 협력을 비교하는 시뮬레이션 (한 방향 3차로로 단순화)
- `results.json`, `why.json`: `npm run bench401`, `npm run why401`로 다시 만드는 결과
- `map.json`: 실제 지도. 원본을 `node scripts/build-map401.mjs <폴더>`로 줄인 것

## 지도 데이터

© OpenStreetMap contributors. [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/)로 제공되며,
이를 가공한 `map.json`도 같은 라이선스를 따른다. 2026-12-23에 Overpass API로 받았다
(위도 43.640~43.785, 경도 -79.640~-79.370: 고속도로와 진출입로, 간선도로, 공원·물·활주로).

나들목 사이 거리는 thekingshighway.ca의 거리표를 쓰고, 지도에서는 실제 교차 위치에 맞춰 그린다.
