# AGENTS.md — 高考英语语法填空云端做题系统 · 交接与项目总览

> **最后更新时间**：2026-12-13 02:00 PST（America/Los_Angeles，UTC 2026-12-13T10:00Z）
> **当前状态**：🟢 **全功能已正式上线运行！Supabase 14 号独立 SQL 已运行并通过只读核验；已上线老师端布置测试「同学生已做题目：允许重复 / 不出现」平铺去重功能（提交 `9e75001`，GitHub Pages `built`，线上 SHA-256 核验通过），且已登记至上层总地图 `00-先读我-给接手AI.md`。**
> **给换电脑后新接手的 AI**：先读完本文件，即可直接向老师汇报项目进展、回答框架问题并继续迭代开发。请严格遵守第 2 节全部硬性产品规则与安全边界。

---

## 1. 一分钟快速定位（网址与路径）

| 入口 / 资产 | 地址 / 位置 |
|---|---|
| **GitHub 仓库（公开，账号 `Baiiugun`）** | https://github.com/Baiiugun/gaokao-grammar-cloze |
| **学生版公网网址（发给同学）** | https://baiiugun.github.io/gaokao-grammar-cloze/ |
| **老师登录版本公网网址** | https://baiiugun.github.io/gaokao-grammar-cloze/%E8%AF%AD%E6%B3%95%E5%A1%AB%E7%A9%BA%E4%BD%9C%E7%AD%94%E4%B8%8E%E5%B8%83%E7%BD%AE-%E8%80%81%E5%B8%88%E7%99%BB%E5%BD%95%E7%89%88%E6%9C%AC.html |
| **一键复制 14 号 SQL 页面（公网）** | https://baiiugun.github.io/gaokao-grammar-cloze/docs/%E5%90%AF%E7%94%A8%E6%95%B0%E6%8D%AE%E5%BA%93-%E7%BB%99%E8%80%81%E5%B8%88.html |
| **本地工作区（Google Drive 同步）** | `My Drive/Drive/Project/云端词汇做题系统/04-其他已发布网站/gaokao-grammar-cloze/` |
| **原始真题素材目录（只读源）** | `My Drive/Drive/Archive - lite/_Book-高中教辅-高考教辅/5-语法填空/` |
| **原始模拟卷素材目录（只读源）** | `My Drive/Drive/Archive - lite/_Book-高中教辅-高考教辅/8-模拟套题/Book-2026高考45套模拟试卷-英语(新高考)-拆分/` |
| **早期本地 Sample 留档（仅供回看）** | `5-语法填空/语法填空专题-sample.html` 与 `5-语法填空/语法填空云端系统-sample/` |

---

## 2. 老师明确确立的产品硬性规则（后续改动绝不可违背）

1. **绝对禁止下拉点选（`<select>`）**：
   - 学生版与老师版全站 **0 个 `<select>` 元素**。
   - 所有考点筛选必须采用 **「11 个一级大类 × 33 个二级细分考点」一次性平铺网格（桌面 3 行 × 4 列，其中 `01 动词` 占 2 列排成 2×4，共 12 格无空位）**；点击大类勾选框可整组全选/取消，也可精确勾选任意二级细分考点。
   - 题源、题量、排序、同学生已做题目去重开关、按学生筛选也全部采用平铺复选框/按钮/单选，绝不藏进下拉菜单。
2. **单点挖空 · 整篇还原完整语篇**：
   - 每张题卡只挖当前目标考点的 **1 个空**，同一篇文章其余 **9 个空自动用标准答案回填**，使学生读到的是完整连贯的真实语篇。
   - 默认按题库顺序出题，**不限制同一篇文章重复出现**（依次抽出多张独立卡片）。
