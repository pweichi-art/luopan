"""依 App 檔案內容算出版本號寫進 sw.js；內容沒變版本就不變，手機也就不會重新下載。"""
import hashlib, pathlib, re, sys

root = pathlib.Path(__file__).parent
sw = root / 'sw.js'
text = sw.read_text(encoding='utf-8')
files = re.findall(r"'\./([^']+)'", re.search(r"const FILES = \[(.*?)\];", text).group(1))

h = hashlib.sha256()
for name in files:
    h.update(name.encode())
    h.update((root / name).read_bytes())   # 檔案不存在會直接報錯，避免漏掉
version = h.hexdigest()[:8]

# App 用到卻沒列進 FILES 的 js，離線時會壞掉
unlisted = [p.name for p in root.glob('*.js') if p.name != 'sw.js' and p.name not in files]
if unlisted:
    sys.exit(f'這些檔案沒列進 sw.js 的 FILES：{unlisted}')

new = re.sub(r"const CACHE = 'luopan-[^']*';", f"const CACHE = 'luopan-{version}';", text)
if new != text:
    sw.write_text(new, encoding='utf-8', newline='\n')
print('version', version)
