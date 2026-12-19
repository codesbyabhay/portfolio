import json, re, subprocess, tempfile, shutil, unittest
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit,unquote
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'_site'
class Scanner(HTMLParser):
 def __init__(self):super().__init__();self.links=[];self.ids=[];self.forms=[];self.inputs=[];self.headers=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if 'id' in a:self.ids.append(a['id'])
  if tag in ('a','link','script','img'):
   href=a.get('href') or a.get('src')
   if href:self.links.append((tag,href,a))
  if tag=='form':self.forms.append(a)
  if tag in ('input','textarea'):self.inputs.append(a)
  if tag=='h1':self.headers.append(tag)
def scan(path):
 s=Scanner();s.feed(path.read_text());return s
class SiteTests(unittest.TestCase):
 def test_pages_and_links(self):
  self.assertEqual(len(list(OUT.glob('*.html'))),11)
  for page in list(OUT.glob('*.html'))+list((OUT/'admin').glob('*.html')):
   s=scan(page); self.assertEqual(len(s.ids),len(set(s.ids)),str(page))
   self.assertEqual(len(s.headers),1,str(page))
   for tag,href,attrs in s.links:
    if href.startswith(('https://','mailto:','#')):continue
    if href.startswith('/portfolio/'):target=OUT/unquote(urlsplit(href).path.removeprefix('/portfolio/'))
    else:target=(page.parent/unquote(urlsplit(href).path)).resolve()
    if target.is_dir():target=target/'index.html'
    self.assertTrue(target.is_file(),f'{page.name}: {href}')
  self.assertEqual(len(list(ROOT.glob('**/*.css')))-len(list(OUT.glob('**/*.css'))),1)
 def test_social_directory(self):
  s=scan(OUT/'social-links.html')
  expected=[x['url'] for x in json.loads((ROOT/'data/social-links.json').read_text())['items']]
  actual=[href for tag,href,a in s.links if tag=='a' and a.get('aria-label','').startswith('Visit ')]
  self.assertCountEqual(expected,actual);self.assertEqual(len(actual),len(set(actual)))
  for href in actual:self.assertTrue(href.startswith('https://'))
 def test_meta(self):
  for page in OUT.glob('*.html'):
   text=page.read_text()
   self.assertIn('rel="canonical" href="https://codesbyabhay.github.io/portfolio/',text)
   self.assertIn('name="description"',text);self.assertIn('property="og:title"',text)
  self.assertIn('href="/portfolio/index.html"',(OUT/'404.html').read_text())
  self.assertNotIn('admin/',(OUT/'sitemap.xml').read_text())
 def test_contact_resume(self):
  p=json.loads((ROOT/'data/profile.json').read_text())
  s=scan(OUT/'contact.html')
  self.assertIn('data-contact-form',s.forms[0])
  self.assertEqual(s.forms[0]['method'],'POST')
  self.assertEqual({x['name'] for x in s.inputs if 'required' in x},{'name','email','message'})
  self.assertNotIn('formsubmit.co',(OUT/'contact.html').read_text())
  self.assertIn('assets/js/contact.js',(OUT/'contact.html').read_text())
  self.assertTrue((OUT/'admin/inbox.html').is_file())
  self.assertFalse((OUT/'oauth-worker').exists())
  f=OUT/p['resume'].removeprefix('/portfolio/').removeprefix('/')
  self.assertTrue(f.read_bytes().startswith(b'%PDF-'))
 def test_studio_layout_and_motion(self):
  home=(OUT/'index.html').read_text()
  for name in ('studio-hero','portrait-orbit','work-grid','focus-layout','skill-matrix','journey-grid','home-social'):
   self.assertIn(name,home)
  self.assertEqual(home.count('data-project-image'),sum(1 for x in json.loads((ROOT/'data/projects.json').read_text())['items'] if x['featured']))
  self.assertEqual(home.count('class="social-copy"'),sum(1 for x in json.loads((ROOT/'data/social-links.json').read_text())['items'] if x['homeFeatured']))
  for page in OUT.glob('*.html'):
   self.assertIn('class="public-site page-',page.read_text())
  css=(ROOT/'assets/css/style.css').read_text()
  self.assertIn('@keyframes studioAirFloat',css)
  self.assertIn('--studio-float-distance',css)
  self.assertIn('prefers-reduced-motion:reduce',css)
  js=(ROOT/'assets/js/main.js').read_text()
  self.assertIn('pointerleave',js)
  self.assertIn('prefers-reduced-motion: no-preference',js)
  admin=(OUT/'admin/index.html').read_text()
  self.assertIn('inbox.html',admin)
  self.assertGreaterEqual(admin.count('<svg'),11)
 def test_cms_config(self):
  c=json.loads((ROOT/'admin/config.yml').read_text())
  self.assertEqual(c['backend']['repo'],'codesbyabhay/portfolio')
  self.assertEqual(len(c['collections']),11)
  for col in c['collections']:
   self.assertTrue((ROOT/col['files'][0]['file']).is_file())
 def test_crud_roundtrip_and_validation(self):
  with tempfile.TemporaryDirectory() as td:
   tmp=Path(td)/'repo'
   shutil.copytree(ROOT,tmp,ignore=shutil.ignore_patterns('_site','__pycache__','vendor','.git'))
   f=tmp/'data/projects.json'
   original=json.loads(f.read_text());items=original['items']
   example=items[0].copy() if items else {'title':'Test','category':'Test','shortDescription':'Test','fullDescription':'Test','technologies':[]}
   example.update(id='qa-test-project',slug='qa-test-project',title='QA test create',featured=True)
   def build():
    return subprocess.run(['python',str(tmp/'scripts/build.py')],capture_output=True,text=True)
   def write(): f.write_text(json.dumps(original))
   items.append(example);write();self.assertEqual(build().returncode,0)
   self.assertIn('QA test create',(tmp/'_site/projects.html').read_text())
   self.assertIn('QA test create',(tmp/'_site/index.html').read_text())
   example['title']='QA test update <script>alert(1)</script>';write();self.assertEqual(build().returncode,0)
   result=(tmp/'_site/projects.html').read_text();self.assertIn('QA test update &lt;script&gt;',result);self.assertNotIn('<script>alert(1)</script>',result)
   example['repositoryUrl']='javascript:alert(1)';write();self.assertNotEqual(build().returncode,0)
   items.pop();write();self.assertEqual(build().returncode,0)
   self.assertNotIn('QA test update',(tmp/'_site/projects.html').read_text())
if __name__=='__main__':unittest.main()
