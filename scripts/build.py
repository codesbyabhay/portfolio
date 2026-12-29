#!/usr/bin/env python3
"""Validate CMS JSON, then render static HTML. No dependencies outside Python."""
import argparse, html, json, re, shutil, sys
from urllib.parse import urlsplit, quote
from pathlib import Path, PurePosixPath
ROOT=Path(__file__).resolve().parents[1]
BASE='https://codesbyabhay.github.io/portfolio/'
PAGES=['index','about','projects','skills','services','experience','education','social-links','activity','contact','404']
PALETTES={'blue':'#2563eb','violet':'#6944d1','teal':'#087d7c'}
def e(value): return html.escape(str(value or ''),quote=True)
def t(value): return e(value).replace('\n','<br>')
def read(name): return json.loads((ROOT/'data'/f'{name}.json').read_text(encoding='utf-8'))
def fail(msg): raise ValueError(msg)
def web(value, label):
 if not value:return ''
 if not isinstance(value,str) or re.search(r'[\x00-\x20\\]',value):fail(f'{label}: invalid URL')
 u=urlsplit(value)
 if u.scheme!='https' or not u.hostname or u.username or u.password:fail(f'{label}: HTTPS URL required')
 return value
def asset(value,label,suffixes,remote=False):
 if not value: fail(f'{label}: missing asset')
 if value.startswith('https://'):
  if not remote:fail(f'{label}: choose an uploaded local file')
  return web(value,label)
 if re.search(r'[\x00-\x1f\\?#%]',value):fail(f'{label}: invalid asset path')
 rel=value.removeprefix('/portfolio/').removeprefix('/')
 p=PurePosixPath(rel)
 if not p.parts or p.parts[0]!='assets' or '..' in p.parts or p.suffix.lower() not in suffixes:fail(f'{label}: unsupported asset path/type')
 f=ROOT/rel
 if not f.is_file() or not f.resolve().is_relative_to(ROOT/'assets'):fail(f'{label}: file missing: {rel}')
 return quote(rel,safe='/.-_~')
IMG={'.jpg','.jpeg','.png','.webp','.gif','.avif'}
def local_image(value,label='image',remote=True):return asset(value,label,IMG,remote)
def list_or(x):return x or []
def validate_fields(fields, obj, loc):
 if not isinstance(obj,dict):fail(f'{loc}: expected object')
 for f in fields:
  n=f['name']; v=obj.get(n); kind=f['widget']; path=f'{loc}.{n}'
  if v is None or v=='':
   if f.get('required',True):fail(f'{path}: required')
   continue
  if kind=='object':validate_fields(f['fields'],v,path)
  elif kind=='list':
   if not isinstance(v,list):fail(f'{path}: expected list')
   if f.get('required') and not v:fail(f'{path}: must not be empty')
   for i,item in enumerate(v):
    if 'fields' in f:validate_fields(f['fields'],item,f'{path}[{i}]')
    elif not isinstance(item,str) or not item.strip():fail(f'{path}[{i}]: nonempty text required')
  elif kind=='boolean':
   if not isinstance(v,bool):fail(f'{path}: expected boolean')
  else:
   if not isinstance(v,str) or (f.get('required') and not v.strip()):fail(f'{path}: text required')
   if 'pattern' in f and not re.fullmatch(f['pattern'][0],v):fail(f'{path}: invalid format')
   if kind=='select' and v not in [x['value'] if isinstance(x,dict) else x for x in f['options']]:fail(f'{path}: invalid option')
def unique(values,label):
 if len(values)!=len(set(values)):fail(f'{label}: duplicate values')
