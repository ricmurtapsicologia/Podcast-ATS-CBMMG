"""Candidate-only responsive and accessibility checks with isolated synthetic session."""
import io,json,pathlib,re,wave
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
AS=ROOT/'node_modules'/'axe-core'/'axe.min.js'
audio=io.BytesIO()
with wave.open(audio,'wb') as w:
 w.setnchannels(1);w.setsampwidth(2);w.setframerate(8000);w.writeframes(b'\0\0'*24000)
SAFE={'index.html','app.js','content-manifest.js','psp.js','psp-cards.json','player-v5.js','learning-v5.js','a11y-v4.js','styles.css','psp.css','learning-v4.css','assets-v4.css','podcast-auth.css'}
def route(r):
 u=r.request.url
 if not u.startswith('https://gav.test/'): return r.abort()
 name=u.split('https://gav.test/',1)[1].split('?')[0] or 'index.html'
 if name=='index.html':
  h=(ROOT/name).read_text()
  h=h.replace('class="gav-auth-pending"','data-synthetic-session="true"')
  h=re.sub(r'<script[^>]*src="(?:https:[^"]+|podcast-auth.js[^"]*|audio-protection.js[^"]*)"[^>]*></script>','',h)
  return r.fulfill(status=200,content_type='text/html',body=h)
 if name.startswith('assets/audio/'): return r.fulfill(status=200,content_type='audio/wav',body=audio.getvalue())
 if name not in SAFE and not re.fullmatch(r'assets/(?:img/[a-zA-Z0-9.-]+|psp-[a-zA-Z0-9.-]+\.svg)',name): return r.abort()
 path=ROOT/name
 if path.is_file():
  types={'.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'}
  return r.fulfill(status=200,content_type=types.get(path.suffix,'application/octet-stream'),body=path.read_bytes())
 return r.abort()
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 for width in [320,360,390,768,1280]:
  page=b.new_page(viewport={'width':width,'height':850},device_scale_factor=1)
  page.add_init_script("localStorage.setItem('gav:v4:onboard-done','1')")
  page.route('**/*',route)
  page.goto('https://gav.test/')
  page.wait_for_function("window.GAV_APP && document.querySelectorAll('.series-card').length===3")
  for state in ['home','study','series1','series1_details','psp','psp_details']:
   if state=='study':
    page.locator('.study-history summary').click()
   elif state in ['series1','series1_details','psp','psp_details']:
    page.evaluate(f"GAV_APP.openSeries('{1 if state.startswith('series1') else 3}')")
    page.wait_for_selector('#seriesAudio' if state.startswith('series1') else '#pspSharedAudio',state='attached')
    if state.endswith('details'):
     page.locator('.learning-details summary').click()
   page.wait_for_timeout(100)
   overflow=page.evaluate('Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-innerWidth')
   page.add_script_tag(path=str(AS))
   axe=page.evaluate("async()=>{let r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});return r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.length}));}")
   results.append({'width':width,'state':state,'overflow_px':overflow,'violations':axe})
  page.close()
 b.close()
print("SYNTHETIC_UI_RESULTS "+json.dumps(results,separators=(',',':')))
bad=[r for r in results if r['overflow_px']>1 or any(v['impact'] in ('critical','serious') for v in r['violations'])]
assert not bad, f"{len(bad)} synthetic viewport/state combinations have overflow or serious/critical axe violations"
print("PASS: synthetic responsiveness and axe (30 state/viewport combinations); real authentication and human WCAG verification excluded.")
