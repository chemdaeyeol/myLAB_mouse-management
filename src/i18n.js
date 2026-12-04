// 화면 언어 (한국어 기본 · 영어 · 중국어)
// tr("한국어 문장", { n: 3 }) → 현재 언어 문장. 사전에 없으면 한국어 그대로 표시
const LANG_KEY = "mc_lang";
const LANGS = ["ko", "en", "zh"];
let LANG = (() => {
  try { const v = localStorage.getItem(LANG_KEY); return LANGS.includes(v) ? v : "ko"; } catch { return "ko"; }
})();
export const getLang = () => LANG;
export const setLang = (v) => {
  LANG = LANGS.includes(v) ? v : "ko";
  try { localStorage.setItem(LANG_KEY, LANG); } catch { /* noop */ }
};
export const LOCALE = { ko: "ko-KR", en: "en-US", zh: "zh-CN" };

const WEEKDAY = { ko: "일월화수목금토".split(""), en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], zh: ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] };
export const weekdayShort = (i) => WEEKDAY[LANG][i];

// [한국어]: [English, 中文]
const DICT = {
  // 헤더 · 공통
  "편집": ["Edit", "编辑"],
  "편집 중": ["Editing", "编辑中"],
  "편집 모드": ["Edit mode", "编辑模式"],
  "관리자 비밀번호를 입력하세요.": ["Enter the admin password.", "请输入管理员密码。"],
  "비밀번호": ["Password", "密码"],
  "비밀번호가 올바르지 않아요.": ["Incorrect password.", "密码不正确。"],
  "확인": ["OK", "确定"],
  "취소": ["Cancel", "取消"],
  "저장": ["Save", "保存"],
  "닫기": ["Close", "关闭"],
  "추가": ["Add", "添加"],
  "삭제": ["Delete", "删除"],
  "수정": ["Edit", "编辑"],
  "만들기": ["Create", "创建"],
  "현재 시각": ["Current time", "当前时间"],
  "{n}명 접속": ["{n} online", "{n}人在线"],
  "연결 중": ["Connecting", "连接中"],
  "실시간 연결 중": ["Connecting live", "实时连接中"],
  "주간 현황": ["Weekly Status", "每周概况"],
  "{y}년 {w}주차 주간 현황": ["Week {w}, '{y} · Weekly Status", "{y}年第{w}周 每周概况"],
  "환경 변수가 필요해요": ["Environment variables are required", "需要环境变量"],
  "마우스 관리 현황 웹사이트 made by DY": ["Mouse colony status website made by DY", "小鼠管理现况网站 made by DY"],
  "저장 실패: ": ["Save failed: ", "保存失败："],
  "수정 실패: ": ["Update failed: ", "修改失败："],
  "삭제 실패: ": ["Delete failed: ", "删除失败："],

  // 탭 · 검색 · 케이지 목록
  "Mouse · 유전자형 · DOB 검색 (예: HM, IHC-x)": ["Search Mouse · genotype · DOB (e.g. HM, IHC-x)", "搜索 Mouse · 基因型 · DOB（例：HM, IHC-x）"],
  "케이지": ["Cages", "笼子"],
  "케이지 추가": ["Add cage", "添加笼子"],
  "새 케이지 추가": ["New cage", "新建笼子"],
  "케이지 이름을 입력하세요.": ["Enter a cage name.", "请输入笼子名称。"],
  "예: 15, GL7, IHC-14": ["e.g. 15, GL7, IHC-14", "例：15, GL7, IHC-14"],
  "불러오는 중…": ["Loading…", "加载中…"],
  "케이지가 없어요.": ["No cages.", "没有笼子。"],
  "‘{q}’ 검색 결과가 없어요": ["No results for ‘{q}’", "没有找到“{q}”"],
  "ex. HM, DOB 등을 검색하세요": ["Try searching HM, DOB, etc.", "可搜索 HM、DOB 等"],
  "검색 지우기": ["Clear search", "清除搜索"],
  "완료된 실험 {n}건": ["{n} completed experiments", "已完成实验 {n} 项"],
  "숨기기": ["Hide", "隐藏"],
  "보기": ["Show", "显示"],

  // 케이지 카드
  "드래그해서 케이지 순서 변경": ["Drag to reorder cages", "拖动以调整笼子顺序"],
  "비고 (CNT Cage 1 등)": ["Note (e.g. CNT Cage 1)", "备注（如 CNT Cage 1）"],
  "탭 (다른 탭으로 옮기기)": ["Tab (move to another tab)", "标签页（移动到其他标签页）"],
  "{g} 탭": ["{g} tab", "{g} 标签页"],
  "총": ["Total", "共"],
  "케이지 메모": ["Cage memo", "笼子备忘"],
  "케이지 메모 추가": ["Add cage memo", "添加笼子备忘"],
  "실험 상태 선택": ["Set experiment status", "选择实验状态"],
  "실험 상태": ["Experiment status", "实验状态"],
  "완료 취소": ["Undo complete", "取消完成"],
  "실험 완료로 표시": ["Mark experiment complete", "标记实验完成"],
  "케이지 수정": ["Edit cage", "编辑笼子"],
  "케이지 삭제": ["Delete cage", "删除笼子"],
  "케이지를 삭제할까요?": ["Delete this cage?", "要删除这个笼子吗？"],
  "{c} · 소속 mouse {n}마리가 함께 삭제됩니다.": ["{c} · its {n} mice will also be deleted.", "{c} · 其中的 {n} 只小鼠也会一并删除。"],
  "Mouse 추가": ["Add mouse", "添加小鼠"],
  "Mouse를 삭제할까요?": ["Delete this mouse?", "要删除这只小鼠吗？"],
  "이름 없음": ["No name", "无名称"],
  "투여": ["Dosing", "给药"],
  "케이지 전체": ["Whole cage", "整笼"],

  // 실험 상태 태그 · 케이지 종류
  "TAM 예정": ["TAM planned", "TAM 计划"],
  "DOX 예정": ["DOX planned", "DOX 计划"],
  "실험 대기": ["Awaiting experiment", "等待实验"],
  "기타": ["Other", "其他"],

  // 마우스 행 · 메모
  "클릭하면 단위 전환 (주 · 개월 · 년)": ["Click to switch units (week · month · year)", "点击切换单位（周 · 月 · 年）"],
  "Prep 완료 취소": ["Undo Prep done", "取消 Prep 完成"],
  "Prep 완료로 표시": ["Mark Prep done", "标记 Prep 完成"],
  "메모": ["Memo", "备忘"],
  "메모를 입력하세요": ["Enter a memo", "请输入备忘"],
  "메모가 없어요.": ["No memo.", "没有备忘。"],
  "무게": ["Weight", "体重"],
  "비고": ["Note", "备注"],
  "tdT HM로 교체필요 / IHC-14": ["Replace with tdT HM / IHC-14", "需更换为 tdT HM / IHC-14"],

  // 투여 상태
  "예정": ["Planned", "计划"],
  "진행중": ["Ongoing", "进行中"],
  "진행 중": ["Ongoing", "进行中"],
  "완료": ["Done", "完成"],
  "투여 중": ["Dosing", "给药中"],
  "휴식": ["Rest", "休息"],
  "다음": ["Next", "下次"],
  "시작 전": ["Not started", "未开始"],
  "모두 완료": ["All done", "全部完成"],
  "용량 미기재": ["Dose not entered", "未填写剂量"],
  "총 {x} ({p})": ["Total {x} ({p})", "共 {x}（{p}）"],
  "외 {n}": ["+{n} more", "等 {n} 个"],

  // 흐르는 알림 띠
  "● 오늘 투여": ["● Dosing today", "● 今日给药"],
  "○ 곧 시작": ["○ Starting soon", "○ 即将开始"],
  "오늘 투여 알림": ["Today's dosing alerts", "今日给药提醒"],
  "전체": ["All", "全部"],
  "{d}/{l}일": ["day {d}/{l}", "第{d}/{l}天"],
  "내일": ["tomorrow", "明天"],
  "{n}일 후": ["in {n} days", "{n}天后"],

  // 주간 현황
  "이번 주 기록이 없어요.": ["Nothing recorded this week.", "本周没有记录。"],
  "기록": ["Note", "记录"],
  "기록 입력": ["Enter a note", "输入记录"],
  "{k} 시작": ["{k} starts", "{k} 开始"],
  "{k} 종료": ["{k} ends", "{k} 结束"],
  "baby 3주 (DOB {d})": ["baby 3 weeks old (DOB {d})", "baby 满3周（DOB {d}）"],

  // baby 알림
  "Genotyping 확인 필요": ["Genotyping needed", "需要 Genotyping"],
  "3주가 지났는데 아직 baby로 표시된 마우스가 있어요": ["Some mice are over 3 weeks old but still marked as baby", "有小鼠已超过3周但仍标记为 baby"],
  "{n}주": ["{n} wk", "{n}周"],

  // 투여 스케줄
  "투여 스케줄": ["Treatment schedules", "给药计划"],
  "{n}개 · 해당하는 케이지에 배정": ["{n} · assign to cages", "{n} 个 · 分配到相应笼子"],
  "등록된 스케줄이 없어요.": ["No schedules yet.", "还没有计划。"],
  "새 스케줄": ["New schedule", "新建计划"],
  "새 투여 스케줄": ["New treatment schedule", "新建给药计划"],
  "스케줄 이름을 입력하세요.": ["Enter a schedule name.", "请输入计划名称。"],
  "예: DOX 0.15mg 3일 사이클": ["e.g. DOX 0.15mg 3-day cycle", "例：DOX 0.15mg 3天周期"],
  "스케줄 이름": ["Schedule name", "计划名称"],
  "배정된 케이지 없음": ["No cages assigned", "未分配笼子"],
  "이름 수정": ["Rename", "重命名"],
  "스케줄 삭제": ["Delete schedule", "删除计划"],
  "스케줄을 삭제할까요?": ["Delete this schedule?", "要删除这个计划吗？"],
  "{name} · Cycle {n}건이 함께 삭제됩니다.": ["{name} · its {n} cycles will also be deleted.", "{name} · 其中的 {n} 个 Cycle 也会一并删除。"],
  "등록된 Cycle이 없어요.": ["No cycles yet.", "还没有 Cycle。"],
  "Cycle 자동 생성": ["Auto-generate cycles", "自动生成 Cycle"],
  "직접 추가": ["Add manually", "手动添加"],
  "Cycle 추가": ["Add cycle", "添加 Cycle"],
  "적용 케이지": ["Assigned cages", "适用笼子"],
  "대상": ["Target", "对象"],
  "시작일": ["Start", "开始日期"],
  "반복": ["Repeat", "重复"],
  "농도": ["Dose", "浓度"],
  "이름 형식": ["Name format", "名称格式"],
  "일": ["d", "天"],
  "회": ["x", "次"],
  "미리보기 {n}개": ["Preview ({n})", "预览 {n} 个"],
  "생성 중…": ["Creating…", "生成中…"],
  "Cycle {n}개 생성": ["Create {n} cycles", "生成 {n} 个 Cycle"],

  // 대화 · 안내
  "참여자 대화": ["Chat", "聊天"],
  "아직 메시지가 없어요.": ["No messages yet.", "还没有消息。"],
  "메시지 입력": ["Type a message", "输入消息"],
  "익명": ["Anonymous", "匿名"],
  "이름을 입력하세요": ["Enter your name", "请输入姓名"],
  "채팅에 표시될 이름이에요.": ["This name will be shown in the chat.", "该名称会显示在聊天中。"],
  "예: 대열": ["e.g. Daeyeol", "例：Daeyeol"],
  "전송 실패: ": ["Send failed: ", "发送失败："],
  "마우스 관리 현황을 쉽게 볼 수 있어요": ["See the mouse colony status at a glance", "轻松查看小鼠管理现况"],
  "탭": ["Tabs", "标签页"],
  "현재 관리중인 Cage 탭을 볼 수 있어요": ["View the cage tabs currently managed", "查看当前管理的笼子标签页"],
  "검색": ["Search", "搜索"],
  "유전자형 · DOB 등을 검색할 수 있어요": ["Search by genotype, DOB, etc.", "可按基因型、DOB 等搜索"],
  "주령 배지": ["Age badge", "周龄标签"],
  "마우스 나이를 주 · 개월 · 년 단위로 자동 전환할 수 있어요": ["Switch mouse age between weeks · months · years", "可在周 · 月 · 年之间切换小鼠年龄单位"],
  "유전자형": ["Genotype", "基因型"],
  "각 마우스 칸에 커서를 올리면 팁이 표시돼요": ["Hover over a cell to see a tip", "将光标移到单元格上可查看提示"],
  "대화": ["Chat", "聊天"],
  "오른쪽 아래 톡 기능으로 소통이 가능해요": ["Use the chat button at the bottom right", "可通过右下角的聊天按钮交流"],
  "오늘 하루 보지 않기": ["Don't show again today", "今天不再显示"],
};

export function tr(ko, vars) {
  let s = ko;
  if (LANG !== "ko") {
    const row = DICT[ko];
    if (row) s = row[LANG === "en" ? 0 : 1];
  }
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
  return s;
}
