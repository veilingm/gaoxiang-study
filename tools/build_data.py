# -*- coding: utf-8 -*-
"""Build embedded JS data files for the Gaoxiang study plan & check-in website."""
import os, re, json, datetime, sys

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = r'D:\VibeCoding\Claude\软考高项-信息系统项目管理师'
NOTES_DIR = os.path.join(SRC, '04_笔记与思维导图', '第4版24章笔记与记忆口诀')
IMG_PREFIX_OLD = '../../07_开源资源索引/离线刷题备考站/assets/'

def clean_md(txt):
    txt = txt.replace(IMG_PREFIX_OLD, 'assets/')
    # also remove trailing source artifacts if any
    return txt.strip()

# ---------- 1. Notes ----------
notes = []
ch_map = {}
files = sorted([f for f in os.listdir(NOTES_DIR) if f.startswith('ch') and f.endswith('.md')])
for f in files:
    raw = open(os.path.join(NOTES_DIR, f), encoding='utf-8').read()
    cid = f[:4]
    lines = raw.splitlines()
    h1 = lines[0].lstrip('#').strip() if lines and lines[0].startswith('# ') else cid
    # find quiz section start
    qidx = None
    for i, l in enumerate(lines):
        if l.startswith('## ') and '自测' in l:
            qidx = i
            break
    content_lines = lines[:qidx] if qidx is not None else lines
    quiz_md = '\n'.join(lines[qidx:]) if qidx is not None else ''
    content_md = clean_md('\n'.join(content_lines))
    # remove duplicate top-level H1 (reader header already renders title)
    content_md = re.sub(r'^#\s+[^\n]+\n+', '', content_md, count=1)
    quiz_md = clean_md(quiz_md)

    # extract h2 sections from content
    sections = []
    cur_title = None
    cur_buf = []
    for l in content_lines:
        if l.startswith('## '):
            if cur_title is not None:
                sections.append({'title': cur_title, 'md': clean_md('\n'.join(cur_buf))})
            cur_title = l[3:].strip()
            cur_buf = [l]
        elif cur_title is not None:
            cur_buf.append(l)
    if cur_title is not None:
        sections.append({'title': cur_title, 'md': clean_md('\n'.join(cur_buf))})

    quiz_count = len(re.findall(r'^\*\*\d+\.', quiz_md, flags=re.M))
    no = h1.split(' ')[0] if ' ' in h1 else h1
    title = h1[len(no):].strip() if h1.startswith(no) else h1
    item = {
        'id': cid, 'no': no, 'title': title, 'fullTitle': h1,
        'sections': [{'title': s['title']} for s in sections],
        'contentMd': content_md, 'quizMd': quiz_md, 'quizCount': quiz_count,
    }
    notes.append(item)
    ch_map[cid] = item

# ---------- 2. Docs ----------
doc_specs = [
    ('itto49', '第4版49过程速记表', '背诵速记', '五大过程组×十大知识领域归属矩阵、ITTO通用规律与十大管理标志项', os.path.join(SRC, '06_计算题与ITTO速记', '第4版49过程速记表（5过程组×10知识领域）.md')),
    ('formula', '计算题公式与解题模板', '计算必背', '挣值EVM、网络图六时标与赶工、三点估算概率、FPIF合同计算、EMV、运筹学', os.path.join(SRC, '06_计算题与ITTO速记', '计算题公式与解题模板.md')),
    ('case', '案例分析答题模板与找茬金句', '案例必备', '变更8步流程、十大管理找茬雷区、招投标与政府采购法定时限数字', os.path.join(SRC, '08_案例分析专题', '案例分析答题模板与找茬金句.md')),
    ('essay', '论文写作模板与十大管理框架', '论文框架', '机考论文骨架、万能项目背景五要素、十大管理论点菜单与实例', os.path.join(SRC, '05_论文备考', '论文写作模板与十大管理框架.md')),
    ('essayTrend', '近年论文真题趋势(2021-2026)', '论文考情', '2021-2026真实回忆题目、绩效域与数据/AI新考法趋势与备考启示', os.path.join(SRC, '05_论文备考', '近年论文真题趋势（2021-2026）与备考启示.md')),
    ('policy', '考试政策与报名指南(2027版)', '报考必读', '一年一考政策、机考时长与输入法规则、报名流程、合格线45分说明', os.path.join(SRC, '01_考试政策与报名', '考试政策与报名指南（2027备考版）.md')),
    ('bookGuide', '教材版本说明与24章权重', '选书指南', '第4版ISBN书号、24章优先级星级表、第3版旧资料避坑清单', os.path.join(SRC, '02_考纲与教材', '教材版本说明与24章复习权重.md')),
]
docs = []
for key, title, tag, desc, path in doc_specs:
    docs.append({'key': key, 'title': title, 'tag': tag, 'desc': desc, 'md': re.sub(r'^#\s+[^\n]+\n+', '', clean_md(open(path, encoding='utf-8').read()), count=1)})

# ---------- 3. Daily Plan Builder ----------
PHASES = [
    {'id': 'warmup', 'name': '预热准备', 'color': '#8b5cf6', 'desc': '备好正版教材、摸清机考规则、熟悉49过程框架'},
    {'id': 'base', 'name': '基础框架期', 'color': '#10b981', 'desc': '过完24章一轮，吃透十大管理与49个过程位置'},
    {'id': 'boost', 'name': '真题与计算强化期', 'color': '#3b82f6', 'desc': '完成报名、突破运筹/法规与案例计算、背熟论文背景'},
    {'id': 'essay', 'name': '论文专项与套卷期', 'color': '#f59e0b', 'desc': '限时手敲10篇论文并用AI精修，案例真题成体系'},
    {'id': 'sprint', 'name': '冲刺收口期', 'color': '#ef4444', 'desc': '全真模考+官方模拟平台练手，回归错题与公式'},
]

def t(type_, title, detail='', ref=None, minutes=40):
    d = {'type': type_, 'title': title, 'minutes': minutes}
    if detail:
        d['detail'] = detail
    if ref:
        d['ref'] = ref
    return d

def readRef(cid, secIdx=None):
    r = {'tab': 'notes', 'id': cid}
    if secIdx is not None:
        r['secIdx'] = secIdx
    return r

def docRef(key):
    return {'tab': 'docs', 'key': key}

def quizRef(cid):
    return {'tab': 'notes', 'id': cid, 'view': 'quiz'}

