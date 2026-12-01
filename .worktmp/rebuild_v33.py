# -*- coding: utf-8 -*-
"""v33 词库重建（交付版）：
1) 朗文 27 类原样恢复（来自 words_dump.json），不加三级；
2) 形近词/同词不同形态两本书：按源 Excel 排名列的 形N(同词不同形态)/混N(形近易混) 分成 2 类，少分类；
3) 其余书：大类 = 用户 12 大类；二级 = 用户体系语义分类名；
   二级>50 词时用语义三级细分（不用字母/序号凑数），叶子组目标 5~50 词；
4) 每本书大类按 01..N 连续编号；
5) 词条/音标/释义/例句完全不变，只改 w[3] 模块索引，新增 w[6] 三级模块索引。
"""
import json, os, re, sys
from collections import defaultdict, Counter
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import classify4 as C
from taxonomy3 import CAT_NAMES, TAXONOMY

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DUMP = os.path.join(BASE, '.worktmp', 'words_dump.json')

OLD2NEW = {
    '人物与身份':'人物','身体与健康':'饮食与健康','情绪与性格':'情感与思维认知',
    '思维与心理':'情感与思维认知','语言与交流':'情感与思维认知','教育学习':'学习与教育',
    '工作职业':'工作与职业','商业金融':'社会与公共事务','法律政治军事':'社会与公共事务',
    '科学技术':'学习与教育','数学与测量':'日常生活起居','自然地理环境':'自然与环境',
    '动物':'自然与环境','植物与农业':'自然与环境','食物与饮品':'饮食与健康',
    '服饰与日常用品':'日常生活起居','建筑与交通':'交通与出行','时间与日期':'日常生活起居',
    '文化艺术':'娱乐与休闲','体育与休闲':'娱乐与休闲','社会与安全':'社会与公共事务',
    '信息与媒体':'社会与公共事务','工业与材料':'自然与环境',
    '抽象概念':'功能词与通用抽象词','性质与状态':'功能词与通用抽象词','行为与活动':'功能词与通用抽象词',
}
SUB2L2 = {
 ('人物','家庭与亲属'):'家庭亲属',('人物','职业与身份'):'社会身份',('人物','人物称谓'):'人称与指代',
 ('饮食与健康','身体部位'):'营养养生',('饮食与健康','疾病与症状'):'疾病与症状',('饮食与健康','医疗与保健'):'医疗诊疗',
 ('饮食与健康','食物'):'食材原料',('饮食与健康','饮品'):'餐食饮品',('饮食与健康','烹饪与餐饮'):'就餐场景',
 ('情感与思维认知','情绪感受'):'基础情绪',('情感与思维认知','性格品质'):'性格与品质',
 ('情感与思维认知','思考认知'):'思维认知',('情感与思维认知','心理状态'):'心理状态',
 ('情感与思维认知','说话表达'):'语言交流',('情感与思维认知','语言文字'):'语言交流',
 ('学习与教育','学校与教育'):'校园场景',('学习与教育','学习与研究'):'学习行为',
 ('学习与教育','科学与自然'):'学科知识',('学习与教育','工程技术'):'学科知识',
 ('工作与职业','职业岗位'):'职业岗位',('工作与职业','职场活动'):'办公场景',
 ('社会与公共事务','货币金融'):'经济与金融',('社会与公共事务','商业贸易'):'公共服务',
 ('社会与公共事务','法律制度'):'法律与规则',('社会与公共事务','犯罪与刑罚'):'法律与规则',
 ('社会与公共事务','政治与政府'):'政治与治理',('社会与公共事务','军事与战争'):'应急与安全',
 ('社会与公共事务','社会人际'):'公共服务',('社会与公共事务','安全与灾难'):'应急与安全',
 ('社会与公共事务','通信联系'):'媒体与传播',('社会与公共事务','媒体与出版'):'媒体与传播',
 ('日常生活起居','服装配饰'):'服饰穿戴',('日常生活起居','家居用品'):'日常杂物',
 ('日常生活起居','数学运算'):'数量与度量',('日常生活起居','数量与单位'):'数量与度量',
 ('日常生活起居','时间'):'时间表达',('日常生活起居','季节与节日'):'时间表达',
 ('交通与出行','建筑与场所'):'旅行度假',('交通与出行','交通工具'):'交通工具',
 ('交通与出行','道路与驾驶'):'交通出行',('交通与出行','旅行与住宿'):'旅行度假',
 ('自然与环境','地理地貌'):'地理地貌',('自然与环境','天气与天空'):'天气气候',
 ('自然与环境','环境与资源'):'生态环境',('自然与环境','植物花卉'):'动物植物',
 ('自然与环境','农业与粮食'):'动物植物',('自然与环境','家畜与宠物'):'动物植物',
 ('自然与环境','野生动物'):'动物植物',('自然与环境','鸟类与昆虫'):'动物植物',
 ('自然与环境','材料'):'物质材料',('自然与环境','工业与能源'):'物质材料',
 ('娱乐与休闲','文学艺术'):'艺术文学',('娱乐与休闲','音乐'):'影视音乐',
 ('娱乐与休闲','宗教与哲学'):'艺术文学',('娱乐与休闲','体育运动'):'运动休闲',
 ('娱乐与休闲','游戏与娱乐'):'运动休闲',
 ('功能词与通用抽象词','能力与才能'):'抽象概念',('功能词与通用抽象词','状态与属性'):'性质属性',
 ('功能词与通用抽象词','程度与范围'):'程度范围',('功能词与通用抽象词','关系与逻辑'):'逻辑关系',
 ('功能词与通用抽象词','思想与观念'):'抽象概念',('功能词与通用抽象词','事实与信息'):'抽象概念',
 ('功能词与通用抽象词','品质与特征'):'性质属性',('功能词与通用抽象词','事件与过程'):'抽象概念',
 ('功能词与通用抽象词','数量与价值'):'程度范围',
 ('功能词与通用抽象词','大小与数量'):'性质属性',('功能词与通用抽象词','颜色与外观'):'性质属性',
 ('功能词与通用抽象词','形状与质地'):'性质属性',('功能词与通用抽象词','温度与清洁'):'性质属性',
 ('功能词与通用抽象词','情绪与品质'):'性质属性',('功能词与通用抽象词','程度与评价'):'程度范围',
 ('功能词与通用抽象词','新旧与时间'):'性质属性',('功能词与通用抽象词','位置与方向'):'性质属性',
 ('功能词与通用抽象词','移动与运动'):'通用动作',('功能词与通用抽象词','身体动作'):'通用动作',
 ('功能词与通用抽象词','交流与表达'):'通用动作',('功能词与通用抽象词','心理活动'):'通用动作',
 ('功能词与通用抽象词','社会活动'):'通用动作',('功能词与通用抽象词','变化与影响'):'通用动作',
 ('功能词与通用抽象词','获得与给予'):'通用动作',('功能词与通用抽象词','处理与使用'):'通用动作',
 ('功能词与通用抽象词','计划与决策'):'通用动作',
}
OLD_CAT_MOD2L2 = {
 ('01.人物、身份与家庭','人物与身份'):('人物','社会身份'),
 ('01.人物、身份与家庭','外貌与特征描述'):('人物','外貌体征'),
 ('01.人物、身份与家庭','家庭与亲属'):('人物','家庭亲属'),
 ('02.身体、健康与医疗','医疗、药品与健康'):('饮食与健康','医疗诊疗'),
 ('02.身体、健康与医疗','疾病、症状与损伤'):('饮食与健康','疾病与症状'),
 ('02.身体、健康与医疗','身体部位与器官'):('人物','人体部位'),
 ('03.情绪、情感与性格','性格与人品'):('人物','性格与品质'),
 ('03.情绪、情感与性格','情绪与情感'):('情感与思维认知','基础情绪'),
 ('04.心理、认知与思维','心理状态与过程'):('情感与思维认知','心理状态'),
 ('04.心理、认知与思维','思维与认知'):('情感与思维认知','思维认知'),
 ('05.言语、交流与语言','言语与表达'):('情感与思维认知','语言交流'),
 ('05.言语、交流与语言','语言、文字与沟通'):('情感与思维认知','语言交流'),
 ('06.教育、学习与学术','学术与研究'):('学习与教育','学习行为'),
 ('06.教育、学习与学术','教育与学校'):('学习与教育','校园场景'),
 ('07.工作、职业与职场','职业与职位'):('工作与职业','职业岗位'),
 ('07.工作、职业与职场','职场活动与管理'):('工作与职业','办公场景'),
 ('08.商业、经济与金融','商业与贸易'):('社会与公共事务','经济与金融'),
 ('08.商业、经济与金融','经济与金融'):('社会与公共事务','经济与金融'),
 ('09.法律、政治与军事','军事与战争'):('社会与公共事务','应急与安全'),
 ('09.法律、政治与军事','政治与政府'):('社会与公共事务','政治与治理'),
 ('09.法律、政治与军事','法律与司法'):('社会与公共事务','法律与规则'),
 ('10.科学与技术','数学与测量'):('日常生活起居','数量与度量'),
 ('10.科学与技术','科学技术与工程'):('学习与教育','学科知识'),
 ('11.自然、地理与环境','植物与动物'):('自然与环境','动物植物'),
 ('11.自然、地理与环境','自然与地理环境'):('自然与环境','地理地貌'),
 ('12.食物、饮品与烹饪','烹饪与厨房'):('饮食与健康','烹饪制作'),
 ('12.食物、饮品与烹饪','食物与饮品'):('饮食与健康','食材原料'),
 ('13.服饰、家居与日常用品','家居与日常用品'):('日常生活起居','日常杂物'),
 ('13.服饰、家居与日常用品','服装与服饰'):('日常生活起居','服饰穿戴'),
 ('14.建筑、场所与交通出行','交通与出行'):('交通与出行','交通出行'),
 ('14.建筑、场所与交通出行','建筑与场所'):('居住与家居','房屋类型'),
 ('15.时间、数量与度量','数量、程度与度量'):('日常生活起居','数量与度量'),
 ('15.时间、数量与度量','时间与日期'):('日常生活起居','时间表达'),
 ('16.文化、艺术、宗教与体育','体育与娱乐休闲'):('娱乐与休闲','运动休闲'),
 ('16.文化、艺术、宗教与体育','文化、艺术与宗教'):('娱乐与休闲','艺术文学'),
 ('17.社会、人际与公共安全','公共安全与紧急情况'):('社会与公共事务','应急与安全'),
 ('17.社会、人际与公共安全','社会与人际关系'):('社会与公共事务','公共服务'),
}
BEC2L2 = {
 '01. 沟通与表达':'情感与思维认知|语言交流','02. 会议与协作':'工作与职业|办公场景',
 '03. 决策与判断':'工作与职业|办公场景','04. 计划与组织':'工作与职业|办公场景',
 '05. 执行与推进':'工作与职业|办公场景','06. 管理与领导':'工作与职业|职业岗位',
 '07. 人力与招聘':'工作与职业|求职发展','08. 绩效与反馈':'工作与职业|职场人际',
 '09. 财务与预算':'社会与公共事务|经济与金融','10. 商务交易与合同':'社会与公共事务|经济与金融',
 '11. 客户与市场':'工作与职业|商业运营','12. 销售与谈判':'工作与职业|商业运营',
 '13. 供应链与运营':'工作与职业|商业运营','14. 数据与报告':'工作与职业|技术工具',
 '15. 技术与办公':'工作与职业|技术工具','16. 法务与合规':'社会与公共事务|法律与规则',
 '17. 风险与危机':'社会与公共事务|应急与安全','18. 问题解决与改进':'工作与职业|办公场景',
 '19. 时间进度与变化':'日常生活起居|时间表达','20. 职业发展与学习':'学习与教育|教育阶段',
 '21. 职场关系与礼仪':'工作与职业|职场人际','22. 情绪与态度':'情感与思维认知|复杂情感',
 '23. 文件信息与沟通载体':'社会与公共事务|媒体与传播','24. 场所设施与物资':'居住与家居|房屋类型',
 '25. 交通差旅':'交通与出行|旅行度假','26. 数量程度与比较':'日常生活起居|数量与度量',
 '27. 性质状态与评价':'功能词与通用抽象词|性质属性','28. 抽象关系与逻辑':'功能词与通用抽象词|逻辑关系',
 '29. 其他职场综合':'工作与职业|行业领域',
}
POS2L2 = {'adj':'性质属性','adv':'程度范围','v':'通用动作','vt':'通用动作','vi':'通用动作',
          'n':'抽象概念','prep':'逻辑关系','conj':'逻辑关系','pron':'人称与指代','num':'数量与度量','int':'基础情绪'}

