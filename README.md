# QuizPop

교사가 방을 열고 문항을 진행하면 학생이 6자리 방 PIN으로 참여하는 실시간 퀴즈입니다. React, TypeScript, Vite, Tailwind CSS, React Router와 Supabase를 사용합니다.

## Supabase 설정

새 Supabase 프로젝트 기준입니다. 관리자 SQL은 SQL Editor에서만 실행합니다.

1. **SQL Editor**에서 [001_init.sql](supabase/migrations/001_init.sql)을 한 번 실행합니다. 테이블 6개, RLS, RPC, 신규 계정 프로필 트리거와 Realtime 구독 대상이 생성됩니다. **Database → Publications → supabase_realtime**에서 `game_rooms`, `room_players` 두 테이블을 확인합니다.
2. **Authentication**에서 Email 로그인과 **Allow anonymous sign-ins**를 켭니다. 익명 계정 생성이 허용되도록 신규 가입 설정을 확인합니다. 일반 이메일 가입의 확인 절차는 켜 두고, 아래에서 직접 만드는 계정만 **Auto Confirm User**로 등록합니다. Data API에서 `public` 스키마를 사용할 수 있어야 합니다.
3. **Authentication → Users → Add user → Create new user**에서 교사 이메일과 강한 비밀번호로 계정을 생성합니다. 해당 계정의 UID를 [classroom.sql](supabase/examples/classroom.sql)의 `teacher_uid`에 넣고 SQL Editor에서 한 번 실행합니다. 교사 권한과 예제 퀴즈 3문항이 등록됩니다. 반복 실행하면 예제 세트가 추가됩니다.
4. 학번 로그인을 사용한다면 학생 계정도 **Create new user**에서 미리 등록합니다. 학번은 영문·숫자 1~16자로, 영문은 소문자로 등록합니다. 이메일은 `{학번}@student.local`, Auth 비밀번호는 `QuizPop-{개인 PIN 4자리}`입니다. 예를 들어 학번 01234, PIN 0042라면 이메일은 `01234@student.local`, 비밀번호는 `QuizPop-0042`입니다. 학생 화면에는 학번과 숫자 4자리만 입력합니다. 실제 메일을 받을 수 없으므로 인증 완료 상태로 생성하고 PIN 재설정은 관리자가 담당합니다. 빠른 입장은 사전 등록이 필요 없습니다.
5. **Connect** 또는 **Project Settings → API Keys**에서 프로젝트 URL과 브라우저용 publishable 키 또는 기존 anon 키를 복사합니다. 아래 두 환경변수에 지정합니다. `service_role`이나 secret 키는 프런트엔드에 넣지 않습니다.

## 로컬 실행과 배포

Node.js 22.12 이상과 npm을 사용합니다. 저장소 루트에서 실행합니다.

```sh
npm ci
cp .env.example .env
# .env에 VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY 입력
npm run dev
```

환경변수 변경 후 개발 서버를 재시작하세요. 값이 없어도 첫 화면과 빌드는 열리지만 인증과 방 참여에는 실제 프로젝트가 필요합니다.

- `npm run build`로 TypeScript 검사와 프로덕션 빌드를 실행합니다. `npm run preview`로 빌드 결과를 확인합니다.
- Vercel에 저장소를 연결하고 Vite 프리셋, 빌드 명령 `npm run build`, 출력 경로 `dist`를 사용합니다. 위 두 변수를 배포 환경에 추가한 뒤 빌드합니다. 값이 바뀌면 다시 배포합니다. `vercel.json`이 직접 접근과 새로고침 시 SPA 라우팅을 처리합니다.

## 수업 전 확인

1. 교사용 브라우저에서 `/` → **교사 로그인** → `/teacher`로 이동해 예제 세트를 선택하고 방을 엽니다. 새 문항은 Supabase에서 등록합니다. `position`과 `correct_index`는 0부터 시작하고, 문항 위치는 빈 번호 없이 지정합니다. 보기는 2~4개, 제한 시간은 5~300초입니다.
2. 학생은 **별도 브라우저 프로필**에서 닉네임으로 빠른 입장하거나 학번과 개인 PIN으로 로그인합니다. 두 방식 모두 교사가 공유한 방 PIN 6자리를 입력합니다. `/play/:pin` 직접 접속 시 미참여자는 PIN이 채워진 입장 화면으로 갑니다. 학번 계정에는 학번을 노출하지 않는 자동 닉네임이 부여됩니다.
3. 교사가 시작하고 학생이 보기를 선택하면 즉시 제출됩니다. 교사가 다음 문항으로 넘기거나 종료합니다. 동일 계정으로 다시 입장하면 원래 닉네임과 점수가 유지됩니다. 익명 계정은 로그아웃하면 복구할 수 없습니다. 공용 기기에서는 수업 후 로그아웃합니다.
4. 선택적으로 테스트 프로젝트 SQL Editor에서 [quiz.sql](supabase/tests/quiz.sql) 전체를 실행해 권한, 채점, 중복 및 만료 처리를 검증합니다. 테스트 데이터는 마지막에 롤백됩니다. 실제 Auth와 Realtime 동작은 위의 브라우저 두 개로 확인합니다.

## 권한과 채점

- 신규 계정은 모두 학생입니다. 관리자만 프로필 역할을 바꿀 수 있습니다. 교사는 본인 퀴즈와 방만 관리합니다. 학생은 `questions`의 행을 읽을 수 없으며 `get_active_question`으로 참여 중인 방의 제한 시간 내 현재 문항만 받습니다.
- `submit_answer`는 DB 시각으로 경과 시간을 계산합니다. 정답은 기본 1,000점에 남은 시간 비율에 따른 최대 500점과 직전 연속 정답 1개당 100점(최대 500점)을 더합니다. 오답은 0점이며 건너뛴 문제도 다음 채점 시 연속 기록을 끊습니다. 동일 방·문항·사용자의 제출은 한 번만 허용합니다.
- `QuizPop-`은 Supabase 비밀번호 길이 요건을 맞추는 공개 접두사입니다. PIN은 1만 가지뿐이므로 고위험 평가용 인증에 적합하지 않습니다. 수업 전 **Authentication → Rate Limits**에서 학교의 공용 IP로 동시 로그인할 인원과 로그인 시도 제한을 확인하세요. 익명 방식은 한 사람이 여러 계정을 만드는 것을 막지 못합니다.