def split_reading_plan(ch_ids, n_days):
    """Split sections of chapters across n_days preserving chapter grouping.
    Returns list of per-day groups: [{'cid', 'secIdxs': [...], 'isLastForCh': bool, 'secRangeText': str}]"""
    units = []  # list of (cid, [(idx, title), ...])
    for cid in ch_ids:
        secs = [(i, s['title']) for i, s in enumerate(ch_map[cid]['sections'])]
        if secs:
            units.append((cid, secs))
    # total sections
    all_pairs = []
    for cid, secs in units:
        for idx, title in secs:
            all_pairs.append((cid, idx, title))
    if not all_pairs or n_days <= 0:
        return [[] for _ in range(max(n_days, 0))]
    # distribute contiguous slices by count (balanced)
    buckets = [[] for _ in range(n_days)]
    total = len(all_pairs)
    for i, p in enumerate(all_pairs):
        b = min(n_days - 1, (i * n_days) // max(total, 1))
        buckets[b].append(p)
    # mark last sec for chapter
    last_idx_for_ch = {cid: max(i for (c, i, _) in all_pairs if c == cid) for (cid, _) in units}
    out = []
    for b in buckets:
        groups = []
        by_ch = {}
        for cid, idx, title in b:
            by_ch.setdefault(cid, []).append((idx, title))
        for cid, lst in by_ch.items():
            is_last = lst[-1][0] == last_idx_for_ch[cid]
            titles = [s[1] for s in lst]
            sec_txt = '、'.join(f'「{x}」' for x in titles) if len(titles) <= 3 else f'「{titles[0]}」等 {len(titles)} 个小节'
            groups.append({'cid': cid, 'secIdxs': [s[0] for s in lst], 'secIdx': lst[0][0], 'isLastForCh': is_last, 'secTxt': sec_txt})
        out.append(groups)
    return out

def ch_label(cid):
    c = ch_map[cid]
    return f'{c["no"]}{c["title"]}'

def build_read_days(ch_ids, n_days, quiz_per_day=True):
    plan = split_reading_plan(ch_ids, n_days)
    days_out = []
    for g in plan:
        ts = []
        for item in g:
            cid = item['cid']
            ts.append(t('阅读', f'精读 {ch_label(cid)} 笔记', f'重点学习小节：{item["secTxt"]}。用网站内笔记阅读，边读边记口诀与易错点。', readRef(cid, item['secIdx']), 35))
            if quiz_per_day and item['isLastForCh']:
                qcnt = ch_map[cid]['quizCount']
                ts.append(t('刷题', f'做 {ch_label(cid)} 章节自测题', f'本章题库共 {qcnt} 题，建议完成 30–50 道（可分两次），点击“学习资料”直接进入本章自测，先隐藏答案自测再核对解析。', quizRef(cid), 40))
        days_out.append(ts)
    return days_out

def pad_days(mon_fri, sat, sun):
    """mon_fri: list of task lists (5 items); if shorter pad with review tasks."""
    res = list(mon_fri)
    while len(res) < 5:
        idx = len(res) + 1
        res.append([t('刷题', '本章错题重刷与查漏补缺', '把本周未完成的阅读或错题补完，重刷错题并写出错误原因。', None, 45)])
    return res + [sat, sun]

def habits_for(week_num):
    h = [{'id': 'h49', 'title': '默写回顾 49 过程矩阵或十大领域（3–5 分钟）'}]
    if week_num >= 1:
        h.append({'id': 'hwrong', 'title': '错题回看 5 道（重看解析并说出错因）'})
    if week_num >= 9:
        h.append({'id': 'htype', 'title': '论文打字练习 5 分钟（用搜狗/微软拼音，目标 70–80 字/分）'})
    return h

WEEKS_SPEC = []  # (week_num, phase_id, shortTitle, goal, mon..sun tasks)
W0_MON = [
    t('政策', '通读《考试政策与报名指南》', '重点看：一年一考 5 月考、机考连考 240 分钟与论文 120 分钟规则、三种输入法限制、45 分一次过三科。', docRef('policy'), 25),
    t('事务', '准备正版教材与资料书签', '认准第4版书号 9787302624318，在文泉书局看电子版或在京东/当当买纸书；收藏官网和在线刷题站。', docRef('bookGuide'), 25),
]
W0_D2 = [
    t('阅读', '读 24 章复习权重与旧资料避坑清单', '了解第4版 49 过程与第3版 47 过程的区别，避免拿错旧资料背诵。', docRef('bookGuide'), 25),
    t('阅读', '初识项目管理框架总览（49过程总览）', '先不求背熟，看懂五大过程组与十大知识领域分别是什么。', readRef('ch00'), 30),
]
W0_D3 = [
    t('阅读', '提前预习第6章：项目基本要素', '学习「6.1–6.2 项目基本要素」，分清项目/项目集/项目组合/运营。', readRef('ch06', 0), 30),
    t('刷题', '试做 49 过程总览自测题 15 道', '感受高项选择题题干风格，做错的看解析即可，不记分。', quizRef('ch00'), 25),
]
W0_D4 = [
    t('背诵', '默写十大知识领域名称与五大过程组', '合上书默写一遍十大领域和“启动2、规划24、执行10、监控12、收尾1”。', readRef('ch00'), 20),
    t('事务', '排定个人固定学习时段', '根据20周计划确认工作日晚上的 1.5 小时和周末 3 小时时间段；双击运行资料包里的离线刷题站熟悉操作。', None, 20),
]

def wk(n, phase, title, goal, days):
    WEEKS_SPEC.append({'num': n, 'phase': phase, 'title': title, 'goal': goal, 'days': days})

W0_D0 = [
    t('政策', '通读《考试政策与报名指南》', '重点看：一年一考 5 月考、机考连考 240 分钟与论文 120 分钟规则、三种输入法限制、45 分一次过三科。', docRef('policy'), 25),
    t('事务', '准备正版教材与收藏学习入口', '认准第4版书号 9787302624318（文泉书局看电子版或京东/当当买纸书）；收藏官网与 GX 免费自学站。', docRef('bookGuide'), 25),
]
W0_D1 = [
    t('阅读', '提前预习第7章立项管理（前两节）', '学习「7.1 项目建议与立项申请」和「7.2 项目可行性研究」，了解可研分类。', readRef('ch07', 0), 30),
    t('阅读', '浏览第1章信息化发展（前两个小节）', '看「1.1 信息与信息化」和国家信息化体系六要素（必背考点）。', readRef('ch01', 0), 30),
]
# W0 handled specially (5 days from 2026-12-30)
wk(0, 'warmup', '预热准备：备好书与规则', '备好正版第4版教材、读懂机考规则、初步认识49过程框架',
   [W0_D0, W0_D1, W0_D2, W0_D3, W0_D4])

# W1: ch06 + ch07
d = build_read_days(['ch06', 'ch07'], 4)
mon, tue, wed, thu = d[0], d[1], d[2], d[3]
fri = [
    t('刷题', '第6、7章自测题扫尾与错题整理', '完成两章剩余自测题（合计做到 80–100 题），把错 2 次以上的概念写在便签里。', quizRef('ch06'), 45),
    t('背诵', '背“项目/项目集/项目组合”对比与可研分类', '默写项目集（相互关联求整体利益）与项目组合（不一定相关、战略对齐）的区别。', readRef('ch06'), 30),
]
sat = [
    t('刷题', '在线题库刷第6、7章混合题 50 道', '可在 GX 自学站章节练习里刷第6、7章，错题自动入错题本。', {'tab': 'external', 'url': 'https://xxxtxmgls.com/learn/'}, 50),
    t('背诵', '默写五大过程组 × 十大领域空表', '第一次完整默写 49 过程位置（写不出的空着，再对照49过程速记表补红字）。', docRef('itto49'), 30),
]
sun = [
    t('复盘', '第 1 周复盘与本周错题重做', '在打卡记录里写下本周学到的 3 个核心概念 + 1 个薄弱点；重做本周所有错题。', None, 40),
]
wk(1, 'base', '项目管理概论 + 立项管理', '分清项目/项目集/项目组合、生命周期、组织结构与可研分类',
   pad_days([mon, tue, wed, thu, fri], sat, sun))

# W2: ch08 + ch19
d = build_read_days(['ch08', 'ch19'], 4)
fri = [
    t('背诵', '默写整体变更控制 8 步流程', '不看资料默写 8 步流程（提出→初审→论证→CCB审批→通知实施→监控→评估→纳入正轨），对照《案例金句》查漏。', docRef('case'), 30),
    t('背诵', '背配置管理三大基线与三个配置库', '功能/分配/产品基线；开发库/受控库/产品库的区别与版本号规则。', readRef('ch19'), 30),
]
sat = [
    t('案例', '案例找茬练习：变更与配置场景', '读《案例分析答题模板与找茬金句》第1部分，找 3 道 2021–2022 案例真题中的变更类问题按点作答。', docRef('case'), 50),
    t('刷题', '第8、19章错题重刷 30 道', '集中攻克变更请求流向、CCB 职责与基准更新。', quizRef('ch08'), 30),
]
sun = [
    t('复盘', '第 2 周复盘 + 49 过程位置检查', '重点默写整合 7 过程与各自所属过程组；写本周打卡总结。', docRef('itto49'), 30),
]
wk(2, 'base', '整合管理 + 配置与变更管理', '吃透项目章程、项目管理计划、变更8步流程与配置基线',
   pad_days([d[0], d[1], d[2], d[3], fri], sat, sun))

# W3: ch09 + ch10(前半)
d9 = build_read_days(['ch09'], 2)
d10a = build_read_days(['ch10'], 4)
mon = d9[0] + [t('背诵', '背 WBS 100% 原则与范围基准组成', '范围基准 = 项目范围说明书 + WBS + WBS词典。', readRef('ch09'), 20)]
tue = d9[1]
wed = [
    t('阅读', '精读进度管理：PDM 四种依赖关系', '学习「活动排序：PDM 与依赖关系」，分清 FS/SS/FF/SF 并举生活例子。', readRef('ch10', 1), 35),
    t('刷题', '第9章自测题 30–40 道', '重点做确认范围 vs 控制质量、收集需求工具的辨析题。', quizRef('ch09'), 30),
]
thu = [
    t('阅读', '精读进度管理：四种估算方法 + PERT 三点估算', '学习「估算活动持续时间」，手算 3 道 PERT（te、σ、±1σ/±2σ/±3σ 概率）。', readRef('ch10', 2), 40),
    t('计算', '手画 3 个简单前导图并标 ES/EF', '正推取大：EF=ES+工期，多紧前取 Max。', docRef('formula'), 30),
]
fri = [
    t('背诵', '范围与进度易混点默写', '默写范围6过程、进度6过程及各自所属过程组；写出范围蔓延与镀金的区别。', docRef('itto49'), 30),
    t('刷题', '第9、10章错题整理', '把 WBS 原则与依赖关系错题各讲一遍给自己听。', None, 30),
]
sat = [
    t('案例', '计算小练：PERT 与概率区间 5 题', '对照《计算公式》里的 68.26% / 95.43% / 99.73% 练习半区间概率题。', docRef('formula'), 40),
    t('刷题', '本周错题重刷', '重做第9、10章错题，标记仍错的题目下周继续看。', quizRef('ch10'), 30),
]
sun = [
    t('复盘', '第 3 周复盘', '默写范围6过程、进度规划组5个过程；写本周学习心得。', None, 30),
]
wk(3, 'base', '范围管理 + 进度管理(上)', '掌握 WBS 分解、确认范围与需求跟踪、PDM 依赖与三点估算',
   [mon, tue, wed, thu, fri, sat, sun])

# W4: ch10(下) + ch11
mon = [t('阅读', '精读关键路径法（CPM）与制订进度计划', '学习「制订进度计划：关键路径法」，掌握正推取大、逆推取小与总时差/自由时差。', readRef('ch10', 3), 45),
       t('计算', '画网络图算六时标参数 3 题', '在纸上完整算 ES/EF/LS/LF/TF/FF，找出关键路径。', docRef('formula'), 40)]
tue = [t('阅读', '精读控制进度：资源平衡/平滑、赶工/快速跟进', '学习「控制进度」，区分资源平衡（可能改关键路径）与资源平滑（不改工期）。', readRef('ch10', 4), 35),
       t('计算', '时标网络图与赶工费用率练习', '学习《计算公式》时标图波浪线与费用斜率算法，练 3 题。', docRef('formula'), 45)]
wed = build_read_days(['ch11'], 2)[0]
thu = build_read_days(['ch11'], 2)[1]
fri = [t('计算', '挣值计算专项 5 题（不看书写公式）', '先默写 SV/ CV/SPI/CPI、典型与非典型 ETC、EAC、VAC，再做 5 道真题计算。', docRef('formula'), 50),
       t('刷题', '第10、11章错题复盘', '重刷错题并检查单位换算（元/万元）是否算错。', quizRef('ch11'), 30)]
sat = [t('案例', '进度+成本综合计算真题 2 道', '限时 25 分钟/题完整作答（含公式、代入、中文判断结论和纠偏措施）。', {'tab': 'notes', 'id': 'ch11', 'view': 'quiz'}, 55),
       t('阅读', '阅读《案例答题模板》找茬部分（进度与成本）', '把“只会加班赶工”“只看 AC 不看 EV”等雷区记在错题本旁。', docRef('case'), 25)]
sun = [t('复盘', '第 4 周复盘', '默写挣值 10 个公式；确认网络图计算用时控制在 15 分钟内一道。', docRef('formula'), 30)]
wk(4, 'base', '进度(下) + 成本管理', '拿下案例必考计算：关键路径、时标图与挣值管理',
   [mon, tue, wed, thu, fri, sat, sun])

# W5: ch12 + ch13 (春节周 2/6)
d = build_read_days(['ch12', 'ch13'], 5)
sat = [t('刷题', '春节轻量刷题：第12、13章手机题 30 道（除夕初一可休息）', '走亲访友碎片时间在手机刷题，保持手感即可。', {'tab': 'external', 'url': 'https://xxxtxmgls.com/learn/'}, 30)]
sun = [t('复盘', '第 5 周复盘：质量与资源对比表', '整理质量成本（预防/评估/内部失败/外部失败）与冲突五法表格，写打卡心得。', docRef('itto49'), 30)]
wk(5, 'base', '质量管理 + 资源管理（春节周）', '分清质量三过程与七种工具、激励理论与冲突五法（春节适当减量）',
   [d[0], d[1], d[2], d[3], d[4], sat, sun])

# W6: ch14 + ch15
d = build_read_days(['ch14', 'ch15'], 5)
sat = [t('案例', '风险管理案例简答专项', '按《案例金句》风险部分，练习“风险识别不全/风险登记册字段不全”的答题话术。', docRef('case'), 40),
       t('计算', '风险 EMV 决策树计算 4 题', '画决策树算期望货币价值并选最优方案。', docRef('formula'), 30)]
sun = [t('复盘', '第 6 周复盘', '默写风险7个过程名称（含实施风险应对、监督风险），写本周总结。', docRef('itto49'), 30)]
wk(6, 'base', '沟通管理 + 风险管理', '背熟沟通渠道与方法、威胁与机会各5种应对策略、风险登记册演变',
   [d[0], d[1], d[2], d[3], d[4], sat, sun])

# W7: ch16 + ch17
d = build_read_days(['ch16', 'ch17'], 5)
sat = [t('计算', '合同 FPIF 与最高限价专项 5 题', '看清卖方/买方分担比例，最后一定用“合同价与最高限价取小”校验。', docRef('formula'), 45),
       t('背诵', '画一遍干系人权力/利益方格', '四个象限对应策略（重点管理/令其满意/随时告知/监督）默写一遍。', readRef('ch17'), 25)]
sun = [t('复盘', '第 7 周复盘 + 十大管理中期盘点', '自测十大管理过程名称（8、9、10、11、12、13、14、15、16、17章）看能默出多少个。', docRef('itto49'), 30)]
wk(7, 'base', '采购管理 + 干系人管理', '掌握合同类型计算、招投标流程、权力利益方格与参与度矩阵',
   [d[0], d[1], d[2], d[3], d[4], sat, sun])

# W8: ch18 + ch20 + 第1-5、22、23章查漏补缺 + 摸底卷
d18 = build_read_days(['ch18'], 2)
d20 = build_read_days(['ch20'], 2)
mon = d18[0] + [t('背诵', '背熟 8 大绩效域名称与顺序', '干系人、团队、开发方法和生命周期、规划、项目工作、交付、度量（测量）、不确定性。', readRef('ch18'), 15)]
tue = d18[1] + [t('阅读', '快速浏览第22章组织通用治理', '看笔记要点即可，记组织战略与数字化转型模型关键词。', readRef('ch22'), 20)]
wed = d20[0] + [t('阅读', '快速浏览第23章组织通用管理', '记四大模块名称（人力/流程/知识/营销），做题见眼熟即可。', readRef('ch23'), 20)]
thu = d20[1]
fri = [t('阅读', '速过第1、2章笔记要点（IT背景同学抓关键词）', '国家信息化体系六要素、新基建、数字中国、云计算/大数据/AI 核心概念。', readRef('ch01'), 35),
       t('阅读', '速过第3、4、5章高频考点（IT治理/审计/软件工程模型）', '重点看瀑布/原型/螺旋/敏捷/V模型对比，以及 ITIL/COBIT/ITSS 区分。', readRef('ch05'), 35)]
sat = [t('模考', '上午真题摸底测试 1 套（只做选择题，限时 120 分钟）', '从 2019 年上半年或较早真题卷中选一套做（本地PDF真题或信管网在线真题），记录裸考/一轮后分数与薄弱章节。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 120),
       t('复盘', '统计错题所属章节并制定 3 月强化优先级', '把错题按章节归类，错误最多的 3 个章节列为下周复习重点。', None, 25)]
sun = [t('复盘', '基础期总复盘：49 过程默写验收', '完整默写一遍 5×10 矩阵 49 个过程名称，错的标红；本周写一份阶段总结。', docRef('itto49'), 45)]
wk(8, 'base', '绩效域 + 高级项目 + 24章收尾摸底', '拿下第4版新增绩效域概念、项目集/组合、快速过完IT类章节并摸底',
   [mon, tue, wed, thu, fri, sat, sun])

# W9: ch21 运筹学 + 报名关注
d21 = build_read_days(['ch21'], 4)
mon = [t('事务', '关注 2027 官方考试安排与报名通知', '查看官网考试安排页是否发布2027计划；确认本省报名窗口时间。', {'tab': 'external', 'url': 'https://www.ruankao.org.cn/exam/plan.html'}, 15)] + d21[0]
tue = d21[1] + [t('事务', '准备报名材料：实名认证与证件照', '按资料包09文件夹里的实名认证流程说明操作，备好白底证件照电子版。', docRef('policy'), 20)]
wed = d21[2]
thu = d21[3]
fri = [t('计算', '运筹学真题专项 15 题', '专做近年真题中的线性规划、最短路径、最小生成树、最大流小题，总结秒杀技巧。', quizRef('ch21'), 45)]
sat = [t('事务', '完成网上报名与缴费（若本省已开放）', '在报名窗口开放后第一时间填报、审核、缴费，保存报名成功截图（若未开放则继续刷题）。', {'tab': 'external', 'url': 'https://bm.ruankao.org.cn/sign/welcome'}, 30),
       t('刷题', '本周运筹学错题重做', '搞懂每一步为什么这样算，不要只记答案。', quizRef('ch21'), 30)]
sun = [t('复盘', '第 9 周复盘', '总结运筹学个人最稳的 3 类题型；写本周打卡日志。', None, 25)]
wk(9, 'boost', '项目管理科学基础(运筹学) + 报名', '拿下上午稳定 1–3 分运筹计算题，盯紧并完成网上报名',
   [mon, tue, wed, thu, fri, sat, sun])

# W10: ch24 法规标准
d24 = build_read_days(['ch24'], 5)
fri = d24[4]
sat = [t('刷题', '法律法规与标准真题 50 道', '重点辨析招投标 vs 政府采购方式、著作权归属（委托开发无约定归受托人！）、保护期限。', quizRef('ch24'), 45),
       t('背诵', '默写法定时限数字表', '5日/15日/20日/30日、2%投标保证金、10%履约保证金与添购上限。', docRef('case'), 25)]
sun = [t('复盘', '第 10 周复盘', '整理一张自己的“法规易错数字卡片”；写本周总结。', docRef('case'), 25)]
wk(10, 'boost', '法律法规与标准规范专项', '拿下上午 5–10 分法规题，重点掌握民法典合同编、招投标法与数据三法',
   [d24[0], d24[1], d24[2], d24[3], fri, sat, sun])

# W11: 案例计算突破周1（进度网络图）
wk(11, 'boost', '案例计算突破周 1：进度网络图', '单代号、双代号时标、六时标与赶工压缩大题限时拿分',
   [
     [t('计算', '单代号网络图六时标训练 3 题（限时）', '每题限时 20 分钟，严格写正推取大、逆推取小过程。', docRef('formula'), 60)],
     [t('计算', '时标网络图与总时差计算 3 题', '练“波形线之和最小值”快速求总时差。', docRef('formula'), 60)],
     [t('计算', '赶工压缩与费用斜率综合题 2 道', '注意多条关键路径必须同时压缩的组合费用选择。', docRef('formula'), 60)],
     [t('阅读', '读《案例金句》通用三步法与进度/范围找茬', '练习“错误做法 + 违背规范 + 正确做法”句式。', docRef('case'), 50)],
     [t('计算', '进度类计算讲义专项（PDF）', '翻资料包 06 目录下《计算题专题讲义》进度上/下 PDF 做题。', docRef('formula'), 60)],
     [t('模考', '下午案例真题半套限时训练（进度计算+1道简答）', '找 2022 或 2023 年案例真题限时 90 分钟作答并对照答案自评。', {'tab': 'external', 'url': 'https://xxxtxmgls.com/exams/cases/'}, 90)],
     [t('复盘', '第 11 周复盘与错题归因', '把计算丢分原因分为“公式错/找错关键路径/单位错/粗心”，下周针对性改。', None, 30)],
   ])

# W12: 案例计算突破周2（挣值+合同+综合）
wk(12, 'boost', '案例计算突破周 2：挣值、合同与综合', '挣值到 EAC/TCPI 全链条计算 + FPIF 封顶价 + EMV 混合题',
   [
     [t('计算', '挣值计算大题 3 道（含管理储备陷阱）', '练典型/非典型偏差判断与 TCPI 公式选择，一定写中文结论。', docRef('formula'), 60)],
     [t('计算', '合同价格计算专项 5 题（FPIF/CPIF/工料）', '重点练超最高限价后的应付合同价款与实际利润计算。', docRef('formula'), 55)],
     [t('计算', 'EMV 决策树 + 投资回收期/NPV 小计算', '练净现金流折现与多分支概率加权求和。', docRef('formula'), 50)],
     [t('阅读', '读《案例金句》质量/资源/沟通/采购找茬清单', '把十大管理常见错误做法串一遍，形成条件反射。', docRef('case'), 45)],
     [t('计算', '成本计算与进度成本综合讲义 PDF 练习', '打开资料包 06/计算题专题讲义里的成本与综合类 PDF 做题。', docRef('formula'), 60)],
     [t('模考', '案例计算真题混合限时测试（90 分钟）', '从近三年案例真题里抽计算与简答混合题限时作答，目标计算部分拿满 80%。', {'tab': 'external', 'url': 'https://xxxtxmgls.com/exams/cases/'}, 90)],
     [t('复盘', '第 12 周复盘', '确认上午真题套卷错题本有在持续清理；写本周打卡总结。', None, 25)],
   ])

# W13: 论文定背景
wk(13, 'boost', '论文定背景与十大管理提纲', '敲定你的万能项目背景，写出 10 篇论文提纲（含数据与AI弹性）',
   [
     [t('论文', '读《近年论文真题趋势》与《论文写作模板》', '重点看 2025 绩效域、2026 数据质量与 AI 安全考法，明白“子题目交付物”的重要性。', docRef('essayTrend'), 40),
      t('论文', '选定你的万能项目背景（初稿）', '优先用你真实参与过的数字化项目；填入金额、周期、团队人数、子系统、本人角色五要素（参考模板里 680万/12个月/32人的自洽比例）。', docRef('essay'), 50)],
     [t('论文', '打磨万能背景段并背熟（400字左右）', '敲进电脑计时朗读并背到能 10 分钟内不打草稿敲出全文，保存为写作母版。', docRef('essay'), 40),
      t('论文', '列整合管理 + 范围管理论文提纲', '每篇列 4 个主体段论点 + 各段要写的项目真实例子和数字 + 对应的表格交付物（需求跟踪矩阵/WBS等）。', docRef('essay'), 45)],
     [t('论文', '列进度管理 + 成本管理论文提纲', '进度想好三点估算数字与赶工例子；成本想好一组 PV/EV/AC 自洽数据与纠偏故事。', docRef('essay'), 45),
      t('论文', '列质量 + 资源管理论文提纲', '质量准备质量核对单/因果图分析案例；资源准备 RACI 与团队冲突合作解决故事。', docRef('essay'), 45)],
     [t('论文', '列沟通 + 风险 + 采购 + 干系人提纲', '每个领域列出过程名（注意第4版新名称）和 2–3 个具体数字（如沟通渠道 66→496、EMV 金额等）。', docRef('essay'), 60)],
     [t('论文', '准备“数据质量”与“AI风险”增量知识卡', '背数据质量 6 维度（规范性/完整性/准确性/一致性/时效性/可访问性）、GB/T 36344 常见公式、AI 典型风险与我国 AI 法规名称（详见《近年论文趋势》）。', docRef('essayTrend'), 40)],
     [t('模考', '上午真题限时 1 套（2018年卷或2019年卷）', '限时 120 分钟做选择题，做完统计十大管理章节错题率。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 120)],
     [t('复盘', '第 13 周复盘：验收背景与 10 份提纲', '检查背景里的金额、人数、模块在各篇提纲里是否互相一致，改掉矛盾处。', docRef('essay'), 30)],
   ])

# W14: 上午真题强化
wk(14, 'boost', '上午真题套卷强化', '限时做完 4 套早年真题上午卷（2018–2021），英语题词汇积累',
   [
     [t('模考', '2018 年上上午真题限时模考（120 分钟）', '一气呵成做完 75 题，严格按考试时间打分（目标 ≥ 45）。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 120)],
     [t('复盘', '2018 卷逐题精析与错题归类', '把错题按知识域归到 49 过程对应位置，法规数字单独抄进速记卡。', docRef('itto49'), 60)],
     [t('模考', '2019 年上（或2019下）上午真题限时模考', '重点体会第3版到第4版表述差异，旧过程名换算成第4版新名称。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 120)],
     [t('复盘', '2019 卷精析 + 整理 30 个常见英语题干词', '如 deliverable、stakeholder、baseline、contingency、procurement、assumption 等。', docRef('itto49'), 60)],
     [t('模考', '2021 年上上午真题限时模考（目标 ≥ 48）', '第3版末年试题，注意过程中第4版新增/改名题按新口径理解。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 120)],
     [t('复盘', '2021 卷精析 + 重刷 3 套卷全部错题', '统计每套卷丢分最多的领域，形成下周查漏补缺清单。', None, 60)],
     [t('复盘', '第 14 周复盘', '如果三套卷平均分低于 45，下周增加 49 过程与 ITTO 背诵时间；若高于 50 则按计划推进论文。', docRef('itto49'), 30)],
   ])

# W15-W18 论文专项
essay_ref = docRef('essay')
def essay_day(title, topic_detail, other_tasks=None):
    ts = [t('论文', f'限时 120 分钟机打：{title}', '全程用搜狗或微软拼音，不查资料（模拟真实考试）！写完检查字数（2200–2600字区间）和子题目是否答全。', essay_ref, 120),
          t('复盘', f'对照模板复盘：{title}', '把刚写的论文对照写作模板与过程 ITTO 自查：过程名写对没？有没有自己的具体做法和数字？漏答子题目没？', essay_ref, 25)]
    if other_tasks:
        ts.extend(other_tasks)
    return ts

wk(15, 'essay', '论文第1-2篇：整合 + 范围', '完成并精修第1篇整合管理、第2篇范围管理论文，练案例整卷',
   [
     essay_day('第1篇：论信息系统项目的整合管理', '重点写变更控制实例与章程/计划', None),
     [t('案例', '2019 年案例分析真题整卷限时练习（90–120 分钟）', '练习在电脑记事本里分条编号作答，对照参考答案补漏掉的采分点。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 90)],
     essay_day('第2篇：论信息系统项目的范围管理', '准备 WBS 分解或需求跟踪矩阵展示', None),
     [t('论文', '打磨并保存第1、2篇精修稿', '修改理论错误与生硬句子，形成“你的专属范文库”第 1、2 篇。', essay_ref, 60)],
     [t('案例', '2020 年案例分析真题整卷限时练习', '限时完成并对照解析打分，计算题重算一遍确认满分。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 90)],
     [t('论文', '背熟整合与范围的过程清单和关键 ITTO', '用49过程速记表自测这两个领域每个过程的3个标志性输入/工具/输出。', docRef('itto49'), 45)],
     [t('复盘', '第 15 周复盘', '记录两篇论文各自的实际打字字数和用时（目标是 95 分钟内敲完正文）。', None, 20)],
   ])

wk(16, 'essay', '论文第3-4篇：进度 + 成本', '完成第3篇进度、第4篇成本论文，用计算实力撑起论文细节',
   [
     essay_day('第3篇：论信息系统项目的进度管理', '含三点估算 te/σ 与赶工快速跟进细节', [t('案例', '2021 年案例真题计算部分专项', '保持计算手感不生疏。', docRef('formula'), 45)]),
     [t('论文', '修改第3篇并对比真题子题目（2024上考过进度）', '读资料包里 2024 上进度真题（问进度管理计划主要内容与资源优化），看你的文章能否直接回答。', {'tab': 'docs', 'key': 'essayTrend'}, 45)],
     essay_day('第4篇：论信息系统项目的成本管理', '嵌入完整挣值计算与 EAC 预测', None),
     [t('案例', '2022 年案例分析真题整卷限时练习', '限时 110 分钟作答并对答案自评。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 110)],
     [t('论文', '精修第3、4篇入库存档', '把两篇中写得最好的“实践案例段”提取出来单独保存，考场可灵活复用。', essay_ref, 50)],
     [t('背诵', '默写十大管理各过程名称大抽查', '随机抽 3 个领域写出全部过程名（十大管理 49 过程要求烂熟于心）。', docRef('itto49'), 30)],
     [t('复盘', '第 16 周复盘', '检查最近 4 篇论文是否每篇都有清晰的 3–4 个小标题对应子题目。', None, 20)],
   ])

wk(17, 'essay', '五一冲刺与第5-7篇论文', '上午连考全真模拟 + 完成质量、资源、沟通三篇论文（假期留足休息）',
   [
     [t('论文', '准备质量/资源/沟通三篇的表格交付物草稿', '如质量核对单字段、干系人沟通矩阵表（对象/需求/方式/频率/负责人），整理成可复制文本。', docRef('essay'), 45)],
     [t('背诵', '默写质量管理 3 过程 ITTO 与质量工具归类', '七种基本质量工具名字和用途要能一眼对上（帕累托找主要矛盾、因果图找根因）。', docRef('itto49'), 40)],
     [t('复习', '五一前热身：重刷第8–13章顽固错题 40 道', '为假期全真模考热身。', None, 40)],
     [t('复习', '轻量复习与假期状态调整（五一前）', '整理模拟考要用的纸质真题卷与答题环境；晚上轻量背公式，早点休息。', docRef('formula'), 40)],
     essay_day('第5篇：论信息系统项目的质量管理', '限时 120 分钟严格计时写', None),
     [t('模考', '全真模拟（假期第一天）：上午 8:30–12:30 综合+案例连考（2023上真题）', '严格按官方时长：综合知识前 120 分钟不可交卷，建议 120–135 分钟交卷给案例留足时间！', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 240),
      t('论文', '下午 14:30–16:30：第6篇 资源管理（120分钟限时）', '接在上午连考之后写，体验真实考试下午的大脑状态并练习克服疲劳。', essay_ref, 120)],
     [t('论文', '第7篇：沟通管理（上午 9:00–11:00 限时 120 分钟）', '趁热打铁完成第7篇论文，写完下午彻底休息半天放松！', essay_ref, 120),
      t('复盘', '本周模考与三篇论文复盘（下午 40 分钟）', '复盘全真模拟的选择题与案例得分，统计三篇论文写作用时并精修入库存档。', essay_ref, 40)],
   ])

wk(18, 'essay', '第8-10篇论文 + AI批改精修库', '完成风险、采购/干系人、绩效域/数据AI新趋势三篇，建成精修范文库',
   [
     essay_day('第8篇：论信息系统项目的风险管理', '画风险登记册逐步完善表（参考2023上真题）', None),
     [t('论文', '精修第8篇 + 背熟 8 大绩效域预期目标', '绩效域预期目标在2025年真题里直接考过，用口诀理解记忆。', docRef('essayTrend'), 45)],
     essay_day('第9篇：论项目干系人管理（或采购/合同管理）', '练权力/利益方格或参与度矩阵表展示', None),
     [t('论文', '精修第9篇 + 整理子题目常见问法应答模板', '如“与XX管理的联系与区别”“各过程主要成果”类问题的通用答题句式。', essay_ref, 40)],
     [t('论文', '挑战 2026 最新真题限时 1 篇（数据质量 or AI风险）', '直接打开本地真题 Markdown 里 2026 上第一批次《质量管理（数据质量）》或第二批次《AI安全与风险》题面，限时 120 分钟实写！', {'tab': 'external', 'url': 'https://xxxtxmgls.com/exams/essays/'}, 120)],
     [t('论文', '用 AI 批量点评你的 10 篇论文并精修', '把每篇发给 Claude/AI 用提示词：“你是软考高项阅卷老师，请按扣题性、第4版理论准确性、实践真实感、结构与字数打分并指出扣分点”，据此精修存成最终 10 篇母稿。', essay_ref, 60),
      t('模考', '上午真题限时 1 套（2022年上卷）', '保持选择题手感，上午卷目标稳定 50 分以上。', {'tab': 'external', 'url': 'https://www.cnitpm.com/zt/zt_sj.asp'}, 120)],
     [t('复盘', '第 18 周复盘与论文母稿备份', '确认 10 篇精修稿都有备份（导出/云盘保存），考前一晚只看提纲；顺带温习各篇的子题目问法。', essay_ref, 40)],
   ])

# W19 全真冲刺
wk(19, 'sprint', '全真模拟周与机考平台演练', '按真实作息模拟 2 次全流程，练熟官方机考模拟平台绘图与表格',
   [
     [t('模考', '全真模拟 A：上午 8:30–12:30 综合+案例连考（2024上真题回忆版）', '资料在 03_历年真题 开源Markdown目录（2024上）或 xxxtxmgls.com 真题卷；严格按连考规则分配时间。', {'tab': 'external', 'url': 'https://xxxtxmgls.com/exams/'}, 240),
      t('论文', '全真模拟 A：下午 14:30–16:30 论文（2025上真题）', '用本地 2025 上论文题（不确定性绩效域或质量提升）限时 120 分钟完整写。', essay_ref, 120)],
     [t('复盘', '全真模拟 A 复盘', '上午选择题逐题对解析（重点看错题和蒙对的题），案例按采分点给自己打分。', None, 90)],
     [t('事务', '关注并登录官方机考模拟练习平台', '考前约 2 周官方开放模拟平台（仅报名考生可登录）。在官网首页找“模拟练习”入口，练绘图工具画单代号网络图、插入表格。', {'tab': 'external', 'url': 'https://www.ruankao.org.cn/'}, 60),
      t('背诵', '默写一遍计算公式表全部公式', '挣值 EAC/ETC/TCPI、时差、三点估算、合同 FPIF、EMV、沟通渠道公式。', docRef('formula'), 40)],
     [t('模考', '全真模拟 B：上午 8:30–12:30 连考（2025上/2026上回忆题）', '用 03_历年真题 里 2025 上或 2026 上最新回忆卷模拟，检验临场发挥。', {'tab': 'external', 'url': 'https://xxxtxmgls.com/exams/'}, 240),
      t('论文', '全真模拟 B：下午 14:30–16:30 新题论文', '挑一篇你没写过的十大管理领域新题（如采购管理/整合双拼/绩效域）闭卷限时写。', essay_ref, 120)],
     [t('复盘', '全真模拟 B 复盘与最后补差', '把最后暴露的漏洞列出来，明天针对性翻笔记解决。', None, 60)],
     [t('背诵', '回归案例《找茬金句》与法定时限数字', '通读一遍案例模板，把变更8步、合同/招投标时限再过一遍。', docRef('case'), 50)],
     [t('复盘', '第 19 周复盘', '调整作息向考试时间对齐（晚上 11 点前睡，早上 7 点前起）。', None, 20)],
   ])

# W20 减负收口
wk(20, 'sprint', '考前回归与准考证准备（5/22-23迎考）', '不刷偏题新题，回归49过程/公式/错题/10篇母稿，备齐证件迎考',
   [
     [t('背诵', '通读 49 过程速记表 + 案例《找茬金句》', '看框架和标题回忆细节，不钻冷门知识点。', docRef('itto49'), 45),
      t('复盘', '重看错题本里最经典的 20 道顽固错题', '只看错题原因与正确思路。', None, 30)],
     [t('论文', '翻阅 10 篇论文精修稿的提纲与背景段', '重点复习万能项目背景、数据质量维度和 AI 风险条目；不动笔大改。', essay_ref, 45),
      t('事务', '打印准考证并核对考点与批次', '按官方开放打印时间登录报名系统打印准考证（多打 2 份备用），核对身份证有效期。', {'tab': 'external', 'url': 'https://bm.ruankao.org.cn/sign/welcome'}, 20)],
     [t('背诵', '默写计算公式表一遍 + 看机考绘图指南 PDF', '资料包 01 文件夹里有官方绘图指南 PDF，回顾流程图/网络图绘制按钮在哪。', docRef('formula'), 40),
      t('复盘', '踩点或查询考场路线与交通时间', '规划考试当天出门时间（提前 60 分钟到考点），准备透明文件袋。', None, 30)],
     [t('复盘', '轻松回顾：49 过程矩阵 + 公式易错点', '只看轻量卡片，不再做整套卷子。今晚 23:00 前睡觉！', docRef('itto49'), 30),
      t('事务', '备好考试用品：身份证、准考证、手表（按考点规定）', '检查电脑输入法习惯的拼音词库无需准备（考场固定三种输入法），早点休息。', None, 15)],
     [t('事务', '考前一天（预计 5/22 周六，按准考证调整）', '白天轻松翻看 10 篇论文的小标题提纲和背景段；下午去熟悉考场路线；晚上准备好证件放门口，22:30 前睡觉！', essay_ref, 30)],
     [t('复盘', '轻松整理：看一遍错题标签与作文小标题', '不做题，只放松过一遍标签。22:00 后离开屏幕，22:30 准时睡觉。', None, 20)],
     [t('复盘', '预计考试日（以准考证日期为准）', '上午 8:30–12:30 综合+案例连考（综合 120–135 分钟交卷），下午 14:30–16:30 论文 120 分钟不留空。祝你一次三科全过！', None, 360)],
   ])

for ws_check in WEEKS_SPEC:
    expected = 5 if ws_check['num'] == 0 else 7
    assert len(ws_check['days']) == expected, f"Week {ws_check['num']} has {len(ws_check['days'])} days, expected {expected}"

# ---------- Materialize dates & tasks ----------
# Build date ranges explicitly
def daterange(start_s, end_s):
    s = datetime.date.fromisoformat(start_s)
    e = datetime.date.fromisoformat(end_s)
    out = []
    cur = s
    while cur <= e:
        out.append(cur.isoformat())
        cur += datetime.timedelta(days=1)
    return out

dates_by_week = {
    0: ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'],
}
cur = datetime.date(2027, 1, 4)
for w in range(1, 21):
    dates_by_week[w] = [(cur + datetime.timedelta(days=i)).isoformat() for i in range(7)]
    cur += datetime.timedelta(days=7)
# W20 has 7 days above: 5/17..5/23. Our spec for W20 has 5 Mon-Fri + special Sat/Sun (indices 5,6 are Sat 5/22 & Sun 5/23)

weeks_out = []
days_map = {}
type_icons = {
    '阅读': '📖', '刷题': '✍️', '背诵': '🧠', '计算': '🧮', '案例': '🔍', '论文': '📝',
    '模考': '⏱️', '复盘': '📌', '政策': '📋', '事务': '📅', '复习': '📚',
}

for ws in WEEKS_SPEC:
    wn = ws['num']
    dts = dates_by_week[wn]
    day_objs = []
    for i, dt in enumerate(dts):
        raw_tasks = ws['days'][i]
        # if i is int (list of task dicts)
        tasks = []
        for idx, tk in enumerate(raw_tasks):
            item = dict(tk)
            item['id'] = f'{dt}-t{idx}'
            item['icon'] = type_icons.get(item.get('type', ''), '📚')
            tasks.append(item)
        hb = habits_for(wn)
        d_obj = {
            'date': dt, 'weekNum': wn, 'weekTitle': ws['title'], 'phase': ws['phase'],
            'weekGoal': ws['goal'], 'tasks': tasks, 'habits': hb,
        }
        day_objs.append({'date': dt, 'taskCount': len(tasks), 'weekNum': wn})
        days_map[dt] = d_obj
    weeks_out.append({
        'num': wn, 'id': f'w{wn}', 'title': ws['title'], 'phase': ws['phase'], 'goal': ws['goal'],
        'start': dts[0], 'end': dts[-1], 'dates': dts,
    })

meta = {
    'defaultExamDate': '2027-05-23',
    'planStartDate': '2026-12-30',
    'planEndDate': '2027-05-23',
    'phases': PHASES,
    'links': [
        {'name': '官网·中国计算机技术职业资格网', 'url': 'https://www.ruankao.org.cn/'},
        {'name': '报名入口（bm.ruankao.org.cn）', 'url': 'https://bm.ruankao.org.cn/sign/welcome'},
        {'name': 'GX 软考高项免费自学站（题库/真题/论文）', 'url': 'https://xxxtxmgls.com/'},
        {'name': '信管网历年真题库', 'url': 'https://www.cnitpm.com/'},
        {'name': '文泉书局·第4版官方电子书', 'url': 'https://wqbook.wqxuetang.com/book/3244029'},
        {'name': '本地资料包 README（在电脑上打开）', 'url': '../软考高项-信息系统项目管理师/README.md'},
    ],
}

out_dir = os.path.join(BASE, 'data')
os.makedirs(out_dir, exist_ok=True)
def dump_js(fname, var_expr):
    s = json.dumps(var_expr, ensure_ascii=False)
    with open(os.path.join(out_dir, fname), 'w', encoding='utf-8') as f:
        f.write('// Auto-generated by tools/build_data.py\nwindow.GK_DATA = window.GK_DATA || {};\n')
        f.write(var_expr and fname and s if False else '')
        key = fname.split('-')[0].replace('.js', '')
    return s

with open(os.path.join(out_dir, 'plan-data.js'), 'w', encoding='utf-8') as f:
    f.write('// 自动生成的每日备考计划数据（由 tools/build_data.py 生成）\n')
    f.write('window.GK_DATA = window.GK_DATA || {};\n')
    f.write('window.GK_DATA.meta = ' + json.dumps(meta, ensure_ascii=False) + ';\n')
    f.write('window.GK_DATA.weeks = ' + json.dumps(weeks_out, ensure_ascii=False) + ';\n')
    f.write('window.GK_DATA.days = ' + json.dumps(days_map, ensure_ascii=False) + ';\n')

with open(os.path.join(out_dir, 'notes-data.js'), 'w', encoding='utf-8') as f:
    f.write('// 第4版24章笔记数据（导出自开源笔记，仅个人学习使用）\n')
    f.write('window.GK_DATA = window.GK_DATA || {};\n')
    f.write('window.GK_DATA.notes = ' + json.dumps(notes, ensure_ascii=False) + ';\n')

with open(os.path.join(out_dir, 'docs-data.js'), 'w', encoding='utf-8') as f:
    f.write('// 核心速记资料数据\n')
    f.write('window.GK_DATA = window.GK_DATA || {};\n')
    f.write('window.GK_DATA.docs = ' + json.dumps(docs, ensure_ascii=False) + ';\n')

print('weeks:', len(weeks_out), 'days:', len(days_map), 'notes:', len(notes), 'docs:', len(docs))
for fn in ['plan-data.js', 'notes-data.js', 'docs-data.js']:
    print(fn, round(os.path.getsize(os.path.join(out_dir, fn)) / 1024, 1), 'KB')
# sanity check all task refs valid
bad_refs = 0
for dt, d in days_map.items():
    for tk in d['tasks']:
        r = tk.get('ref')
        if r and r.get('tab') == 'notes' and r.get('id') not in ch_map:
            bad_refs += 1
        if r and r.get('tab') == 'docs' and r['key'] not in [x['key'] for x in docs]:
            bad_refs += 1
print('bad refs:', bad_refs)
