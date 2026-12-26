"""Prepare strictly non-production fixture for Lighthouse. No live login or real audio."""
import pathlib,re,shutil,sys
root=pathlib.Path(__file__).resolve().parents[1]; out=pathlib.Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
safe=['app.js','content-manifest.js','psp.js','psp-cards.json','player-v5.js','learning-v5.js','a11y-v4.js','styles.css','psp.css','learning-v4.css','assets-v4.css','podcast-auth.css']
for name in safe: shutil.copyfile(root/name,out/name)
for folder,glob in [('assets/img','*'),('assets','psp-*.svg')]:
 for path in (root/folder).glob(glob):
  if not path.is_file():continue
  dest=out/path.relative_to(root);dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(path,dest)
h=(root/'index.html').read_text()
h=h.replace('class="gav-auth-pending"','data-synthetic-session="true"')
h=re.sub(r'<script[^>]*src="(?:https:[^"]+|podcast-auth.js[^"]*|audio-protection.js[^"]*)"[^>]*></script>','',h)
h=h.replace('<head>','<head><script>localStorage.setItem("gav:v4:onboard-done","1")</script>',1)
# Prevent unintended network resource loads. Local server is isolated to loopback.
h=h.replace('<head>','<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src \'self\' data:; style-src \'self\' \'unsafe-inline\'; script-src \'self\' \'unsafe-inline\'; connect-src \'self\'; media-src \'self\'; font-src \'self\' data:; base-uri \'none\'; form-action \'none\'">',1)
(out/'index.html').write_text(h)
print("PREPARED: synthetic candidate page, no auth scripts, no audio, loopback only")
