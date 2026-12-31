import os, sys, json
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '_vendor'))
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
from pypdf import PdfReader

PDF_PATH = r'D:\VibeCoding\Claude\软考高项-信息系统项目管理师\02_考纲与教材\4625 软考高级信息系统项目管理师教程（第4版）.pdf'

reader = PdfReader(PDF_PATH, strict=False)
if reader.is_encrypted:
    print('encrypted -> trying empty password:', reader.decrypt(''))
print('pages:', len(reader.pages))

outline_items = []
def walk(items, depth=0):
    for it in items:
        if isinstance(it, list):
            walk(it, depth + 1)
        else:
            title = getattr(it, 'title', str(it))
            try:
                pg = reader.get_destination_page_number(it) + 1
            except Exception:
                pg = None
            outline_items.append({'depth': depth, 'title': title, 'page': pg})

try:
    walk(reader.outline)
except Exception as e:
    print('outline err:', e)

print('outline items:', len(outline_items))
for o in outline_items[:80]:
    print(' ' * o['depth'] * 2, o['page'], o['title'][:60])

# save full outline to json for inspection
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pdf_outline_raw.json')
json.dump(outline_items, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('saved raw outline to', out)
