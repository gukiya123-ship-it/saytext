# SayText · 읽어주는 앱

텍스트·문서·사진을 읽어주고, 음성 파일로 저장하고, 말한 내용을 글로 받아 적는 PWA.

- 앱: **https://gukiya123-ship-it.github.io/saytext/**
- 설치: 안드로이드 Chrome에서 위 주소를 열고 메뉴 → **홈 화면에 추가**

## 기능

**읽기 (TTS)**
- 텍스트 직접 입력·붙여넣기, 자주 쓰는 문구 저장 후 원탭 재생 (AAC)
- Web Speech API 기반 음성 선택 + 한국어/영어/일본어/중국어 자동 감지
- 속도 0.5x~2.5x, 높낮이 조절, 재생/일시정지, 이전·다음 문장
- 포커스 리딩 뷰(현재 문장만 밝게), 단어 하이라이트, 자동 스크롤
- 취침 타이머 5/15/30/60분

**가져오기**
- PDF (PDF.js) — 글자 없는 스캔 페이지는 자동 감지해 OCR
- DOCX (Mammoth.js), EPUB (JSZip, 장 이동), TXT/MD
- 사진·카메라 OCR (Tesseract.js kor+eng) — 순서 바꾸기, 텍스트 수정
- 웹페이지 본문 추출 (r.jina.ai 리더, 실패 시 HTML 파서)

**오디오 저장**
- 서버 음성(CheaperInference `/v1/audio/speech`)으로 MP3/WAV 파일 생성·다운로드
- 브라우저에서 직접 호출이 CORS로 막히면 공개 중계(freeproxy.dev, corsproxy.net 등)를 순서대로 시도
- 한 문장만 / 글 전체 선택 가능, 분량·요청 수를 먼저 보여주고 확인 후 실행

**받아쓰기 (STT)**
- SpeechRecognition 실시간 받아쓰기, 저장·바로 읽기·TXT 내보내기

**보관함**
- IndexedDB에 저장, 검색·종류 필터·즐겨찾기·마지막 읽던 문장 이어읽기

## 구조

| 파일 | 역할 |
| --- | --- |
| `index.html` | 화면 뼈대 (하단 5탭) |
| `styles.css` | 다크/라이트 테마, 모바일 UI |
| `app.js` | 읽기 엔진·문서 파서·OCR·STT·음성 저장 |
| `sw.js` | 앱 껍데기만 캐시, 외부 CDN/API는 캐시하지 않음 |
| `manifest.webmanifest` | PWA 설정 (`id: /saytext/`, standalone) |
| `icon-*.png` | 앱 아이콘 (Pillow로 생성) |

## 참고

- 음성 읽기는 기기 TTS 엔진을 쓰므로 인터넷 없이도 동작합니다.
- PDF/DOCX/EPUB/OCR은 jsDelivr CDN에서 라이브러리를 그때그때 불러옵니다.
- 음성 파일 저장만 서버 음성을 쓰며, API 키·중계 주소는 설정 → 고급 설정에서 바꿀 수 있습니다.
- 저장한 글은 기기(IndexedDB)에만 남고 서버로 올라가지 않습니다.
