import json, sys
sys.stdout.reconfigure(encoding='utf-8', errors='replace')

sql_path = r'D:\VibeCoding\Claude\高项备考打卡网站\supabase\schema.sql'
raw = open(sql_path, 'rb').read()
# locate clean original tail marker written by Write tool in UTF-8
marker = '-- 完成！可以在 Table Editor 里看到这两张表，且每行都有 user_id。'.encode('utf-8')
idx = raw.find(marker)
assert idx != -1, 'clean marker not found'
clean = raw[:idx + len(marker)].decode('utf-8') + '\n\n-- Reload PostgREST schema cache so new tables are found immediately\nnotify pgrst, \'reload schema\';\n'
open(sql_path, 'w', encoding='utf-8', newline='\n').write(clean)
# verify round-trip
open(sql_path, encoding='utf-8').read()

out = r'D:\VibeCoding\Claude\高项备考打卡网站\data\supabase-sql.js'
open(out, 'w', encoding='utf-8', newline='\n').write(
    '// Embedded schema SQL matching supabase/schema.sql (for one-click copy in UI)\nwindow.GK_SUPABASE_SQL = ' + json.dumps(clean, ensure_ascii=False) + ';\n'
)
print('Clean UTF-8 schema.sql bytes:', len(clean.encode('utf-8')), 'supabase-sql.js written OK')