3. **学生端第一步登记机制与双模式**：
   - **第一步**：学生打开通用链接后先输入姓名拼音缩写（如 `LXM`、`ZS2`）→ 地址栏自动变为 `#student=LXM` 形成专属链接并同步云端 → 老师在老师页立即可见并可复制该生专属链接或测试直达链接（`#student=LXM&assign=<uuid>`）。
   - **测试版**：做老师布置的抽查测试；输入时防抖 750ms 自动同步草稿（切后台/关闭页面也会 `keepalive` 补发）；交卷生成 `缩写+月日时分` 提交编号（如 `LXM12122330`，符合 `01-共用账号与云服务/手册与规则/命名规则.md`）。
   - **自我练习版（严格防剧透盲测）**：学生自主勾选考点并点击「开始自我练习」后，**整个选题矩阵面板必须彻底隐藏消失**，做题期间标题与题卡上**绝对不能出现任何一级或二级考点名称/标签**（避免看到“形容词变副词”直接填 `-ly`），交卷后再统一揭晓正误、考点归类与解析。
4. **高考标准严判大小写**：
   - 输入框已关闭 `spellcheck`、`autocapitalize`、`autocorrect`、`autocomplete`。
   - 严格区分句首与单词大小写：拼写正确但大小写有误直接**判错**，并在反馈区展示橙色专项提示「大小写失分」。兼容多答案（如 `that / which`、`integration / integrations`、`is driven / is being driven`）。
5. **命名与安全隔离硬规矩**：
   - 老师页面命名固定为 `语法填空作答与布置-老师登录版本.html`（不叫“老师后台”）。
   - **Supabase 严格隔离（最高优先级）**：本系统共用火山引擎 Supabase 实例（`https://br-cute-tahr-8eff7472.supabase.aidap-global.cn-beijing.volces.com`）与既有 `public.is_teacher()`，**只允许操作 `gf_` 前缀的表和函数**，绝不触碰查词、背词、不规则动词、MAP、DET 等任何其他项目的表、策略、函数或存储桶。
   - 前端只放公开 `anon` 密钥（`lib/config.js`），**绝不出现 `service_role` 密钥或老师密码**；所有 SQL 必须由老师本人在 Supabase Studio 运行；删除学生必须输入完整缩写二次确认且只删 `gf_` 表记录。

---

## 3. 【已完成】数据库启用与只读核验记录（备用留档）

> ✅ **已于 2026-12-13 00:11 PST 由老师本人在火山引擎 Supabase Studio 运行成功，并由 AI 完成线上只读接口核验。日常开发与使用无需再重复运行；仅在未来修改了 `sql/14-...sql` 时才需要重跑（脚本完全幂等）。**

### 已完成的核验结果（2026-12-13 00:12 PST）
- 老师运行返回：`gf grammar cloze database setup complete`；
- 未登录调用 `POST /rest/v1/rpc/gf_teacher_overview` → 返回 `401 (42501 permission denied)`（权限拦截正常，非 `404`）；
- 未登录直查 `GET /rest/v1/gf_students` / `gf_assignments` / `gf_attempts` → 全部返回 `401 (42501)`；
- 纯只读函数 `POST /rest/v1/rpc/gf_normalize_code({"p_raw":" lxm "})` → 返回 `200` `"LXM"`；
- `GET /rest/v1/`（`anon` OpenAPI）仅暴露 6 个预期匿名 RPC（`gf_normalize_code` 与 5 个 `gf_student_*`），3 张表与老师接口均未暴露；全程零测试数据写入。

### 备用重跑步骤（仅在未来升级 SQL 时参考）
1. 打开一键复制页面（任选其一）：
   - **公网直达**：https://baiiugun.github.io/gaokao-grammar-cloze/docs/%E5%90%AF%E7%94%A8%E6%95%B0%E6%8D%AE%E5%BA%93-%E7%BB%99%E8%80%81%E5%B8%88.html
   - **本地文件**：`docs/启用数据库-给老师.html`（或直接打开 `sql/14-高考语法填空-学生作答与老师布置.sql` 复制全文）
2. 点击页面右上角 **「一键复制全部 14 号 SQL」** → 登录火山引擎 **Supabase Studio → SQL Editor → New query** → 粘贴 → **Run** → 看到 `gf grammar cloze database setup complete`。

---

## 4. 系统架构与文件清单