def is_garbage(name):
    if re.match(r'^\d+\s*[.．、]\s*(18|19|20|27|28|29)\s*[.．、]', name): return True
    return bool(re.match(r'^\d+\s*[.．、]', name) and ('性质' in name or '动作' in name or '抽象' in name))

def read_xinghun(book):
    import openpyxl
    f=('C:/Users/wangg/Desktop/单词本/六级词汇分类速查表_带例句.xlsx' if book.startswith('六级')
       else 'C:/Users/wangg/Desktop/单词本/雅思词汇分类速查表_带例句.xlsx')
    sn='形近词与同词不同形态' if book.startswith('六级') else '雅思形近词与同词不同形态'
    wb=openpyxl.load_workbook(f,read_only=True,data_only=True); out={}
    for r in wb[sn].iter_rows(min_row=2,values_only=True):
        rank=str(r[0] or '').strip(); en=str(r[3] or '').strip()
        if not en: continue
        t='形' if rank.startswith('形') else ('混' if rank.startswith('混') else None)
        if t and en.lower() not in out: out[en.lower()]=t
    wb.close(); return out

class Builder:
    def __init__(self): self.cats=[]; self.mods=[]; self.subs=[]; self.books=[]; self.cat_book={}
    def add_cat(self,name,book):
        ci=len(self.cats); self.cats.append([name,book]); self.cat_book[str(ci)]=book; return ci
    def add_mod(self,name,ci):
        mi=len(self.mods); self.mods.append([name,ci]); return mi
    def add_sub(self,name,mi):
        si=len(self.subs); self.subs.append([name,mi]); return si

