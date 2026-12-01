# 生成三端共用的内置词典数据包：ECDICT(权威) + WordNet(近反义) + 词根 + 辨析 + GPT单词书(词源/助记/小故事)
# 输出：网页版 wordquiz/dictdata.js；小程序 4 个分包各一份
import csv, json, re, collections, os, sys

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


# ---------- GPT 单词书：按板块标题切分，只留权威稀缺板块 ----------
SEC_KEYS = [
    ('origin', ('发展历史', '文化背景', '历史发展', '发展历史和文化背景', '词源', ' History', 'Cultural', '文化背景和历史')),
    ('root', ('词根分析', '词根词源', '词根词缀', 'Root Analysis', 'Root')),
    ('affix', ('词缀分析', '前缀', '后缀', 'Affix', 'Prefix')),
    ('memory', ('记忆辅助', '记忆方法', '记忆技巧', '记忆窍门', 'Memory')),
    ('story', ('小故事', '故事', 'Story')),
]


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
    out = []
    LABEL = {'origin': '词源与文化', 'root': '词根', 'affix': '词缀', 'memory': '助记', 'story': '小故事'}
    for key in ('origin', 'root', 'affix', 'memory', 'story'):
        vals = blocks.get(key) or []
        s = ' '.join(vals)
        s = re.sub(r'\s+', ' ', s).strip()
        if s:
            out.append(LABEL[key] + '｜' + s[:100])
        if sum(len(x) for x in out) > 320:
            break
    return ' ‖ '.join(out)[:340]


g4 = {}
for line in open(SRC + '/g4_gptwords.json', encoding='utf-8'):
    line = line.strip()
    if line:
        o = json.loads(line)
        g4[o['word'].strip().lower()] = clean_gpt(o['content'])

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
        pl = [(p[0], p[1]) for p in phrases[w] if p[0] != w][:1]
        if pl:
            o['p'] = pl
    n = g4.get(w) or g4.get(norm(w))
    if n:
        o['n'] = n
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
    return (f'// 记词本内置词典数据 分片{idx}｜ECDICT(MIT) + WordNet(Princeton) + GPT单词书(CC BY-SA 4.0)\n'
            f'(function(r,f){{var d=f();if(typeof module!=="undefined"&&module.exports)module.exports=d;'
            f'else r.{global_name}=Object.assign(r.{global_name}||{{}},d);}})'
            f'(typeof self!=="undefined"?self:this,function(){{return {body};}});\n')


os.makedirs(BASE + '/wordquiz', exist_ok=True)
for i, sh in enumerate(shards):
    code = js_wrap(sh, 'JC_DICT', i)
    open(f'{BASE}/wordquiz/dictdata{i}.js', 'w', encoding='utf-8').write(code)
    print(f'网页分片{i}: {len(code)} 字节, {len(sh)} 词')

for i, sh in enumerate(shards):
    d = f'{BASE}/jiciben-miniprogram/pkgDict{i}'
    os.makedirs(d + '/pages/blank', exist_ok=True)
    code = js_wrap(sh, 'JC_DICT', i)
    open(f'{d}/dict.js', 'w', encoding='utf-8').write(code)
    # 分包页面
    open(f'{d}/pages/blank/blank.js', 'w', encoding='utf-8').write('Page({});\n')
    open(f'{d}/pages/blank/blank.json', 'w', encoding='utf-8').write('{}\n')
    open(f'{d}/pages/blank/blank.wxml', 'w', encoding='utf-8').write('<view/>\n')
    print(f'小程序分包{i}: {len(code)} 字节')

total = sum(os.path.getsize(f'{BASE}/wordquiz/dictdata{i}.js') for i in range(SHARDS))
print('总数据体积:', total, '字节 =', round(total / 1024 / 1024, 2), 'MB')
print('词条数:', len(data), '| 有英英释义:', sum(1 for v in data.values() if 'e' in v),
      '| 有GPT内容:', sum(1 for v in data.values() if 'n' in v))
json.dump({w: data[w] for w in ('subsidy', 'raisin', 'outfit', 'raise') if w in data},
          open(f'{BASE}/.workbuddy/dict_sample_final.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