纯静态前端（GitHub Pages 托管，无需构建工具、零第三方前端依赖，经典 `<script>` 加载兼容新旧浏览器与微信内置浏览器）+ Supabase PostgREST RPC 后端。

```text
gaokao-grammar-cloze/
├── AGENTS.md                                   # 本交接与架构总览（给换电脑后的 AI 与老师）
├── README.md                                   # 仓库说明与公网地址
├── .nojekyll / .gitignore                      # 禁用 Jekyll，直出所有中文文件名
├── index.html                                  # 学生版主页面（登记缩写 + 测试版 + 盲测自练版）
├── 语法填空作答与布置-老师登录版本.html             # 老师版主页面（状态解析 + 布置测试 + 870题备课直查）
├── assets/
│   └── app.css                                 # 纸墨护眼 + 墨松绿学术风 UI（布局与 Sample 一致）
├── data/
│   └── bank.js                                 # 全量 87 套短文 / 870 题 + 11×33 考点矩阵 + 单点挖空/严判/excludeItemIds 去重引擎
├── lib/
│   ├── config.js                               # 仅含既有公开 SUPABASE_URL 与 ANON_KEY
│   ├── cloud.js                                # Supabase REST / Auth / JWT 自动续期 / 全部 gf_* RPC 封装
│   ├── student.js                              # 学生端状态机（#student= 链接、750ms 防抖草稿同步、盲测切屏、交卷）
│   └── teacher.js                              # 老师端工作台（20秒自动刷新、逐题原答与纯讲义投屏、布置测试含同学生已做题去重、分页查题库）
├── sql/
│   └── 14-高考语法填空-学生作答与老师布置.sql      # 独立 gf_ 建表 + RLS + 9 个安全 RPC（幂等、绝不动其他表）
├── docs/
│   └── 启用数据库-给老师.html                    # 内嵌完整 14 号 SQL 的一键复制启用页
└── tests/
    └── database.test.mjs                       # PGlite 内存 PostgreSQL 自动化隔离与权限测试（11 项全通过）
```

### 数据库结构（严格 `gf_` 隔离）
| 对象名 | 作用 | 权限控制 |
|---|---|---|
| `public.gf_students` | 学生姓名缩写名册、注册与最近活动时间 | RLS 开启；禁止匿名直查；老师只读；经安全函数写 |
| `public.gf_assignments` | 老师布置的测试（标题、`target_codes` 数组、`item_ids` 题目清单） | 同上；支持 `['ALL']` 全班或指定多名学生缩写 |
| `public.gf_attempts` | 学生作答草稿与交卷记录（`mode`: `test`/`practice`，`answers` jsonb，得分与提交编号） | 同上；`test` 模式按 `(student_id, assignment_id)` 唯一防重复 |
| `gf_student_enter` / `gf_student_start_test` / `gf_student_start_practice` / `gf_student_save_draft` / `gf_student_submit_attempt` | 学生端 5 个 `security definer` RPC | 授权 `anon, authenticated`；严格按 `p_code` 隔离，禁止读写他人记录，交卷后草稿锁定 |
| `gf_teacher_overview` / `gf_teacher_create_assignment` / `gf_teacher_delete_assignment` / `gf_teacher_delete_student` | 老师端 4 个 `security definer` RPC | 仅授权 `authenticated`，内部强校验 `auth.uid() is not null and public.is_teacher()` |

---

## 5. 题库盘点与数据清洗记录（87 套 / 870 题）

- **高考真题（42 套 / 420 题，2014–2026）**：
  - 2014–2024 共 36 套（360 题）：来自 `5-语法填空/20*-语法填空.txt`，与 `高考英语 - 全国卷 - 2014-2024 -语法填空-分类考点-打印版.xlsx`、`解析.xlsx` 逐题对齐。
  - 2024 九省联考、2025 八省联考、2025 新课标Ⅰ/Ⅱ、2026 新课标Ⅰ/Ⅱ（6 套 / 60 题）：已完成 11 大类 × 33 二级考点标注与逐题中文解析。
  - **已修复的原始素材脏数据**：清理 5 套真题尾部混入的「第四部分 写作 / 短文改错 / 完形表格」文本；修复 `2014全国Ⅰ卷 #70` `(patient)`→`(patience)`、`2019全国Ⅲ卷 #41` 去掉误留提示 `(so/very)`、`2021新高考Ⅰ卷 #58` `(undoubtedly)`→`(undoubted)`；清理 `2024新课标Ⅰ卷` 全角空格与 OCR 问号；将 `*Title*` 转为 `<em>Title</em>`。
