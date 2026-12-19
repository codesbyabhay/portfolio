"""Optional local browser QA: pip install playwright; playwright install chromium."""
import json, os, threading, tempfile, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
 def send_error(self,code,message=None,explain=None):
  if code==404 and self.path.startswith('/portfolio/'):
   data=(ROOT/'_site/404.html').read_bytes()
   self.send_response(404);self.send_header('Content-Type','text/html');self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
  else:super().send_error(code,message,explain)
with tempfile.TemporaryDirectory() as folder:
 (Path(folder)/'portfolio').symlink_to(ROOT/'_site',target_is_directory=True)
 server=ThreadingHTTPServer(('127.0.0.1',0),lambda *a,**k:Handler(*a,directory=folder,**k))
 threading.Thread(target=server.serve_forever,daemon=True).start()
 base=f'http://127.0.0.1:{server.server_port}/portfolio/'
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or None,args=['--no-sandbox'])
  context=browser.new_context(viewport={'width':1440,'height':900},color_scheme='light')
  # Offline QA: external asset requests deliberately fail to exercise local fallbacks.
  context.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) else r.abort())
  page=context.new_page();errs=[];page.on('pageerror',lambda error:errs.append(str(error)))
  pages=['','about.html','projects.html','skills.html','services.html','experience.html','education.html','social-links.html','activity.html','contact.html','404.html','admin/','admin/editor.html','admin/inbox.html']
  for width in [1440,1280,768,390,320]:
   page.set_viewport_size({'width':width,'height':900})
   for f in pages:
    res=page.goto(base+f,wait_until='networkidle');assert res.status==200,(f,res.status)
    assert page.locator('h1').count()==1,f
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),(width,f)
    if f=='admin/editor.html' and 'YOUR-WORKER' in (ROOT/'admin/config.yml').read_text():assert 'Setup required' in page.locator('#editor-message').inner_text()
   print('All 14 views fit at',width,'px')
  page.set_viewport_size({'width':390,'height':900});page.goto(base);page.locator('[data-menu-toggle]').click();assert page.locator('[data-menu-toggle]').get_attribute('aria-expanded')=='true'
  page.keyboard.press('Escape');assert page.locator('[data-menu-toggle]').get_attribute('aria-expanded')=='false'
  page.locator('[data-theme-toggle]').click();after=page.locator('html').get_attribute('data-theme');page.reload();assert page.locator('html').get_attribute('data-theme')==after
  for directory in ['projects','social-links']:
   data=json.loads((ROOT/'data'/f'{directory}.json').read_text()).get('items') or []
   page.goto(base+directory+'.html');assert page.locator('[data-item]').count()==len(data)
   if data:
    page.locator('[data-search]').fill('qa-unique-no-result-foobar-12344321');assert page.locator('[data-empty]').is_visible()
    page.locator('[data-search]').fill('');assert page.locator('[data-item]:visible').count()==len(data)
    cat=data[0]['category'];page.get_by_role('button',name=cat,exact=True).click()
    assert page.locator('[data-item]:visible').count()==sum(x['category']==cat for x in data)
  page.goto(base+'contact.html');assert not page.locator('form').evaluate('(form)=>form.checkValidity()')
  page.locator('#name').fill('QA');page.locator('#email').fill('invalid');page.locator('#message').fill('test');assert not page.locator('form').evaluate('(form)=>form.checkValidity()')
  page.locator('#email').fill('qa@example.com');assert page.locator('form').evaluate('(form)=>form.checkValidity()')
  # Simulated external services in the test browser ONLY. Production never bypasses authentication or CAPTCHA.
  fake_origin='https://portfolio-test.example'
  local_origin=base.split('/portfolio/')[0]
  cors={'Access-Control-Allow-Origin':local_origin,'Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS'}
  config=json.loads((ROOT/'admin/config.yml').read_text());config['backend']['base_url']=fake_origin
  context.route(base+'admin/config.yml',lambda route:route.fulfill(json=config))
  fixture_id='5f245f41-7939-4aee-b142-ae0ab20ae437'
  messages={fixture_id:{'id':fixture_id,'name':'QA Visitor','email':'visitor@example.com','message':'A test enquiry <script>not markup</script>','preview':'A test enquiry <script>not markup</script>','status':'new','notes':'','source':'website','email_status':'failed','created_at':int(time.time()*1000)}}
  calls=[]
  def fake_api(route):
   req=route.request
   from urllib.parse import urlsplit,parse_qs
   u=urlsplit(req.url);path=u.path;method=req.method;out={};code=200
   if method=='OPTIONS':
    route.fulfill(status=204,headers=cors,body='');return
   if path=='/api/config':out={'enabled':True,'siteKey':'FAKE_TEST_KEY','inboxEnabled':True}
   elif path=='/api/contact':
    calls.append(req.post_data_json);out={'saved':True,'emailStatus':'accepted'};code=201
   elif path=='/api/logout':out={'ok':True}
   elif path=='/api/messages' and method=='GET':
    q=parse_qs(u.query);status=q.get('status',['all'])[0];search=q.get('q',[''])[0].lower()
    entries=[v for v in messages.values() if (status=='all' or status==v['status']) and search in (v['name']+' '+v['email']+' '+v['message']).lower()]
    counts=[{'status':st,'count':sum(v['status']==st for v in messages.values())} for st in ['new','read','replied','archived']]
    out={'items':entries,'total':len(entries),'page':1,'counts':counts}
   elif path=='/api/messages' and method=='POST':
    data=req.post_data_json;id='4fa35383-172a-48cc-8d92-f2e364eeb565'
    messages[id]={**data,'id':id,'preview':data['message'][:180],'status':'new','notes':'','source':'manual','email_status':'not_requested','created_at':int(time.time()*1000)};out={'id':id};code=201
   elif path.startswith('/api/messages/'):
    id=path.split('/')[3];row=messages.get(id)
    if not row:out={'error':'Not found'};code=404
    elif path.endswith('/retry'):row['email_status']='accepted';out={'emailStatus':'accepted'}
    elif method=='PATCH':row.update(req.post_data_json);out={'message':row}
    elif method=='DELETE':del messages[id];out={'ok':True}
    else:out={'message':row}
   else:out={'error':'Unexpected mock route'};code=404
   route.fulfill(status=code,headers=cors,json=out)
  context.route(fake_origin+'/api/**',fake_api)
  context.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',lambda r:r.fulfill(content_type='application/javascript',body='window.turnstile={render(el,o){setTimeout(()=>o.callback("mock-verification"),0);return 1},reset(){}}'))
  alerts=[];page.on('dialog',lambda d:(alerts.append(d.message),d.accept()))
  page.goto(base+'contact.html');page.locator('#name').fill('QA');page.locator('#email').fill('qa@example.com');page.locator('#message').fill('Test message')
  page.get_by_role('button',name='Send Message').click();page.wait_for_url(base+'index.html')
  assert len(alerts)==1 and calls[0]['email']=='qa@example.com'
  # Simulate exactly the signed-in popup message protocol, not a URL/localStorage auth bypass.
  expiry=int(time.time()*1000)+3600000
  popup_html=f"""<html><body><script>const origin={json.dumps(local_origin)};window.addEventListener('message',e=>{{if(e.origin===origin&&e.source===opener&&e.data==='authorizing:github'){{opener.postMessage('authorization:github:success:'+JSON.stringify({{token:'{'a'*64}',expiresAt:{expiry}}}),origin);window.close()}}}});setTimeout(()=>opener.postMessage('authorizing:github',origin),200)</script></body></html>"""
  context.route(fake_origin+'/auth?**',lambda r:r.fulfill(content_type='text/html',body=popup_html))
  page.goto(base+'admin/inbox.html');page.get_by_role('button',name='Sign in with GitHub').click()
  page.get_by_role('button',name='QA Visitor',exact=False).wait_for();page.locator('[data-id="'+fixture_id+'"]').click()
  assert page.locator('#detail-message').inner_text()==messages[fixture_id]['message']
  page.locator('#detail-status').select_option('read');page.locator('#detail-notes').fill('Test follow-up');page.get_by_role('button',name='Save changes').click();page.wait_for_function("document.querySelector('#inbox-status').textContent.includes('saved')")
  assert messages[fixture_id]['status']=='read'
  page.get_by_role('button',name='Retry email').click();page.wait_for_function("document.querySelector('#detail-mail').textContent.includes('accepted')")
  page.get_by_role('button',name='Add enquiry').click();page.locator('#manual-name').fill('Manual QA');page.locator('#manual-email').fill('manual@example.com');page.locator('#manual-message').fill('Manual message');page.get_by_role('button',name='Save enquiry').click()
  page.wait_for_function("document.querySelector('#detail-name').textContent==='Manual QA'")
  page.get_by_role('button',name='Delete message').click();page.wait_for_function("document.querySelector('#inbox-status').textContent.includes('deleted')")
  assert len(messages)==1
  page.get_by_role('button',name='Sign out').click();page.locator('#login-panel').wait_for(state='visible')
  print('Mock-browser contact submission and private inbox CRUD passed.')
  res=page.goto(base+'missing/deep/page');assert res.status==404;page.get_by_role('link',name='Back home').click();assert page.url==base+'index.html'
  assert not errs,errs
  # Optional snapshots use verified local pages, not external services.
  shot=os.environ.get('SCREENSHOT_DIR')
  if shot:
   Path(shot).mkdir(parents=True,exist_ok=True)
   page.evaluate('localStorage.setItem("cba-theme","light")')
   page.set_viewport_size({'width':1440,'height':900});page.goto(base);page.screenshot(path=str(Path(shot)/'home.png'),full_page=False)
   page.goto(base+'admin/');page.screenshot(path=str(Path(shot)/'admin.png'),full_page=True)
   page.set_viewport_size({'width':390,'height':844});page.goto(base);page.screenshot(path=str(Path(shot)/'mobile.png'),full_page=False)
  print('PASS: responsive views, navigation, persistence, filtering, fallback, validation, simulated contact and inbox CRUD, nested 404; no uncaught JS errors.')
  browser.close()
 server.shutdown()
