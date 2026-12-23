# 차량 3D 모델 넣기

이 폴더에 아래 이름으로 파일을 넣고 새로고침하면, 코드로 만든 차량 대신 사용해요.

- `model3.glb` — Model 3
- `modely.glb` — Model Y

크기와 바닥 높이는 자동으로 맞춰요. 차가 거꾸로 달리면 `src/render/carAssets.ts`의 `FLIP` 값을 `Math.PI`로 바꿔 주세요.

## 주의
- 저장소는 GitHub에 공개될 수 있으니, **재배포를 허용하는 라이선스**의 모델만 커밋하세요.
- CC BY 모델은 아래에 제작자와 링크를 적어야 해요. NC(비상업) 조건도 확인하세요.
- 차가 많으면 무거워질 수 있어요. 삼각형 수가 적은(5만 이하) 모델을 권장해요.

## 출처 표기
(모델을 추가하면 여기에 적어 주세요)
개발에 사용한 파일 (저장소에는 포함하지 않아요, Sketchfab Free Standard):
- Model 3: "Tesla Model 3 Performance (2024)" by geyges — https://sketchfab.com/3d-models/none-c123cf3df2e14561a80c9ef5d88e3076
- Model Y: "Tesla Model Y Performance (2025)" by geyges — https://sketchfab.com/3d-models/tesla-model-y-performance-2025-2750c52c74b34b3ca6738b56627eb8ca