- **金考卷 2026 模拟卷（45 套 / 450 题）**：
  - 来自 `金考卷2026模拟卷-语法填空合集.txt` 与 `答案.txt`；全部 450 题完成 11 大类 × 33 二级考点标注与逐题解析。
  - **已修复的原始素材细节**：修复第 15 套南宁 `#56 (reminder)`→`(remind)`、`#62 (built)`→`(build)`；自动展开可选括号答案 `integration(s)`、`is (being) driven`、`(had) increased` 为多标准答案数组。
- **二级考点覆盖度**：**33 / 33 个二级细分考点全部有实题覆盖**（无空项）。

---

## 6. 已完成工作与验证清单（2026-12-12 ~ 2026-12-13）

| 阶段 | 状态 | 验证证据 |
|---|---|---|
| 需求规划与白底黑字单页 Sample | ✅ 完成 | `5-语法填空/语法填空专题-sample.html`（50 题验证通过） |
| 本地双端联动 Sample（学生版 + 老师版） | ✅ 完成 | `5-语法填空/语法填空云端系统-sample/`（端到端模拟全通过） |
| 全量 87 套 / 870 题清洗、补标与 `data/bank.js` 构建 | ✅ 完成 | 870/870 逐题渲染验证通过（每题精确 1 个 `target-blank`、0 残留占位符、33/33 考点全覆盖） |
| 独立 14 号 `gf_` SQL 与 PGlite 数据库实测 | ✅ 完成 | `node tests/database.test.mjs` **11/11 全通过**（幂等、无关表零影响、RLS/权限拦截、完整作答与删除确认） |
| UI 精修、安全扫描与新建 GitHub 仓库部署 | ✅ 完成 | `Baiiugun/gaokao-grammar-cloze` 提交 `31a70b1`；0 `<select>`、0 密钥泄露；GitHub Pages `built`；全部 9 线上文件 HTTP 200 & SHA-256 一致 |
| **老师本人在 Supabase Studio 运行 14 号 SQL** | ✅ 完成（2026-12-13） | 返回 `gf grammar cloze database setup complete`；只读核验确认 `gf_teacher_overview` 与 3 张 `gf_` 表匿名返回 `401 (42501)`，`gf_normalize_code` 返回 `200`，仅暴露 6 个预期匿名 RPC |
| **老师端布置测试支持「同学生已做题目：允许重复 / 不出现」** | ✅ 已上线（2026-12-13） | 提交 `9e75001` 已推送并完成 GitHub Pages 构建（`built`，UTC `2026-12-13T09:18:44Z`）；线上 5 文件 HTTP 200 & SHA-256 一致；JavaScriptCore 11/11 集成测试通过；0 `<select>`、零 SQL 变更 |
| **交接文档与上层总地图同步** | ✅ 完成（2026-12-13） | 已同步 `5-语法填空/00-高考语法填空云端系统-交接说明(先读我).md`、本 `AGENTS.md`、`README.md` 及上层 `云端词汇做题系统/00-先读我-给接手AI.md` |

### 6.1 操作记录与变更留痕

- **2026-12-13 00:08–00:13 PST（UTC 08:08–08:13）｜执行者：老师 + Antigravity**
  - **用户要求**：读取交接说明确认 SQL 需要填入的内容；随后在 Supabase Studio 运行 14 号 SQL 并回传结果截图。
  - **AI 响应与核验**：核对本地 `sql/14-高考语法填空-学生作答与老师布置.sql` 与 `docs/启用数据库-给老师.html` 完全一致（21,336 字符、无占位符需手填）；老师运行返回 `gf grammar cloze database setup complete` 后，AI 用 `anon` 密钥完成纯只读核验（`gf_teacher_overview` 与 3 张表均 `401/42501`、`gf_normalize_code` `200`、OpenAPI 仅暴露 6 个匿名 RPC、零写入）。
  - **状态**：✅ 云端数据库已正式启用。
