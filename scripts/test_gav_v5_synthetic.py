"""Candidate smoke; synthetic browser session; never exercises real authentication."""
import os,re,pathlib
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 options={'headless':True,'args':['--no-sandbox']}
 if os.environ.get('CHROMIUM_EXECUTABLE'): options['executable_path']=os.environ['CHROMIUM_EXECUTABLE']
 b=p.chromium.launch(**options)
 page=b.new_page(viewport={'width':390,'height':844})
 errors=[]
 page.on("pageerror",lambda e: errors.append(str(e)))
 def route(r):
  u=r.request.url
  if not u.startswith("https://gav.test/"): return r.abort()
  name=u.removeprefix("https://gav.test/").split('?')[0]
  path=ROOT/(name or 'index.html')
  if name in ('','index.html'):
   html=path.read_text().replace('class="gav-auth-pending"','data-synthetic-session="true"')
   html=re.sub(r'<script[^>]*src="(?:https:[^"]+|podcast-auth.js[^"]*|audio-protection.js[^"]*)"[^>]*></script>','',html)
   return r.fulfill(status=200,content_type='text/html',body=html)
  if path.is_file():
   c={'js':'application/javascript','css':'text/css','json':'application/json'}.get(path.suffix[1:],'application/octet-stream')
   return r.fulfill(status=200,content_type=c,body=path.read_bytes())
  return r.abort()
 page.route("**/*",route)
 page.goto("https://gav.test/")
 page.wait_for_function("window.GAV_APP && document.querySelectorAll('.series-card').length===3")
 assert page.evaluate("GAV_APP.manifest.series.reduce((n,s)=>n+(s.items?.length||s.itemCount),0)")==45
 assert page.evaluate("Object.keys(GAV_APP.manifest.durations).length")==45
 assert page.locator("#studyTitle").count()==1
 page.evaluate("GAV_APP.storage.set('psp-01',{completed:true,position:0});GAV_APP.storage.set('psp-01',{completed:false,position:12})")
 assert page.evaluate("GAV_APP.storage.get('psp-01').completed && GAV_APP.storage.seriesStats(GAV_APP.manifest.series[2]).completed===1")
 page.evaluate("document.querySelector('#globalSearch').value='comunicacao';document.querySelector('#globalSearch').dispatchEvent(new Event('input'))")
 assert page.locator('.global-result').count()>0
 page.evaluate("GAV_APP.openSeries('1')")
 page.wait_for_selector('#seriesAudio',state='attached')
 assert page.locator('#episodeList audio').count()==1
 assert page.locator('#episodeLearning').text_content().find('pendente')>=0
 assert page.locator('#seekBack').count()==1 and page.locator('#seekForward').count()==1
 assert page.locator('#studySummary').text_content().startswith('1 de 45 concluídos')
 page.evaluate("document.querySelector('#speedSeries').value='1.5';document.querySelector('#speedSeries').dispatchEvent(new Event('change'))")
 assert page.evaluate("document.querySelector('#seriesAudio').playbackRate")==1.5
 assert page.locator('[data-filter=all]').get_attribute('aria-pressed')=='true'
 page.evaluate("GAV_APP.openSeries('3');GAV_APP.openSeries('2')")
 page.wait_for_timeout(500)
 assert page.locator('#seriesAudio').count()==1 and page.locator('#pspSharedAudio').count()==0
 page.evaluate("GAV_APP.openSeries('3')")
 page.wait_for_selector('#pspSharedAudio',state='attached')
 assert page.locator('.psp-card').count()==10
 assert page.locator('#episodeList audio').count()==1
 assert not errors,errors
 print("PASS: 45 ids, PSP completion monotone and summary, accent-insensitive global search, single rendered audio, playback speed, aria-pressed, rapid navigation, 10 PSP cards (synthetic 390px browser)")
 b.close()
