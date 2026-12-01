# 内置词典数据生成 v2：在 v1 基础上补齐 例句(2条带中文) / 派生词(同根词) / 词组(2条) / 音标
# 数据源：ECDICT(MIT) + WordNet(Princeton) + ECDICT wordroot/resemble + GPT单词书(CC BY-SA 4.0)
import csv, json, re, collections, os

BASE = 'C:/Users/wangg/WorkBuddy/2026-11-17-21-19-50'
SRC = 'C:/Users/wangg/AppData/Local/Temp/dictsrc'
csv.field_size_limit(10 ** 9)
our = json.load(open(SRC + '/our_words.json', encoding='utf-8'))
simpleset = set(w for w in our if re.fullmatch(r'[a-z]+', w))


def norm(w):
    return re.sub(r'\s+', ' ', w.replace('(', '').replace(')', '')).strip()


# ---------- ECDICT ----------
ec, phrases = {}, collections.defaultdict(list)
with open(SRC + '/ec_ecdict.csv', encoding='utf-8', newline='') as f:
    for row in csv.DictReader(f):
        w = row['word'].strip().lower()
        ec[w] = row
        if ' ' in w and len(w) <= 28 and row['translation'].strip():
            for t in set(re.findall(r'[a-z]+', w)):
                if t in simpleset and t != w:
                    phrases[t].append((w, row['translation'].split('\n')[0][:50]))

# ---------- resemble ----------
res = {}
for g in re.split(r'\n(?=% )', open(SRC + '/ec_resemble.txt', encoding='utf-8').read()):
    if not g.startswith('% '):
        continue
    head, _, body = g.partition('\n')
    body = body.strip()
    if body:
        for w in [x.strip().lower() for x in head[2:].split(',')]:
            res.setdefault(w, body[:320])

# ---------- wordroot ----------
roots = json.load(open(SRC + '/ec_wordroot.txt', encoding='utf-8'))
ex_index = collections.defaultdict(list)
for k, v in roots.items():
    for e in v.get('example', []):
        ex_index[str(e).lower()].append(k)


def root_derivs(w):
    """同根词 / 派生词：从 wordroot 的 example 中取同词根的其他单词"""
    out = []
    for k in ex_index.get(w, [])[:2]:
        for e in roots[k].get('example', [])[:8]:
            e = str(e).lower().strip()
            if e and e != w and e not in out:
                out.append(e)
            if len(out) >= 6:
                break
        if len(out) >= 6:
            break
    return out


# ---------- WordNet ----------
def load_index(name):
    m = collections.defaultdict(list)
    for line in open(f'{SRC}/WordNet-3.0/dict/index.{name}', encoding='latin-1'):
        p = line.split()
        if len(p) < 6 or p[1] not in ('n', 'v', 'a', 'r', 's'):
            continue
        n_ptr, n_syn = int(p[3]), int(p[2])
        try:
            m[p[0].lower()].extend(int(x) for x in p[6 + n_ptr:6 + n_ptr + n_syn])
        except Exception:
            pass
    return m


def load_data(name):
    d = {}
    for line in open(f'{SRC}/WordNet-3.0/dict/data.{name}', encoding='latin-1'):
        if not line[:1].isdigit():
            continue
        t = line.split()
        try:
            wc = int(t[3], 16)
            lemmas = [re.sub(r'\(.*\)', '', t[4 + 2 * i]).replace('_', ' ').strip().lower() for i in range(wc)]
            pc = int(t[4 + 2 * wc])
            ptrs = [(t[5 + 2 * wc + 3 * i], t[6 + 2 * wc + 3 * i], t[7 + 2 * wc + 3 * i]) for i in range(pc)]
            d[t[0]] = (lemmas, ptrs)
        except Exception:
            pass
    return d


idx, dat = {}, {}
for pos, name in (('n', 'noun'), ('v', 'verb'), ('a', 'adj'), ('r', 'adv')):
    idx[pos], dat[pos] = load_index(name), load_data(name)