- **2026-12-13 01:09–01:19 PST（UTC 09:09–09:19）｜执行者：Antigravity（老师授权推送）**
  - **用户要求**：增加功能——同一个同学做过的题目，在老师布置测试时可选择「重复出现」还是「不出现」；随后批准提交并推送到 GitHub Pages 上线。
  - **设计决策与原因**：`gf_teacher_overview()` 已返回全量学生、测试与最近 2,000 条作答记录，纯前端即可实现且无需动 SQL；严格遵守零下拉规则，新增「6. 同学生已做题目」平铺单选（允许重复出现 / 不出现）与条件复选框（同时排除已布置未开始的测试题，避免连布两套撞题）；废弃的 0 作答自练不误排；多生选定时取并集去重；11×33 考点矩阵同步显示剩余未做新题数，学生名旁显示 `（已做 N 题）`。
  - **改动文件与提交**：`data/bank.js`、`lib/teacher.js`、`语法填空作答与布置-老师登录版本.html`、`assets/app.css`、`AGENTS.md` → 提交 `9e75001`（推送至 `Baiiugun/gaokao-grammar-cloze` `main`）。
  - **验证结果**：JavaScriptCore 5 文件解析通过、0 `<select>`、72 个老师页 DOM ID 匹配、11/11 集成测试全通过；GitHub Pages 构建 `built`（UTC `2026-12-13T09:18:44Z`），线上 5 核心文件 HTTP 200 & SHA-256 逐字节一致。
  - **状态**：✅ 已上线并核验通过。
- **2026-12-13 02:00 PST（UTC 10:00）｜执行者：Antigravity**
  - **用户要求**：更新文件夹中所有项目文档，方便回家换电脑后直接接着干。
  - **改动文件**：`5-语法填空/00-高考语法填空云端系统-交接说明(先读我).md`、`gaokao-grammar-cloze/AGENTS.md`、`gaokao-grammar-cloze/README.md`、`云端词汇做题系统/00-先读我-给接手AI.md`（补登系统网址与进度）。
  - **状态**：✅ 本地 Google Drive 全部文档已同步最新状态（注：本次仅更新文档，线上代码 `9e75001` 未变动）。

---

## 7. 换电脑后继续开发 / 维护指南

1. **拉取最新代码**：
   - 若 Google Drive 已同步，直接进入 `My Drive/Drive/Project/云端词汇做题系统/04-其他已发布网站/gaokao-grammar-cloze/` 并先 `git status`（注意 Google Drive 中 `.git` 偶有同步延迟，提交前先看 `git status`）。
   - 或直接从 GitHub 克隆：`git clone https://github.com/Baiiugun/gaokao-grammar-cloze.git`。
2. **推送前须知**：
   - 推送前先征得老师同意；确认 `gh auth status` 为 `Baiiugun` 账号。
   - 新电脑若 `git push` 提示输密码，可在单条命令中使用 `GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' push origin main`（或运行一次 `gh auth setup-git`）。
   - 若修改了 `sql/14-...sql`，需同步更新 `docs/启用数据库-给老师.html` 并运行 `node tests/database.test.mjs`。
3. **后续常见扩展方向（等老师提出后再做）**：
   - 老师给学生某道错题手动改判或加文字评语；
   - 导出某次测试的全班 CSV 成绩表；
   - 继续追加新的模拟卷或 2027 真题到 `data/bank.js`；
   - 学生端「自我练习版」复用 `GFData.pickItems({ excludeItemIds })` 增加「跳过已做题」平铺开关；
   - ~~将本系统网址补充进上层总地图 `云端词汇做题系统/00-先读我-给接手AI.md` 第 1 节与第 7 节~~（✅ 已于 2026-12-13 完成）。