def sem_sub(cat, l2, zh):
    """根据中文释义给语义三级名（仅在二级过大时使用）。"""
    text=(zh or '').replace(' ','')
    m=re.search(r'\b(n|v|vt|vi|adj|adv|prep|conj|pron|num|int)\.\s*',text)
    pos=m.group(1) if m else ''
    # 用中文高频词做语义细分
    rules=[
        ('人物与身份',[('亲属家庭',['父','母','家','亲','婚','儿','女','兄','弟','姐','妹']),
                      ('身份职业',['职','业','工','师','员','官','民','人','者','家'])]),
        ('人物',[('亲属家庭',['父','母','家','亲','婚','儿','女','兄','弟','姐','妹','祖','叔','姑','舅']),
                ('职业身份',['师','员','工','职','业','官','家','者','民','警','医','教','商','农']),
                ('人物称谓',['男','女','人','孩','童','老','少','青','婴','客','生','友','敌']),
                ('外貌特征',['貌','容','发','肤','色','高','矮','胖','瘦','美','丑']) ]),
        ('饮食与健康',[('食物饮品',['食','饮','菜','肉','果','米','面','茶','酒','奶','水']),
                      ('医疗健康',['医','药','病','症','治','疗','健康','医']),
                      ('身体部位',['头','手','脚','眼','心','肺','胃','身','体','腿','脑'])]),
        ('情感与思维认知',[('情绪情感',['情','情绪','爱','恨','怒','喜','悲','惧','忧']),
                        ('思考认知',['思','想','知','认','记','忆','理解','判断']),
                        ('言语表达',['说','话','语','言','表达','讲','谈','论'])]),
        ('自然与环境',[('动物植物',['动','物','花','草','树','木','鸟','鱼','虫']),
                     ('地理天气',['地','山','河','海','天','气','雨','风','雪'])]),
        ('社会与公共事务',[('法律政治',['法','律','政','治','国','权','罪','法']),
                        ('经济金融',['经','济','金','钱','银','贸','市','价','财']),
                        ('社会安全',['社','会','安','全','危','险','公共']) ]),
        ('日常生活起居',[('服饰穿戴',['衣','服','鞋','帽','裤','裙','穿']),
                       ('时间数量',['时','间','日','月','年','数','量','多','少']),
                       ('家居杂物',['家','具','器','用','品','物','工','具'])]),
        ('交通与出行',[('车辆道路',['车','路','道','驾','驶','交通','桥']),
                     ('旅行住宿',['旅','行','游','酒店','馆','游','览'])]),
        ('学习与教育',[('学校教育',['学','校','教','师','课','考','试','班']),
                     ('学科知识',['科','学','知','识','理','论','技术','工']) ]),
        ('工作与职业',[('职业岗位',['职','业','工','作','岗','位','员']),
                     ('商务运营',['商','务','贸','销','售','市','场','管'])]),
        ('娱乐与休闲',[('艺术文学',['艺','术','文','学','画','音乐','电影','书']),
                     ('运动休闲',['运','动','体','育','球','游戏','休闲']) ]),
        ('功能词与通用抽象词',[('性质状态',[' adj','性质','状态','特','征','好','坏','大','小']),
                          ('行为动作',['做','用','变','动','给','拿','走','来','产','生']),
                          ('抽象概念',['概','念','关','系','原','因','结','果','思','想','价','值'])]),
    ]
    bycat=dict(rules)
    for name,kws in bycat.get(cat,[]):
        for kw in kws:
            if kw.strip() in text: return name
    return {'adj':'性质状态','adv':'程度方式','v':'行为动作','vt':'行为动作','vi':'行为动作',
            'n':'事物概念','prep':'关系位置','conj':'逻辑关系','pron':'指代表达','num':'数量度量','int':'情绪表达'}.get(pos,'综合词义')