def syn_ant(w):
    syn, ant = [], []
    for pos in ('n', 'v', 'a', 'r'):
        for off in (idx[pos].get(w) or [])[:2]:
            rec = dat[pos].get(str(off))
            if not rec:
                continue
            lemmas, ptrs = rec
            for l in lemmas:
                if l and l != w and l not in syn:
                    syn.append(l)
            for sym, to, st in ptrs:
                if sym != '!':
                    continue
                try:
                    src = int(st[:2], 16)
                except Exception:
                    src = 0
                if src == 0 or (src - 1 < len(lemmas) and lemmas[src - 1] == w):
                    tg = dat[pos].get(to)
                    if tg:
                        for l in tg[0]:
                            if l and l != w and l not in ant:
                                ant.append(l)
    return syn[:5], ant[:3]


# ---------- GPT 单词书：切板块，提取 例句 / 派生词 / 词源 / 词根 / 词缀 / 助记 / 小故事 ----------
SEC_KEYS = [
    ('example', ('列举例句', '例句', 'Example')),
    ('origin', ('发展历史', '文化背景', '历史发展', '发展历史和文化背景', '词源', ' History', 'Cultural', '文化背景和历史')),
    ('root', ('词根分析', '词根词源', '词根词缀', 'Root Analysis', 'Root')),
    ('affix', ('词缀分析', '前缀', '后缀', 'Affix', 'Prefix')),
    ('memory', ('记忆辅助', '记忆方法', '记忆技巧', '记忆窍门', 'Memory')),
    ('story', ('小故事', '故事', 'Story')),
]
LABEL = {'origin': '词源与文化', 'root': '词根', 'affix': '词缀', 'memory': '助记', 'story': '小故事'}


def split_en_zh(s):
    """把 '1. xxx 中文' / '1. "xxx" - 中文' / '1. xxx（中文）' 拆成英文/中文"""
    s = s.strip()
    m = re.match(r'^\d+\s*[\.\)、]\s*(.+)', s)
    if not m:
        return None
    s = m.group(1).strip()
    cjk = re.search(r'[\u3400-\u9fff]', s)
    if not cjk:
        en, zh = s, ''
    else:
        en, zh = s[:cjk.start()], s[cjk.start():]
    en = en.strip().strip('"').strip('"').strip('‘').strip('’').strip('-').strip()
    en = re.sub(r'[（(]\s*$', '', en).strip()  # 去掉尾部残留的中文/英文左括号
    en = re.sub(r'\s+', ' ', en)[:95]
    zh = zh.strip().strip('（').strip('）').strip('(').strip(')').strip().strip('-').strip()
    zh = re.sub(r'\s+', ' ', zh)[:55]
    return [en, zh] if en else None


def clean_gpt(text):
    lines = [x.strip() for x in text.split('\n')]
    blocks = collections.OrderedDict()
    cur = None
    for line in lines:
        if not line:
            continue
        found = None
        flat = line.replace('#', '').replace('*', '').strip()
        for key, kws in SEC_KEYS:
            if any(kw in flat for kw in kws) and len(flat) < 30:
                found = key
                break
        if found:
            cur = found
            blocks[cur] = []
        elif cur:
            blocks[cur].append(line)
    # note: 词源/词根/词缀/助记/小故事
    out = []
    for key in ('origin', 'root', 'affix', 'memory', 'story'):
        vals = blocks.get(key) or []
        s = re.sub(r'\s+', ' ', ' '.join(vals)).strip()
        if s:
            out.append(LABEL[key] + '｜' + s[:100])
        if sum(len(x) for x in out) > 320:
            break
    note = ' ‖ '.join(out)[:340]
    # examples: 列举例句 2 条
    examples = []
    for line in (blocks.get('example') or []):
        ex = split_en_zh(line)
        if ex:
            examples.append(ex)
        if len(examples) >= 2:
            break
    return note, examples