def load():
 config=json.loads((ROOT/'admin/config.yml').read_text())
 d={}
 for col in config['collections']:
  f=col['files'][0]; n=f['name']; d[n]=read(n); validate_fields(f['fields'],d[n],n)
 p=d['profile']; s=d['settings']
 if not re.fullmatch(r'[A-Za-z0-9.!#$%&\'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}',p['email']):fail('profile.email: invalid email')
 web(p['website'],'profile.website')
 local_image(p['photo'],'profile.photo',False); asset(p['resume'],'profile.resume',{'.pdf'})
 if not (ROOT/p['resume'].removeprefix('/portfolio/').removeprefix('/')).read_bytes().startswith(b'%PDF-'):fail('profile.resume: expected PDF')
 unique([n['page'] for n in s['navigation']],'navigation')
 if set(d['pages'])!=set(PAGES):fail('Expected all 11 page definitions')
 projects=d['projects'].get('items') or []
 unique([x['id'] for x in projects],'project IDs');unique([x['slug'] for x in projects],'project slugs')
 for x in projects:
  for k in ('repositoryUrl','liveDemoUrl'):web(x.get(k),x['title']+'.'+k)
  if x.get('image'):local_image(x['image'],x['title'])
 links=d['social-links'].get('items') or []
 unique([x['url'] for x in links],'social profile URLs')
 for x in links:
  web(x['url'],x['name']); 
  if x.get('iconUrl'):local_image(x['iconUrl'],x['name']+' icon')
 for n in ('experience','education','certifications','activity'):
  for x in d[n].get('items') or []: web(x.get('url'),n+' URL')
 # Only trusted image/PDF formats can be published from the CMS upload folder.
 for f in (ROOT/'assets/uploads').rglob('*'):
  if f.is_symlink():fail('Symlinks in uploads are not allowed')
  if f.is_file() and f.name!='.gitkeep':
   if f.suffix.lower() not in IMG|{'.pdf'}:fail(f'Unsupported media file: {f.name}')
   if f.stat().st_size>25*1024*1024:fail(f'Media exceeds 25 MB: {f.name}')
   with f.open('rb') as stream: head=stream.read(32)
   ext=f.suffix.lower()
   valid=(ext=='.pdf' and head.startswith(b'%PDF-')) or (ext in {'.jpg','.jpeg'} and head.startswith(bytes([255,216,255]))) or (ext=='.png' and head.startswith(bytes([137,80,78,71,13,10,26,10]))) or (ext=='.gif' and head[:6] in (b'GIF87a',b'GIF89a')) or (ext=='.webp' and head[:4]==b'RIFF' and head[8:12]==b'WEBP') or (ext=='.avif' and head[4:8]==b'ftyp' and (b'avif' in head or b'avis' in head))
   if not valid:fail(f'Upload file type does not match its extension: {f.name}')
 return d,config
def page_url(k):return 'index.html' if k=='index' else k+'.html'
def link(label,href,cls='',ext=False,extra=''):
 return f'<a class="{e(cls)}" href="{e(href)}"{ " target=\"_blank\" rel=\"noopener noreferrer\"" if ext else ""}{extra}>{e(label)}</a>'
def tags(values):return '<div class="tag-list">'+''.join(f'<span class="tag">{e(x)}</span>' for x in list_or(values))+'</div>'
def icon(mark):return f'<span class="card-icon" aria-hidden="true">{e(mark)}</span>'
def empty(msg):return f'<p class="empty-state">{e(msg)}</p>'
def card(title,desc,extra='',mark=''):
 return f'<article class="card">{icon(mark) if mark else ""}<h3>{e(title)}</h3><p>{t(desc)}</p>{extra}</article>'
def grid(content):return f'<div class="grid">{content}</div>'
def section(title,body,href='',label='',muted=False):
 return f'<section class="section{" section-muted" if muted else ""}"><div class="container"><div class="section-head"><h2>{e(title)}</h2>{link(label+" →",href,"text-link") if href else ""}</div>{body}</div></section>'
