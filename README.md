# 동국 전공게임 · 친구와 만나기

정각원에 함께 입장하면 법당과 연화마루에서 친구의 캐릭터를 보고 대화할 수 있습니다. 명진관에서는 같은 층에 있는 방문자끼리 만납니다. 타이쿤 진행 상황과 수계법회 일정은 각자의 게임에서 관리합니다.

## GitHub 저장소에 올리기

1. 다운로드한 ZIP을 풉니다. `index.html`, `server.cjs`, `multiplayer.json`, `render.yaml` 등이 같은 폴더에 보입니다.
2. 아래 업로드 화면에서 **압축을 푼 파일 전체**를 선택하고 **Commit changes**로 `main`에 반영합니다. 기존 `index.html`도 이 버전으로 업데이트됩니다. [guk06088-glitch/dongguk 파일 업로드](https://github.com/guk06088-glitch/dongguk/upload/main)

## 멀티플레이 서버 켜기

1. 아래 버튼에서 Render에 로그인하고 GitHub 저장소 접근을 연결합니다. `guk06088-glitch/dongguk`과 `main`이 선택되었는지 확인한 뒤 Blueprint를 배포합니다. 저장소의 `render.yaml`이 Node.js 웹 서비스 하나를 설정합니다. [이 저장소를 Render에 배포](https://render.com/deploy?repo=https://github.com/guk06088-glitch/dongguk)
2. Render 대시보드에서 웹 서비스 상태가 **Live**가 되면 서비스의 공개 HTTPS 주소를 복사합니다. 이 주소를 열면 게임과 멀티플레이를 바로 이용할 수 있습니다. 무료 서비스가 휴면 상태였다면 처음 입장할 때 서버가 깨어날 시간이 필요할 수 있습니다.
3. 다른 Node.js 호스팅을 사용할 경우 시작 명령은 `node server.cjs`입니다. 정적 웹사이트 대신 **Web Service**를 선택하세요. 서버는 호스팅이 제공하는 `PORT`를 사용하고, 위치·방석·채팅을 메모리에서 함께 관리하므로 한 인스턴스로 실행합니다.

## github.io 주소로 친구 초대하기

1. 아래 설정 화면에서 **Build and deployment → Source → Deploy from a branch**를 선택하고 **main / (root)**를 저장합니다. 이미 이 설정이면 다음 단계로 넘어갑니다. [저장소 Pages 설정](https://github.com/guk06088-glitch/dongguk/settings/pages)
2. 아래 파일에서 이미 입력된 `pagesUrl`은 두고, **`serverUrl`의 빈 따옴표 안에 Render에서 복사한 HTTPS 주소**를 붙여 넣습니다. 서비스 기본 주소까지만 입력한 뒤 `main`에 커밋합니다. [multiplayer.json 편집](https://github.com/guk06088-glitch/dongguk/edit/main/multiplayer.json)
3. GitHub Pages 배포와 Render의 자동 재배포가 끝나면 게임 주소를 열어 새로고침합니다. [동국 전공게임](https://guk06088-glitch.github.io/dongguk/)
4. **친구와 만나기 → 정각원 또는 명진관 → 초대 링크 복사**로 친구에게 주소를 보냅니다. 두 사람이 같은 공간에 들어가면 채팅창에 **접속 2명**이 표시됩니다. 각자 움직이고 인사말을 보내 서로에게 보이는지 확인할 수 있습니다.

Pages에서 혼자 탐방 중으로 표시되면 같은 주소의 `multiplayer.json`에 실제 서버 주소가 들어갔는지 확인하세요. 서버 주소 끝에 `/healthz`를 붙였을 때 JSON 응답이 오면 서버가 실행 중입니다. Pages 주소나 도메인을 변경하면 `pagesUrl`도 함께 바꾸고 Node 서버를 다시 배포하세요.

## 같은 와이파이에서 사용하기

Node.js 18 이상이 설치된 컴퓨터에서 압축을 푼 폴더를 열고 `node server.cjs`를 실행합니다. 터미널에 표시된 와이파이 주소로 같은 네트워크의 다른 기기에서 접속할 수 있습니다. 이 방식은 GitHub와 Render를 설정하기 전에도 이용할 수 있습니다.