g4 = {}
g4_ex = {}
for line in open(SRC + '/g4_gptwords.json', encoding='utf-8'):
    line = line.strip()
    if line:
        o = json.loads(line)
        w = o['word'].strip().lower()
        note, ex = clean_gpt(o['content'])
        g4[w] = note
        if ex:
            g4_ex[w] = ex

# ---------- 组装 ----------
def split_def(s):
    return [x for x in re.split(r'\\n|\n', s) if x.strip()]


data = {}
for w in our:
    r = ec.get(w) or ec.get(norm(w))
    o = {}
    if r:
        ds = split_def(r['definition'])[:3]
        if ds:
            o['e'] = [x[:100] for x in ds]
        if r['exchange'].strip():
            o['x'] = r['exchange'][:80]
        ph = r.get('phonetic', '').strip()
        if ph:
            o['ph'] = ph[:40]
        tg = ' '.join(x for x in (r['tag'], 'C' + r['collins'] if r['collins'] else '', 'O' if r['oxford'] else '') if x)
        if tg:
            o['g'] = tg
    if w in simpleset:
        s, a = syn_ant(w)
        if s:
            o['s'] = s
        if a:
            o['a'] = a
        if w in res:
            o['v'] = res[w]
        rts = []
        for k in ex_index.get(w, [])[:2]:
            rts.append(k + '｜' + roots[k].get('meaning', '')[:40])
        if rts:
            o['r'] = rts
        dw = root_derivs(w)
        if dw:
            o['dw'] = dw
        pl = [(p[0], p[1]) for p in phrases[w] if p[0] != w][:2]
        if pl:
            o['p'] = pl
    n = g4.get(w) or g4.get(norm(w))
    if n:
        o['n'] = n
    ex = g4_ex.get(w) or g4_ex.get(norm(w))
    if ex:
        o['j'] = ex
    if o:
        data[w] = o

# ---------- 分片输出 ----------
SHARDS = 6
shards = [{} for _ in range(SHARDS)]
for w in sorted(data):
    h = 0
    for c in w.encode('utf-8'):
        h = (h * 31 + c) & 0x7fffffff
    shards[h % SHARDS][w] = data[w]


def js_wrap(obj, global_name, idx):
    body = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
    return ('// 记词本内置词典数据 分片%d｜ECDICT(MIT) + WordNet(Princeton) + GPT单词书(CC BY-SA 4.0)\n'
            '(function(r,f){var d=f();if(typeof module!=="undefined"&&module.exports)module.exports=d;'
            'else r.%s=Object.assign(r.%s||{},d);})'
            '(typeof self!=="undefined"?self:this,function(){return %s;});\n') % (idx, global_name, global_name, body)


os.makedirs(BASE + '/wordquiz', exist_ok=True)
total = 0
for i, sh in enumerate(shards):
    code = js_wrap(sh, 'JC_DICT', i)
    open(f'{BASE}/wordquiz/dictdata{i}.js', 'w', encoding='utf-8').write(code)
    d = f'{BASE}/jiciben-miniprogram/pkgDict{i}'
    os.makedirs(d + '/pages/blank', exist_ok=True)
    open(f'{d}/dict.js', 'w', encoding='utf-8').write(code)
    open(f'{d}/pages/blank/blank.js', 'w', encoding='utf-8').write('Page({});\n')
    open(f'{d}/pages/blank/blank.json', 'w', encoding='utf-8').write('{}\n')
    open(f'{d}/pages/blank/blank.wxml', 'w', encoding='utf-8').write('<view/>\n')
    total += len(code.encode('utf-8'))
    print(f'分片{i}: {round(len(code.encode("utf-8"))/1024,1)} KB, {len(sh)} 词')

print('总数据体积:', round(total / 1024 / 1024, 2), 'MB')
print('词条数:', len(data),
      '| 英英释义:', sum(1 for v in data.values() if 'e' in v),
      '| 例句:', sum(1 for v in data.values() if 'j' in v),
      '| 派生词:', sum(1 for v in data.values() if 'dw' in v),
      '| 词组:', sum(1 for v in data.values() if 'p' in v))
