# -*- coding: utf-8 -*-
"""从六级词汇 Excel 中提取「黄色词汇」sheet 的黄色高亮词，生成 yellow_words_raw.json。

用法：
    python sync_yellow_words.py "C:\\...\\六级词汇_A3双栏排名表 (version 1).xlsx"

说明：
- Excel 被其他程序占用时，请先复制一份再传入。
- 生成 wordquiz/yellow_words_raw.json 后，如需把新词固化进 App 词库（words.js），
  再由主 Agent 执行合并；日常增量更新直接在 App 首页点「选择六级词汇 Excel · 检查更新」即可。
"""
import sys, json, os
import openpyxl

def fill_rgb(cell):
    f = cell.fill
    if not f or f.fill_type != 'solid':
        return None
    try:
        return str(f.fgColor.rgb or '')
    except Exception:
        return None

def is_yellow(cell):
    rgb = fill_rgb(cell)
    if not rgb or len(rgb) < 8:
        return False
    r, g, b = int(rgb[2:4], 16), int(rgb[4:6], 16), int(rgb[6:8], 16)
    return r > 200 and g > 180 and b < 220   # FFFFF2CC / FFFFFF00 等黄色系

def extract(path):
    wb = openpyxl.load_workbook(path)
    name = '黄色词汇' if '黄色词汇' in wb.sheetnames else None
    if not name:
        for n in wb.sheetnames:
            ws0 = wb[n]
            for row in ws0.iter_rows(min_row=1, max_row=8):
                if any(str(c.value).strip() == '单词' for c in row):
                    name = n
                    break
            if name:
                break
    if not name:
        raise RuntimeError('未找到「黄色词汇」sheet')
    ws = wb[name]
    groups = []
    for r in range(1, min(ws.max_row, 8) + 1):
        for c in range(1, ws.max_column + 1):
            if str(ws.cell(r, c).value).strip() == '单词':
                groups.append(c)
    rows = []
    for r in range(2, ws.max_row + 1):
        for c in groups:
            en = ws.cell(r, c).value
            if en is None or str(en).strip() == '':
                continue
            wcell = ws.cell(r, c)
            if not is_yellow(wcell):
                continue
            rows.append({
                'rank': ws.cell(r, c - 1).value,
                'en': str(en).strip(),
                'ph': str(ws.cell(r, c + 1).value or '').strip(),
                'zh': str(ws.cell(r, c + 2).value or '').strip(),
                'row': r,
            })
    seen = set()
    uniq = []
    for x in rows:
        k = x['en'].lower()
        if k in seen:
            continue
        seen.add(k)
        uniq.append(x)
    return name, uniq

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    src = sys.argv[1]
    sheet, words = extract(src)
    out = {
        'sheet': sheet,
        'yellow_mark': 'word单元格 solid FFFFF2CC 黄色底纹',
        'columns': ['排名', '单词', '音标', '释义'],
        'count': len(words),
        'words': words,
    }
    here = os.path.dirname(os.path.abspath(__file__))
    dst = os.path.join(here, 'yellow_words_raw.json')
    with open(dst, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f'sheet={sheet} 提取 {len(words)} 个黄色词汇 -> {dst}')
