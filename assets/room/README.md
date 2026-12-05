# 생각의 방 3D 에셋 (블렌더)

1. 블렌더에서 물건 하나씩 만듭니다. 크기는 1 = 1m (방은 가로·세로 10m, 높이 4m).
   바닥에 닿는 면이 원점(0,0,0)에 오게 두면 놓기 쉽습니다.
2. [File > Export > glTF 2.0]에서 형식을 **glTF Binary (.glb)** 로 고르고, 이 폴더에 저장합니다. (예: `chair.glb`)
   - 체크: Apply Modifiers, +Y Up. 텍스처는 1024px 이하 권장 (휴대폰에서도 가볍게).
   - 파일 하나당 2MB 이하를 목표로 합니다.
3. `room3d.js` 맨 위 `MODELS`에 한 줄 추가합니다.
   `{ url: "/assets/room/chair.glb", position: [-2.4, 0, -1.2], rotation: [0, 35, 0], scale: 1, replaces: "chair" }`
   - `replaces`에 임시 가구 이름(rug, chair, table, bookshelf, plant, lamp, window)을 쓰면 그 임시 모양은 숨겨집니다.
4. 단어 카드를 직접 만들고 싶으면, 물체 이름을 `concept_freedom`처럼 `concept_단어id`로 지으면 그 물체를 눌렀을 때 그 단어 보드가 열립니다.