def classify_word(w, oc, om, book, xh):
    en, zh = w[0], w[2]
    if xh is not None:
        return ('同词不同形态' if xh.get(en.lower(),'混')=='形' else '形近易混词'), None
    if book=='BEC高级词汇' and oc in BEC2L2:
        c,l2=BEC2L2[oc].split('|'); return c,l2
    key=(oc,om)
    if key in OLD_CAT_MOD2L2: return OLD_CAT_MOD2L2[key]
    if is_garbage(oc):
        c0,s0=C.classify(en,zh); c=OLD2NEW.get(c0,'功能词与通用抽象词')
        l2=SUB2L2.get((c,s0))
        if not l2:
            m=re.search(r'\b(n|v|vt|vi|adj|adv|prep|conj|pron|num|int)\.\s*',zh or '')
            l2=POS2L2.get(m.group(1) if m else '','抽象概念')
        return c,l2
    c=OLD2NEW.get(oc,'功能词与通用抽象词')
    return c,None

def build():
    D=json.load(open(DUMP,encoding='utf-8'))
    words=D['words']; cats_old=D['cats']; mods_old=D['mods']; books_old=D['books']
    catBook_old={int(k):v for k,v in D['catBook'].items()}
    modcat=[m[1] for m in mods_old]
    word_book=[catBook_old.get(modcat[w[3]],'') for w in words]
    B=Builder(); word_mod=[-1]*len(words); word_sub=[-1]*len(words)

    # 1) 朗文原样恢复
    bname='朗文日常词汇'; bk=next(b for b in books_old if b['name']==bname)
    lm={}; lcat={}
    for ci in bk['cats']: lcat[ci]=B.add_cat(cats_old[ci],bname)
    for mi,m in enumerate(mods_old):
        if m[1] in lcat: lm[mi]=B.add_mod(m[0],lcat[m[1]])
    for i,w in enumerate(words):
        if word_book[i]==bname: word_mod[i]=lm.get(w[3],0)
    B.books.append({'name':bname,'cats':[lcat[ci] for ci in bk['cats']]})

    # 2) 其他书
    for bk in books_old:
        bname=bk['name']
        if bname=='朗文日常词汇': continue
        idxs=[i for i in range(len(words)) if word_book[i]==bname]
        if not idxs: continue
        xh=read_xinghun(bname) if '形近词与同词不同形态' in bname else None
        groups=defaultdict(list)   # (cat,l2) -> [word idx]
        for i in idxs:
            w=words[i]; mi=w[3]; ci=modcat[mi]
            c,l2=classify_word(w,cats_old[ci],mods_old[mi][0],bname,xh)
            if not l2: l2=sem_sub(c,l2,w[2])
            groups[(c,l2)].append(i)
        # 合并过小二级到同类最大项
        by_cat=defaultdict(list)
        for (c,l2),v in groups.items(): by_cat[c].extend(v)
        for c in list(by_cat):
            if len(by_cat[c])<5:
                tgt=max((k for k in by_cat if k!=c and len(by_cat[k])>=5),key=lambda k:len(by_cat[k]),default=None)
                if tgt:
                    for (cc,l2),v in list(groups.items()):
                        if cc==c: groups[(tgt,l2)].extend(v); del groups[(cc,l2)]
                    del by_cat[c]
        # 同书同类内过小二级合并
        for (c,l2) in list(groups):
            if len(groups[(c,l2)])<5:
                tgt=max((l for (cc,l),v in groups.items() if cc==c and l!=l2 and len(v)>=5),default=None)
                if tgt: groups[(c,tgt)].extend(groups.pop((c,l2)))

        order={c:i for i,c in enumerate(CAT_NAMES)} if xh is None else {'同词不同形态':0,'形近易混词':1}
        cat2new={}
        for (c,l2) in sorted(groups,key=lambda k:(order.get(k[0],99),k[1])):
            ids=groups[(c,l2)]
            if c not in cat2new: cat2new[c]=B.add_cat(c,bname)
            ci=cat2new[c]
            if len(ids)<=50:
                mi=B.add_mod(l2,ci)
                for i in ids: word_mod[i]=mi
            elif xh is not None or bname in ('朗文日常词汇',):
                # 形近词书/朗文：用户要求少分类，保持大模块不分
                mi=B.add_mod(l2,ci)
                for i in ids: word_mod[i]=mi
            else:
                # 语义三级
                subs=defaultdict(list)
                for i in ids: subs[sem_sub(c,l2,words[i][2])].append(i)
                # 反复把 <5 的三级并入最大的三级组，直到全部 >=5（或只剩一个）
                while True:
                    tiny=[k for k in subs if len(subs[k])<5]
                    if not tiny or len(subs)<=1: break
                    big=max(subs,key=lambda k:len(subs[k]))
                    for k in tiny:
                        if k!=big: subs[big].extend(subs.pop(k))
                if len(subs)==1:
                    mi=B.add_mod(l2,ci)
                    for i in ids: word_mod[i]=mi
                else:
                    parent=B.add_mod(l2,ci)
                    for name,ii in sorted(subs.items(),key=lambda kv:-len(kv[1])):
                        si=B.add_sub(name,parent)
                        for i in ii: word_mod[i]=parent; word_sub[i]=si
        B.books.append({'name':bname,'cats':[cat2new[c] for c in sorted(cat2new,key=lambda c:order.get(c,99))]})

    # 未分配兜底
    fix=defaultdict(list)
    for i,w in enumerate(words):
        if word_mod[i]<0: fix[word_book[i]].append(i)
    for bkname,idlist in fix.items():
        bkobj=next((b for b in B.books if b['name']==bkname),None)
        if not bkobj or not bkobj['cats']: continue
        mi=B.add_mod('其他',bkobj['cats'][-1])
        for i in idlist: word_mod[i]=mi
    print('补分配词数',sum(len(v) for v in fix.values()))

    for b in B.books:
        for k,ci in enumerate(b['cats'],1):
            nm=re.sub(r'^\d{1,2}\s*[.．、]\s*','',B.cats[ci][0])
            B.cats[ci][0]='%02d. %s'%(k,nm)

    r={'cats':[c[0] for c in B.cats],'mods':B.mods,'subs':B.subs,
       'words':[[w[0],w[1],w[2],word_mod[i],w[4],w[5],word_sub[i]] for i,w in enumerate(words)],
       'books':B.books,'catBook':B.cat_book,'nmc':{}}
    for i,w in enumerate(words):
        assert all(r['words'][i][j]==w[j] for j in (0,1,2,4,5)),('词内容变化',i,w)
    leaf=Counter()
    modcnt=Counter(w[3] for w in r['words'])
    subcnt=Counter(w[6] for w in r['words'] if w[6]>=0)
    for mi,n in modcnt.items():
        if any(s[1]==mi for s in r['subs']): continue
        leaf[mi]=n
    print('词数',len(r['words']),'大类',len(r['cats']),'二级',len(r['mods']),'三级',len(r['subs']))
    print('二级>50(无三级):',sum(1 for v in leaf.values() if v>50),'叶子<5:',sum(1 for v in list(leaf.values())+list(subcnt.values()) if v<5))
    for b in r['books']:
        n=sum(modcnt.get(mi,0) for ci in b['cats'] for mi in range(len(B.mods)) if B.mods[mi][1]==ci)
        print(' ',b['name'],n,'词 /',len(b['cats']),'类')
    return r

def write_outputs(r):
    p=os.path.join(BASE,'wordquiz','words.js')
    open(p,'w',encoding='utf-8').write('const DATA='+json.dumps(r,ensure_ascii=False,separators=(',',':'))+';')
    print('写出',p)
    meta={k:r[k] for k in ('cats','mods','subs','books','catBook','nmc')}
    p=os.path.join(BASE,'jiciben-miniprogram','utils','meta.js')
    open(p,'w',encoding='utf-8').write('module.exports='+json.dumps(meta,ensure_ascii=False,separators=(',',':'))+';')
    print('写出',p)
    words=r['words']; n=len(words); parts=4; size=(n+parts-1)//parts
    for k in range(parts):
        seg=words[k*size:(k+1)*size]
        p=os.path.join(BASE,'jiciben-miniprogram','pkgWords%d'%k,'data.js')
        open(p,'w',encoding='utf-8').write('module.exports='+json.dumps(seg,ensure_ascii=False,separators=(',',':'))+';')
        print('写出',p,len(seg))

if __name__=='__main__':
    r=build()
    if '--write' in sys.argv: write_outputs(r)