class Site:
 def __init__(self,d):self.d=d;self.p=d['profile'];self.s=d['settings'];self.pages=d['pages']
 def items(self,n):return self.d[n].get('items') or []
 def photo(self,cls='portrait'):
  return f'<img class="{cls}" src="{local_image(self.p["photo"],remote=False)}" alt="{e(self.p["photoAlt"])}" width="520" height="520" fetchpriority="high">'
 def resume(self):return link('Download Resume ↓',asset(self.p['resume'],'resume',{'.pdf'}),'btn btn-outline',extra=' download')
 def mail(self):return 'mailto:'+self.p['email']
 def title(self,k):
  p=self.pages[k];return f'<section class="page-heading"><div class="container"><p class="eyebrow">{e(p.get("eyebrow"))}</p><h1>{e(p.get("heading") or p["title"])}</h1><p>{t(p.get("intro"))}</p></div></section>'
 def structured_data(self,k):
  if k not in ("index","about"):
   return ""

  p=self.p
  personal_platforms={"github","linkedin","instagram","youtube","facebook","x"}
  same_as=[
   item["url"] for item in self.items("social-links")
   if item["name"].casefold() in personal_platforms
  ]

  person={
   "@type":"Person",
   "@id":BASE+"about.html#person",
   "name":p["name"],
   "alternateName":p["brand"],
   "url":BASE+"about.html",
   "image":BASE+local_image(p["photo"],remote=False),
   "jobTitle":p["roles"],
   "description":p["heroIntro"] if k=="index" else p["summary"][0]
  }

  if same_as:
   person["sameAs"]=same_as

  if k=="index":
   data={
    "@context":"https://schema.org",
    "@graph":[
     {
      "@type":"WebSite",
      "@id":BASE+"#website",
      "url":BASE,
      "name":p["brand"],
      "publisher":{"@id":person["@id"]}
     },
     person
    ]
   }
  else:
   data={
    "@context":"https://schema.org",
    "@type":"ProfilePage",
    "@id":BASE+"about.html#profilepage",
    "url":BASE+"about.html",
    "name":self.pages[k]["title"],
    "mainEntity":person
   }

  payload=json.dumps(data,ensure_ascii=True).replace("<","\\u003c").replace(">","\\u003e").replace("&","\\u0026")
  return f'<script type="application/ld+json">{payload}</script>'
 def analytics_preferences(self):
  return '''
<section class="section" data-analytics-preferences
         aria-label="Analytics preferences" hidden>
  <div class="container">
    <div class="card">
      <h2>Privacy preferences</h2>
      <p>
        This website uses Google Analytics to understand visitor activity
        and improve the website experience. Limited cookieless measurement
        may occur before you make a choice. You can accept or decline
        analytics at any time.
      </p>
      <div class="button-row">
        <button type="button" class="btn btn-primary"
                data-analytics-accept>
          Accept Analytics
        </button>
        <button type="button" class="btn btn-outline"
                data-analytics-reject>
          Decline Analytics
        </button>
      </div>
      <p class="muted" data-analytics-status role="status">
        Analytics cookies are disabled until you grant permission.
      </p>
    </div>
  </div>
</section>
'''
 def base(self,k,body):
  p=self.p; pg=self.pages[k]; current=BASE+('' if k=='index' else page_url(k))
  nav=''.join(link(n['label'],page_url(n['page']),extra=' aria-current="page"' if k==n['page'] else '') for n in self.s['navigation'])
  footer=''.join(link(n['label'],page_url(n['page'])) for n in self.s['navigation'])
  socials=''.join(link(x['name'],x['url'],ext=True) for x in self.items('social-links') if x.get('homeFeatured'))
  return f'''<!doctype html>
<html lang="en" data-theme-default="{e(self.s['theme'])}" data-accent="{e(self.s['accent'])}"{' data-theme="dark"' if self.s["theme"]=="dark" else ""}>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(pg['title'])}</title><meta name="description" content="{e(pg['description'])}">
<meta name="theme-color" content="{PALETTES[self.s['accent']]}"><meta name="robots" content="{'noindex' if k=='404' else 'index,follow'}">
<link rel="canonical" href="{current}">
{'<meta name="google-site-verification" content="sEitthFJrONNRYuc6Gc5drs4uini8m4uSoi_NGv8big" />' if k=="index" else ""}
{self.structured_data(k)}
{'<script defer src="assets/js/analytics.js"></script>' if k != "404" else ""}
<meta property="og:type" content="website"><meta property="og:site_name" content="{e(p['brand'])}"><meta property="og:title" content="{e(pg['title'])}"><meta property="og:description" content="{e(pg['description'])}"><meta property="og:url" content="{current}"><meta property="og:image" content="{BASE+local_image(p['photo'],remote=False)}">
<link rel="stylesheet" href="assets/css/style.css"><link rel="icon" href="assets/images/favicon.svg" type="image/svg+xml"><script defer src="assets/js/main.js"></script>{'<script defer src="assets/js/contact.js"></script>' if k=="contact" else ""}</head>
<body id="top" class="public-site page-{e(k)}"><a class="skip-link" href="#main">Skip to content</a>
<header class="site-header"><div class="container header-inner"><a class="brand" href="index.html"><span class="brand-mark" aria-hidden="true">&lt;/&gt;</span>{e(p['brand'])}</a><nav class="site-nav" id="site-navigation" data-site-nav aria-label="Main navigation">{nav}</nav><div class="header-actions"><button class="icon-button" data-theme-toggle type="button" aria-label="Switch theme">☾</button><button class="icon-button menu-toggle" type="button" data-menu-toggle aria-expanded="false" aria-controls="site-navigation" aria-label="Toggle navigation">☰</button></div></div></header>
<main id="main">{body}</main>
<footer class="site-footer"><div class="container"><div class="footer-grid"><div><a class="brand" href="index.html"><span class="brand-mark" aria-hidden="true">&lt;/&gt;</span>{e(p['brand'])}</a><p>{e(p['footerDescription'])}</p><strong>{e(p['tagline'])}</strong></div><div><h2>Explore</h2><div class="footer-links">{footer}</div></div><div><h2>Connect</h2><div class="footer-links">{socials}{link('Official website ↗',p['website'],ext=True)}{link('Email me',self.mail())}{link('Resume',asset(p['resume'],'resume',{'.pdf'}),extra=' download')}{link('Back to top ↑','#top')}</div></div></div><div class="footer-bottom"><span>© <span data-year>2026</span> {e(p['name'])} · {e(p['brand'])}</span><span>{e(p['tagline'])}</span></div></div></footer>
{self.analytics_preferences() if k != "404" else ""}
</body></html>'''
 def cta(self):
  return f'<section class="section"><div class="container"><div class="cta"><div><h2>{e(self.p["contactHeading"])}</h2><p>{t(self.p["contactIntro"])}</p></div>{link("Get in touch →","contact.html","btn btn-primary")}</div></div></section>'
 def project(self,x,full=False):
  img=local_image(x['image'],x['title']) if x.get('image') else 'assets/images/project-placeholder.svg'
  links=''.join(link(label,x[k],'btn btn-outline',True) for k,label in [('repositoryUrl','Repository ↗'),('liveDemoUrl','Live demo ↗')] if x.get(k))
  if not links:links=link('Enquire →','contact.html','btn btn-outline')
  details=f'<details><summary>Project details</summary><p>{t(x["fullDescription"])}</p>'+(' <ul>'+''.join(f'<li>{t(i)}</li>' for i in list_or(x.get('features')) )+'</ul>' if x.get('features') else '')+''.join(f'<p><strong>{e(label)}:</strong> {t(x[k])}</p>' for label,k in [('Role','role'),('Challenges','challenges'),('Date','date'),('Status','status')] if x.get(k))+'</details>'
  return f'<article class="card project-card" id="project-{e(x["slug"])}" data-item data-category="{e(x["category"])}"><div class="project-media"><img class="project-image" src="{e(img)}" alt="Illustrative preview for {e(x["title"])}" width="640" height="360" loading="lazy" data-project-image><span class="project-media-label">Illustrative image</span></div><div class="card-body"><span class="badge">{e(x["category"])}</span><h3>{e(x["title"])}</h3><p>{t(x["shortDescription"])}</p>{tags(x.get("technologies"))}<div class="card-actions">{details if full else link("View project →","projects.html#project-"+x["slug"],"text-link")}{links if full else ""}</div></div></article>'
 def skill(self,x):return f'<article class="card skill-group"><h3>{e(x["category"])}</h3>{tags(x.get("skills"))}</article>' 
 def service(self,x):return card(x['title'],x['description'],f'<div class="deliverable"><strong>What you receive</strong><p>{t(x["deliverable"])}</p></div>'+tags(x.get('technologies'))+link('Enquire →','contact.html','text-link'),'✦')
 def social(self,x):
  mark=''.join(w[0] for w in x['name'].split()[:2]).upper()
  im=f'<img src="{e(local_image(x["iconUrl"],x["name"]))}" class="social-platform-icon" alt="" loading="lazy" data-social-icon>' if x.get('iconUrl') else ''
  return f'<article class="card social-card" data-item data-category="{e(x["category"])}"><div class="social-card-icon" aria-hidden="true"><span class="social-icon-fallback"{" hidden" if im else ""}>{e(mark)}</span>{im}</div><div class="social-copy"><h3>{e(x["name"])}</h3><p class="social-handle">{e(x["username"])}</p><p>{t(x["description"])}</p></div>{link("Visit profile ↗",x["url"],"btn btn-outline",True,extra=f" aria-label=\"Visit {e(x['name'])} profile (opens in new tab)\"")}</article>'
 def activity(self,x):return card(x['title'],x['description'],link('Read more ↗',x['url'],'text-link',True) if x.get('url') else '', '↗')
 def exp(self,x):
  org=link(x['organization']+' ↗',x['url'],'',True) if x.get('url') else e(x['organization'])
  return f'<article class="card timeline-item"><span class="badge">{e(x["status"])}{(" · "+e(x["employment_type"])) if x.get("employment_type") else ""}</span><h2>{e(x["role"])}</h2><h3>{org}</h3><p class="muted">{e(x["dates"])} · {e(x.get("location"))}</p><ul>'+''.join(f'<li>{t(i)}</li>' for i in list_or(x.get('responsibilities')))+'</ul>'+tags(x.get('technologies'))+'</article>'
 def edu(self,x):
  inst=link(x['institution']+' ↗',x['url'],ext=True) if x.get('url') else e(x['institution'])
  return f'<article class="card"><div class="card-icon" aria-hidden="true">◇</div><h3>{e(x["qualification"])}</h3><p>{inst}</p><p class="muted">{e(x["dates"])}{(" · "+e(x["location"])) if x.get("location") else ""}</p>{tags([x["status"]] if x.get("status") else [])}</article>'
 def filtered(self,items,render,category=False):
  cats=list(dict.fromkeys(x['category'] for x in items))
  filters=''.join(f'<button type="button" class="filter-btn" data-filter="{e(c)}" aria-pressed="{str(i==0).lower()}">{e(c)}</button>' for i,c in enumerate(['All']+cats))
  controls=f'<div class="filter-panel" data-filter-controls hidden><label for="search">Search</label><input type="search" id="search" data-search placeholder="Search by name, category, or skill…" autocomplete="off"><div class="filter-row" aria-label="Filter by category">{filters}</div><p data-count role="status" class="muted"></p></div>'
  if category:
   content=''.join(f'<section class="social-category" data-group><h2>{e(c)}</h2>{grid("".join(render(x) for x in items if x["category"]==c))}</section>' for c in cats)
  else:content=grid(''.join(render(x) for x in items))
  return f'<div data-directory>{controls}{content or empty("No entries yet.")}<p class="empty-state" data-empty hidden>No matching results. Try another search or category.</p></div>'
 def home(self):
  p=self.p;s=self.s
  def head(title,href,label):
   return f'<div class="section-head"><h2>{e(title)}</h2>{link(label+" ↗",href,"text-link")}</div>'
  def home_section(title,content,href,label,cl):
   return f'<section class="section {cl}"><div class="container">{head(title,href,label)}{content}</div></section>'
  roles=' · '.join(e(r) for r in list_or(p.get('roles')))
  hero=f'''<section class="hero studio-hero"><div class="container hero-grid">
  <div class="hero-content"><p class="hero-identity"><span class="hero-dot" aria-hidden="true"></span>{e(p["name"])} <span class="identity-divider" aria-hidden="true">/</span> {e(p["brand"])}</p>
  <h1>{e(p["heroTitle"])} <span>{e(p["heroAccent"])}</span></h1>
  <p class="hero-roles">{roles}</p><p class="hero-intro">{t(p["heroIntro"])}</p>
  <div class="button-row">{link("Explore my work ↗","projects.html","btn btn-primary")}{link("Contact me","contact.html","btn btn-outline")}{self.resume()}</div>
  </div><div class="hero-visual"><div class="portrait-orbit" aria-hidden="true"></div><div class="portrait-frame">{self.photo()}</div>
  <div class="portrait-caption"><span class="brand-mark" aria-hidden="true">&lt;/&gt;</span><div><strong>{e(p["tagline"])}</strong><small>{e(p["location"])}</small></div></div></div>
  </div></section>'''
  if s.get('showHighlights') and p.get('highlights'):
   hero+='<div class="container stat-grid">'+''.join(f'<div class="stat"><strong>{e(x["value"])}</strong><span>{e(x["label"])}</span></div>' for x in p['highlights'])+'</div>'
  featured=[x for x in self.items('projects') if x.get('featured')]
  body=hero+home_section('Selected work', '<div class="work-grid">'+''.join(self.project(x) for x in featured)+'</div>' if featured else empty('No featured projects yet.'),'projects.html','Explore all projects','work-section')
  focus=''.join(f'<article class="focus-tile"><h3>{e(x["title"])}</h3><p>{t(x["description"])}</p></article>' for x in list_or(p.get('homeFocus')))
  body+=f'<section class="section home-focus"><div class="container"><div class="focus-layout"><article class="focus-intro"><h2>Technology with a practical purpose.</h2><p>{t(p["homeIntro"])}</p>{link("More about me ↗","about.html","btn btn-primary")}</article><div class="focus-stack">{focus}{link("Explore services ↗","services.html","text-link")}</div></div></div></section>'
  if s.get('showHomeSkills'):
   body+=home_section('The tools I work with','<div class="skill-matrix">'+''.join(self.skill(x) for x in self.items('skills'))+'</div>','skills.html','All skills','skills-section')
  if s.get('showHomeServices'):
   body+=home_section('How I can help',grid(''.join(self.service(x) for x in self.items('services')[:3])),'services.html','All services','offer-section')
  if s.get('showHomeExperience') or s.get('showHomeEducation'):
   columns=[]
   if s.get('showHomeExperience'):
    rows=''.join(f'<article class="journey-row"><span class="journey-dot" aria-hidden="true"></span><div><p class="journey-date">{e(x["dates"])}</p><h3>{e(x["role"])}</h3><p>{e(x["organization"])}</p></div></article>' for x in self.items('experience')[:3])
    columns.append('<div class="journey-column">'+head('Experience','experience.html','All experience')+rows+'</div>')
   if s.get('showHomeEducation'):
    rows=''.join(f'<article class="journey-row"><span class="journey-dot" aria-hidden="true"></span><div><p class="journey-date">{e(x.get("dates"))} · {e(x.get("status"))}</p><h3>{e(x["qualification"])}</h3><p>{e(x["institution"])}</p></div></article>' for x in self.items('education')[:3])
    columns.append('<div class="journey-column">'+head('Education','education.html','All education')+rows+'</div>')
   body+='<section class="section home-journey"><div class="container journey-grid">'+''.join(columns)+'</div></section>'
  if s.get('showHomeSocial'):
   body+=home_section('Find me online',grid(''.join(self.social(x) for x in self.items('social-links') if x.get('homeFeatured'))),'social-links.html','All social links','home-social')
  if s.get('showActivity'):
   body+=home_section('Work, learning and progress',grid(''.join(self.activity(x) for x in self.items('activity') if x.get('featured'))),'activity.html','All activity','activity-section')
  return body+self.cta()
 def about(self):
  p=self.p
  return self.title('about')+f'<section class="section"><div class="container about-grid"><div class="card">{self.photo("about-photo")}<h2>{e(p["name"])}</h2><p>{e(p["headline"])}</p><p>{e(p["location"])}</p>{link(p["email"],self.mail())}<div class="button-row">{self.resume()}{link("Contact me","contact.html","btn btn-primary")}</div></div><article class="card bio"><h2>Professional summary</h2>'+''.join(f'<p>{t(x)}</p>' for x in list_or(p.get('summary'))) +f'<h2>Core areas</h2>{tags(p.get("coreAreas"))}</article></div></section>'+section('Teaching & practical learning',f'<p class="lead">{t(p.get("teachingIntro"))}</p>'+grid(''.join(card(x['title'],x['description']) for x in list_or(p.get('teaching')))),muted=True)+self.cta()
 def contact(self):
  p=self.p
  return self.title('contact')+f'''<section class="section"><div class="container form-layout"><div class="card contact-info"><span class="card-icon" aria-hidden="true">✉</span><h2>Let's connect</h2><p>{t(p['contactHelp'])}</p><strong>Email</strong><p>{link(p['email'],self.mail())}</p><strong>Location</strong><p>{e(p['location'])}</p><p class="muted">Your enquiry is saved in my private inbox and an email notification is sent through the contact service. Cloudflare and Resend process submissions. Please do not share passwords or sensitive information.</p>{link("Find me online →","social-links.html","text-link")}{link("Email me directly ↗",self.mail(),"btn btn-outline")}</div>
<form class="contact-form card" method="POST" data-contact-form><h2>Send a message</h2><label for="name">Full name</label><input id="name" name="name" autocomplete="name" placeholder="Your name" required maxlength="150"><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" placeholder="you@example.com" required maxlength="254"><label for="message">Message</label><textarea id="message" name="message" rows="6" placeholder="Tell me about your project or enquiry…" required maxlength="5000"></textarea><div id="security-widget"></div><p id="contact-status" class="inbox-notice" role="status" aria-live="polite">Preparing the secure contact form…</p><button class="btn btn-primary" type="submit" disabled>Send Message →</button><noscript><p>JavaScript is required for the secure form. Use the direct email link instead.</p></noscript></form></div></section>'''
 def render(self,k):
  if k=='index':body=self.home()
  elif k=='about':body=self.about()
  elif k=='contact':body=self.contact()
  elif k=='404':body=self.title(k)+f'<section class="section"><div class="container"><div class="card not-found"><strong>404</strong><p>That page could not be found.</p><div class="button-row">{link("Back home","index.html","btn btn-primary")}{link("Projects","projects.html","btn btn-outline")}{link("Contact","contact.html","btn btn-outline")}</div></div></div></section>'
  elif k in ('projects','social-links'):
   body=self.title(k)+f'<section class="section"><div class="container">{self.filtered(self.items(k), (lambda x:self.project(x,True)) if k=="projects" else self.social,k=="social-links")}</div></section>'
  elif k=='experience':body=self.title(k)+f'<section class="section"><div class="container timeline">{"".join(self.exp(x) for x in self.items(k)) or empty("No experience entries.")}</div></section>'+self.cta()
  elif k=='education':
   c=self.d['certifications']
   body=self.title(k)+section('Qualifications',grid(''.join(self.edu(x) for x in self.items(k))))+section('Certifications',grid(''.join(card(x['title'],'',link('Credential ↗',x['url'],'text-link',True) if x.get('url') else '', '✓') for x in list_or(c.get('items')))),muted=True)+section('Languages',tags(c.get('languages')))
  elif k=='activity':body=self.title(k)+section('Professional highlights',grid(''.join(self.activity(x) for x in self.items(k))))+section('Selected projects',grid(''.join(self.project(x) for x in self.items('projects') if x.get('featured'))),'projects.html','All projects',True)
  else:body=self.title(k)+section('Explore '+k,grid(''.join((self.skill if k=='skills' else self.service)(x) for x in self.items(k))))+self.cta()
  result=self.base(k,body)
  if k=='404':result=re.sub(r'(href|src)="(?!https?://|mailto:|#|/)([^"]+)"',r'\1="/portfolio/\2"',result)
  return result
 def dashboard(self,config):
  desc={'profile':'Identity, photo, resume, homepage and biography','projects':'Create, edit, remove and reorder project entries','skills':'Skill categories and technologies','services':'Service offerings and deliverables','experience':'Employment history and responsibilities','education':'Degrees, institutions and dates','certifications':'Credentials and languages','social-links':'All personal and organization profiles','activity':'Highlights, milestones and updates','pages':'Page titles, descriptions and SEO','settings':'Theme, color, navigation and section visibility'}
  # Minimal local line icons; decorative because the accompanying labels are explicit.
  module_paths={
   'profile':'<circle cx="12" cy="8" r="3.2"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
   'projects':'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18M10 13l-2 2 2 2m4-4 2 2-2 2"/>',
   'skills':'<path d="m9 4-6 8 6 8m6-16 6 8-6 8m-2-18-2 20"/>',
   'services':'<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M8 8V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v3M3 13h18m-9-1v3"/>',
   'experience':'<path d="M4 4v16m0-13h6m-6 10h6"/><rect x="10" y="4" width="10" height="6" rx="1"/><rect x="10" y="14" width="10" height="6" rx="1"/>',
   'education':'<path d="m2 9 10-5 10 5-10 5zM6 11v6c4 3 8 3 12 0v-6m4-2v7"/>',
   'certifications':'<circle cx="12" cy="9" r="6"/><path d="m9 9 2 2 4-4M8 14l-2 7 6-3 6 3-2-7"/>',
   'social-links':'<circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-4m-6 8 6 4"/>',
   'activity':'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
   'pages':'<path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h8"/>',
   'settings':'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>'
  }
  cards=[]
  for c in config['collections']:
   n=c['name'];count=len(self.items(n)) if 'items' in self.d[n] else None
   module_icon=f'<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{module_paths.get(n,module_paths["pages"])}</svg>'
   cards.append(f'<a class="admin-module card" href="editor.html#/collections/{e(n)}"><span class="card-icon" aria-hidden="true">{module_icon}</span><div><h3>{e(c["label"])}</h3><p>{e(desc[n])}</p>{f"<span class=badge>{count} entries</span>" if count is not None else ""}</div><span aria-hidden="true">→</span></a>')
  configured='YOUR-WORKER' not in config['backend']['base_url']
  return f'''<!doctype html><html lang="en" data-theme-default="dark" data-theme="dark" data-accent="blue"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>{e(self.p['brand'])} · Content dashboard</title><link rel="stylesheet" href="../assets/css/style.css"><script defer src="../assets/js/main.js"></script></head><body class="admin-shell"><a class="skip-link" href="#main">Skip to content</a><header class="site-header"><div class="container header-inner"><a class="brand" href="./"><span class="brand-mark">&lt;/&gt;</span>{e(self.p['brand'])} Admin</a><div class="header-actions">{link("View portfolio ↗","../index.html","btn btn-outline")}<button data-theme-toggle class="icon-button" type="button" aria-label="Switch theme">☾</button></div></div></header><main id="main" class="container admin-main"><aside class="admin-side"><p class="muted">Workspace</p>{link("Contact inbox","inbox.html","admin-nav-inbox")}<hr><p class="muted">Content management</p>{''.join(link(c['label'],"editor.html#/collections/"+c['name']) for c in config['collections'])}<hr>{link("Public website ↗","../index.html")}{link("Repository ↗","https://github.com/codesbyabhay/portfolio",ext=True)}</aside><div class="admin-content"><section class="admin-hero"><h1>Portfolio dashboard</h1><p>Manage your website without editing code. Sign in using your authorized GitHub account to publish changes.</p><div class="button-row">{link("Open content editor →","editor.html","btn btn-primary")}{link("Private contact inbox →","inbox.html","btn btn-outline")}</div><p class="admin-status">{'OAuth endpoint configured. GitHub sign-in is required.' if configured else 'Setup required: connect your Cloudflare OAuth Worker before signing in.'}</p></section><div class="admin-stats"><div class="stat"><strong>{len(self.items("projects"))}</strong><span>Projects</span></div><div class="stat"><strong>{len(self.items("social-links"))}</strong><span>Profile links</span></div><div class="stat"><strong>{len(self.items("experience"))}</strong><span>Experience entries</span></div><div class="stat"><strong>{len(config["collections"])}</strong><span>Editable sections</span></div></div><a class="admin-inbox-banner card" href="inbox.html"><span class="card-icon" aria-hidden="true">✉</span><div><h2>Contact inbox</h2><p>Read enquiries, update status, keep private notes and retry email notifications.</p></div><span class="btn btn-primary">Open inbox →</span></a><div class="section-head"><h2>Manage content</h2></div><div class="admin-modules">{''.join(cards)}</div><p class="muted">This overview contains public information only. All editing and media uploads require GitHub authentication. Publishing triggers a validated GitHub Pages deployment.</p></div></main></body></html>'''
def build(out, snapshots=False):
 d,config=load(); site=Site(d)
 out=out.resolve()
 if out==ROOT or ROOT.is_relative_to(out) or (out.is_relative_to(ROOT) and out!=ROOT/'_site'):fail('Output must be _site or a new directory outside the source tree')
 if out.exists():
  if not (out/'.nojekyll').is_file():fail('Refusing to delete an existing non-build directory')
  shutil.rmtree(out)
 out.mkdir(parents=True)
 (out/'.nojekyll').touch()
 for folder in ('assets','admin'):
  shutil.copytree(ROOT/folder,out/folder,ignore=shutil.ignore_patterns('.gitkeep'))
 for k in PAGES:(out/page_url(k)).write_text(site.render(k),encoding='utf-8')
 (out/'admin/index.html').write_text(site.dashboard(config),encoding='utf-8')
 (out/'robots.txt').write_text(f'User-agent: *\nDisallow: /portfolio/admin/\nSitemap: {BASE}sitemap.xml\n')
 (out/'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join(f'<url><loc>{BASE+("" if k=="index" else page_url(k))}</loc></url>' for k in PAGES if k!='404')+'</urlset>')
 (out/'.nojekyll').touch()
 if snapshots:
  for k in PAGES:shutil.copy2(out/page_url(k),ROOT/page_url(k))
  for f in ('robots.txt','sitemap.xml','.nojekyll','admin/index.html'):shutil.copy2(out/f,ROOT/f)
 print(f'Built {len(PAGES)} public pages, {len(site.items("projects"))} projects, {len(site.items("social-links"))} social links, {len(config["collections"])} CMS sections into {out}')
if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,default=ROOT/'_site');parser.add_argument('--snapshots',action='store_true');args=parser.parse_args()
 try:build(args.output,args.snapshots)
 except (ValueError,KeyError,TypeError,OSError) as ex:sys.exit('Build failed: '+str(ex))
