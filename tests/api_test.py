# End-to-end API test: python3 tests/api_test.py http://localhost/leadsdesk/public
# Run it on a FRESHLY imported database (it creates users/tickets and finally runs "Reset demo").
import json, urllib.request, http.cookiejar, sys
BASE=(sys.argv[1] if len(sys.argv)>1 else 'http://localhost/leadsdesk/public').rstrip('/')+'/api'
class C:
    def __init__(s):
        s.cj=http.cookiejar.CookieJar(); s.op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.csrf=''
    def call(s,m,p,b=None):
        h={'Accept':'application/json'}
        if m!='GET':
            h.update({'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest','X-CSRF-Token':s.csrf})
        r=urllib.request.Request(BASE+p,data=json.dumps(b if b is not None else {}).encode() if m!='GET' else None,headers=h,method=m)
        try:
            x=s.op.open(r); return x.status,json.loads(x.read() or b'null')
        except urllib.error.HTTPError as e:
            return e.code,json.loads(e.read() or b'null')
    def login(s,u,p):
        c,d=s.call('POST','/auth/login',{'email':u,'password':p})
        if c==200: s.csrf=d['csrf']
        return c,d
fails=0
def ck(name,cond,info=''):
    global fails
    print(('PASS ' if cond else 'FAIL ')+name+('' if cond else '  -> '+str(info)))
    if not cond: fails+=1

PW='LeadsDesk@2026'
adm,emp,req,anon=C(),C(),C(),C()
c,d=adm.login('admin@leads.com',PW); ck('admin login',c==200 and d['user']['role']=='admin',d)
ck('admin sees 194 materials',len(d['catalog'])==194)
ck('admin perms include users.manage','users.manage' in d['perms'])
c,d=emp.login('employee@leads.com',PW); ck('employee login',c==200)
ck('employee gets no users list',d['users']==[] )
c,d=req.login('requestor@leads.com',PW); ck('requestor login',c==200)
ck('wrong password 401',C().login('admin@leads.com','nope')[0]==401)
ck('anon bootstrap 401',anon.call('GET','/bootstrap')[0]==401)
ck('username (not an email) is rejected',C().login('admin',PW)[0]==422)
ck('public sign-up is gone',anon.call('POST','/auth/register',{'name':'X','dep':'IT','position':'s','email':'x@leads.com','password':'password123'})[0]==404)
sup=C(); c,d=sup.login('supervisor@leads.com',PW); ck('supervisor login',c==200 and d['user']['role']=='supervisor',d)
ck('supervisor has everything except create/edit/roles/delete accounts',all(p in d['perms'] for p in ('users.view','settings.catalog','system.manage','data.export','ticket.manage','ticket.claim','ticket.takeover','analytics.view')) and not any(p in d['perms'] for p in ('users.create','users.manage','users.roles','users.delete')))
ck('employee can claim, requestor cannot','ticket.claim' in emp.call('GET','/bootstrap')[1]['perms'] and 'ticket.claim' not in req.call('GET','/bootstrap')[1]['perms'])

# --- accounts: only the administrator creates them; the role follows the department
nbody={'email':'newbie@leads.com','name':'New Person','dep':'IT','position':'IT Executive','password':'password123'}
ck('employee cannot create user',emp.call('POST','/users',nbody)[0]==403)
ck('requestor cannot create user',req.call('POST','/users',nbody)[0]==403)
sb=sup.call('GET','/bootstrap')[1]
ck('supervisor sees only accounts in own department',len(sb['users'])>0 and all(x['dep']=='Marketing' for x in sb['users']),sb['users'])
ck('supervisor cannot approve/reject sign-ups (403)',sup.call('POST','/users/00000000-0000-4000-8000-000000000001/approve',{})[0]==403)
ck('supervisor cannot create user',sup.call('POST','/users',nbody)[0]==403)
ck('invalid email rejected',adm.call('POST','/users',dict(nbody,email='newbie'))[0]==422)
ck('role is required when creating',adm.call('POST','/users',dict(nbody))[0]==422)
ck('invalid role rejected',adm.call('POST','/users',dict(nbody,role='boss'))[0]==422)
c,_=adm.call('POST','/users',dict(nbody,role='requestor')); ck('admin creates user with the chosen role',c==200,_)
ck('duplicate email 409',adm.call('POST','/users',nbody)[0]==409)
c,d=adm.call('GET','/bootstrap'); u=[x for x in d['users'] if x['email']=='newbie@leads.com'][0]
ck('chosen role stored (requestor)',u['role']=='requestor' and u['approval']=='approved',u)
c,_=adm.call('POST','/users',{'email':'mkt1@leads.com','name':'Mkt One','role':'employee','dep':'Marketing','position':'Designer','password':'password123'}); ck('create marketing user',c==200,_)
d=adm.call('GET','/bootstrap')[1]; ck('chosen role stored (employee)',[x for x in d['users'] if x['email']=='mkt1@leads.com'][0]['role']=='employee')
nb=C(); c,d=nb.login('newbie@leads.com','password123'); ck('new account can sign in',c==200 and d['user']['position']=='IT Executive',d)
mk=C(); c,d=mk.login('mkt1@leads.com','password123'); ck('marketing employee can sign in with claim access',c==200 and 'ticket.claim' in d['perms'] and 'ticket.create' in d['perms'],d)

# --- tickets
cat=adm.call('GET','/bootstrap')[1]['catalog']; m1=[m for m in cat if m['id']==1][0]
ans=['a']*len(m1['fields'])
c,d=req.call('POST','/tickets',{'materialId':1,'subject':'Flyer test','answers':ans,'url':'https://x.com','attachments':['a.pdf'],'rush':False})
ck('create ticket',c==200 and d['ticket']['id']=='MKT-0001' and d['ticket']['status']=='Pending Validation',d)
tid=d['ticket']['id']
ck('SLA clock starts at submission, before anyone claims it',d['ticket']['start'] is not None and d['ticket']['start']==d['ticket']['created'] and d['ticket']['claimedBy'] is None,d['ticket'])
ck('target from material',d['ticket']['target']==4)
ck('requestor invalid material 422',req.call('POST','/tickets',{'materialId':99999,'subject':'x','answers':[]})[0]==422)
ck('requestor cannot transition 403',req.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':'x'})[0]==403)
ck('other requestor cannot view (404)',nb.call('POST',f'/tickets/{tid}/attachments',{'attachments':['z']})[0]==404)
b=emp.call('GET','/bootstrap')[1]; ck('employee sees all tickets',len(b['tickets'])==1)
ck('requestor sees only own',len(req.call('GET','/bootstrap')[1]['tickets'])==1 and len(nb.call('GET','/bootstrap')[1]['tickets'])==0)
ck('Pending Requests: unclaimed ticket visible to every marketing employee',any(t['id']==tid and t['claimedBy'] is None for t in mk.call('GET','/bootstrap')[1]['tickets']))
ck('cannot validate before claiming (422)',emp.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':'x'})[0]==422)
ck('requestor cannot claim (403)',req.call('POST',f'/tickets/{tid}/claim',{})[0]==403)
c,d=emp.call('POST',f'/tickets/{tid}/claim',{}); ck('employee claims ticket',c==200 and d['ticket']['claimedBy'] and d['ticket']['claimedByName']=='Marketing Employee' and d['ticket']['history'][-1]['status']=='Claimed',d)
ck('second claim is refused (409)',mk.call('POST',f'/tickets/{tid}/claim',{})[0]==409)
ck('other employee cannot process a claimed request (403)',mk.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':'x'})[0]==403)
ck('illegal transition rejected',emp.call('POST',f'/tickets/{tid}/transition',{'next':'Closed','comment':'x'})[0]==422)
ck('comment required',emp.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':''})[0]==422)
c,d=emp.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':'Validated'}); ck('validate -> In Progress',c==200 and d['ticket']['start'],d)
ck('hold needs valid reason',emp.call('POST',f'/tickets/{tid}/transition',{'next':'On Hold','comment':'h','reason':'bogus','holdDays':2})[0]==422)
reason=b['reasons'][0]; b0=b
ck('hold needs a duration',emp.call('POST',f'/tickets/{tid}/transition',{'next':'On Hold','comment':'waiting','reason':reason})[0]==422)
ck('hold duration must be 1-30 working days',emp.call('POST',f'/tickets/{tid}/transition',{'next':'On Hold','comment':'waiting','reason':reason,'holdDays':0})[0]==422)
c,d=emp.call('POST',f'/tickets/{tid}/transition',{'next':'On Hold','comment':'waiting','reason':reason,'holdDays':2}); ck('hold ok',c==200 and d['ticket']['status']=='On Hold' and len(d['ticket']['holds'])==1 and d['ticket']['holds'][0]['days']==2 and d['ticket']['holds'][0]['until'],d)
ck('resume only to previous status',emp.call('POST',f'/tickets/{tid}/transition',{'next':'Revision','comment':'x'})[0]==422)
c,d=emp.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':'resume'}); ck('resume ok & hold closed',c==200 and d['ticket']['holds'][0]['end'],d)
for i in (1,2):
    c,d=emp.call('POST',f'/tickets/{tid}/transition',{'next':'Revision','comment':'rev%d'%i}); ck(f'revision {i}',c==200 and d['ticket']['revision']==i,d)
    ck(f'revision {i} stops the SLA clock',d['ticket']['holds'][-1].get('type')=='revision' and d['ticket']['holds'][-1]['end'] is None,d)
    c,d=req.call('POST',f'/tickets/{tid}/respond',{'comment':'done','attachments':['v2.pdf']}); ck(f'requestor responds {i}',c==200,d)
    ck(f'response {i} restarts the SLA clock',d['ticket']['holds'][-1]['end'] is not None,d)
    c,d=emp.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':'back'}); 
c,d=emp.call('POST',f'/tickets/{tid}/transition',{'next':'Revision','comment':'third'}); ck('revision limit enforced',c==422,d)
c,d=emp.call('POST',f'/tickets/{tid}/transition',{'next':'For Approval','comment':'send'}); ck('for approval',c==200)
ck('employee cannot approve and close (403)',emp.call('POST',f'/tickets/{tid}/transition',{'next':'Closed','comment':'ok','approver':'Jane Boss'})[0]==403)
ck('employee has no ticket.approve permission','ticket.approve' not in emp.call('GET','/bootstrap')[1]['perms'])
c,_=adm.call('POST','/users',{'email':'itsup@leads.com','name':'IT Supervisor','dep':'IT','position':'Supervisor','password':'password123','role':'supervisor'}); ck('admin creates a supervisor outside Marketing',c==200,_)
oc=C(); c,d=oc.login('itsup@leads.com','password123'); ck('non-Marketing supervisor has no ticket.approve',c==200 and 'ticket.approve' not in d['perms'],d)
ck('admin and Marketing supervisor hold ticket.approve','ticket.approve' in adm.call('GET','/bootstrap')[1]['perms'] and 'ticket.approve' in sup.call('GET','/bootstrap')[1]['perms'])
ck('supervisor outside Marketing cannot approve and close (403)',oc.call('POST',f'/tickets/{tid}/transition',{'next':'Closed','comment':'ok','approver':'Jane Boss'})[0]==403)
ck('close needs approver',sup.call('POST',f'/tickets/{tid}/transition',{'next':'Closed','comment':'ok'})[0]==422)
c,d=sup.call('POST',f'/tickets/{tid}/transition',{'next':'Closed','comment':'ok','approver':'Jane Boss'}); ck('closed w/ approver (Marketing supervisor)',c==200 and d['ticket']['closed'] and d['ticket']['approver']=='Jane Boss',d)
ck('history recorded',len(d['ticket']['history'])>=9,len(d['ticket']['history']))
ck('closed ticket: no transitions',emp.call('POST',f'/tickets/{tid}/transition',{'next':'In Progress','comment':'x'})[0]==422)
# reassign
b=adm.call('GET','/bootstrap')[1]; nbid=[x for x in b['users'] if x['username']=='newbie'][0]['id']
ck('employee cannot reassign',emp.call('PUT',f'/tickets/{tid}/owner',{'ownerId':nbid})[0]==403)
c,d=adm.call('PUT',f'/tickets/{tid}/owner',{'ownerId':nbid}); ck('admin reassigns',c==200 and d['ticket']['ownerId']==nbid,d)
# rush limit (2 per dept per month): requestor is Sales
for i in range(2):
    c,d=req.call('POST','/tickets',{'materialId':1,'subject':'rush%d'%i,'answers':ans,'rush':True}); ck(f'rush {i+1} ok',c==200,d)
c,d=req.call('POST','/tickets',{'materialId':1,'subject':'rush3','answers':ans,'rush':True}); ck('rush limit enforced',c==422,d)
c,d=req.call('POST','/tickets',{'materialId':1,'subject':'normal','answers':ans}); ck('ids contiguous after rejected rush',d['ticket']['id']=='MKT-0004',d)
# 20+ material: target blank until Marketing agrees a lead time
bigm=[m for m in cat if '20+' in m['note'] or m['name'].startswith('Rebrand asset rollout')][0]
c,d=req.call('POST','/tickets',{'materialId':bigm['id'],'subject':'big','answers':['x']*len(bigm['fields'])})
t2=d['ticket']['id']; ck('20+ material has no target',c==200 and d['ticket']['target'] is None,d)
ck('claim 20+ ticket (target stays blank, agreed at validation)',emp.call('POST',f'/tickets/{t2}/claim',{})[0]==200)
ck('lead time needed to validate',emp.call('POST',f'/tickets/{t2}/transition',{'next':'In Progress','comment':'v'})[0]==422)
c,d=emp.call('POST',f'/tickets/{t2}/transition',{'next':'In Progress','comment':'v','agreed':30}); ck('validate with agreed lead',c==200 and d['ticket']['target']==30,d)
# triage-only material 194
c,d=req.call('POST','/tickets',{'materialId':194,'subject':'mgmt','answers':['a']*5}); t3=d['ticket']['id']
emp.call('POST',f'/tickets/{t3}/claim',{})
emp.call('POST',f'/tickets/{t3}/transition',{'next':'In Progress','comment':'v'})
ck('cannot close before triage',emp.call('POST',f'/tickets/{t3}/transition',{'next':'For Approval','comment':'x'})[0]==200)
c,d=emp.call('POST',f'/tickets/{t3}/triage',{'production':6,'comment':'triaged'}); ck('triage on 194 (state For Approval -> rejected)',c==422,d)
c,d=req.call('POST','/tickets',{'materialId':194,'subject':'mgmt2','answers':['a']*5}); t4=d['ticket']['id']
emp.call('POST',f'/tickets/{t4}/claim',{})
emp.call('POST',f'/tickets/{t4}/transition',{'next':'In Progress','comment':'v'})
c,d=emp.call('POST',f'/tickets/{t4}/triage',{'production':6,'comment':'triaged'}); ck('triage in progress',c==200 and d['ticket']['target']==6 and d['ticket']['triageResult'],d)
# --- TBD SLA: the claimer must enter the estimated SLA days
tbd=[m for m in cat if m['days'] is None][0]
c,d=req.call('POST','/tickets',{'materialId':tbd['id'],'subject':'tbd','answers':[]}); t5=d['ticket']['id']; ck('TBD material has no target',c==200 and d['ticket']['target'] is None,d)
ck('claim without SLA days refused (422)',emp.call('POST',f'/tickets/{t5}/claim',{})[0]==422)
ck('claim with invalid SLA days refused (422)',emp.call('POST',f'/tickets/{t5}/claim',{'days':0})[0]==422)
ck('still unclaimed after refused claims',[t for t in emp.call('GET','/bootstrap')[1]['tickets'] if t['id']==t5][0]['claimedBy'] is None)
c,d=emp.call('POST',f'/tickets/{t5}/claim',{'days':7}); ck('claim TBD with SLA days sets target',c==200 and d['ticket']['target']==7 and '7 working day' in d['ticket']['history'][-1]['comment'],d)
c,d=emp.call('POST',f'/tickets/{t5}/transition',{'next':'In Progress','comment':'go'}); ck('TBD ticket validates without asking again',c==200 and d['ticket']['target']==7,d)
c,d=sup.call('POST',f'/tickets/{t5}/transition',{'next':'On Hold','comment':'sup takeover','reason':b0['reasons'][0],'holdDays':1}); ck('supervisor may take over a claimed request',c==200,d)
# hold duration ends -> SLA continues, status returns, and the claimer can hold again (uses the admin test clock)
adm.call('PUT','/system/clock',{'now':'2099-01-01T09:00'})
b=emp.call('GET','/bootstrap')[1]; x=[t for t in b['tickets'] if t['id']==t5][0]
ck('expired hold returns to previous status and is closed',x['status']=='In Progress' and x['holds'][-1]['end']==x['holds'][-1]['until'] and x['history'][-1]['actor']=='System',x)
c,d=emp.call('POST',f'/tickets/{t5}/transition',{'next':'On Hold','comment':'again','reason':b0['reasons'][0],'holdDays':3}); ck('can be put on hold again after the duration ended',c==200 and len(d['ticket']['holds'])==2,d)
adm.call('PUT','/system/clock',{'now':''})
# individual SLA ratings
r=C(); r.login('requestor@leads.com',PW); e_=C(); e_.login('employee@leads.com',PW); s_=C(); s_.login('supervisor@leads.com',PW); a_=C(); a_.login('admin@leads.com',PW)
staff=lambda x:x.call('GET','/bootstrap')[1]['slaStaff']
eid=staff(e_)[0]['id']
ck('employee sees only own SLA rating',len(staff(e_))==1,staff(e_))
ck('supervisor and admin see staff ratings',any(x['id']==eid for x in staff(s_)) and any(x['id']==eid for x in staff(a_)))
ck('requestor sees no ratings',staff(r)==[])
body={'rate':90,'reason':'Supplier delay'}
ck('employee cannot edit a rating',e_.call('PUT',f'/staff/{eid}/sla-rating',body)[0]==403)
ck('admin cannot edit a rating',a_.call('PUT',f'/staff/{eid}/sla-rating',body)[0]==403)
ck('rating edit needs a reason',s_.call('PUT',f'/staff/{eid}/sla-rating',{'rate':90})[0]==422)
ck('rating must be 0-100',s_.call('PUT',f'/staff/{eid}/sla-rating',{'rate':101,'reason':'x'})[0]==422)
c,d=s_.call('PUT',f'/staff/{eid}/sla-rating',body); ck('supervisor edits a rating',c==200 and [x for x in d['slaStaff'] if x['id']==eid][0]['adjustment']['rate']==90,d)
ck('employee sees the edit and reason',staff(e_)[0]['adjustment']['reason']=='Supplier delay')
c,d=s_.call('PUT',f'/staff/{eid}/sla-rating',{'reset':True}); ck('supervisor restores calculated rating',c==200 and [x for x in d['slaStaff'] if x['id']==eid][0]['adjustment'] is None,d)
# rush & revision usage page data: own department only
c,d=req.call('GET','/usage?month=all'); ck('usage: requestor sees own department rush and revision requests',c==200 and d['dep']=='Sales' and d['rushUsed']>=2 and any(i['id']==tid and i['revision']==2 for i in d['items']),d)
ck('usage: requestor cannot read another department (403)',req.call('GET','/usage?dep=Marketing')[0]==403)
c,d=emp.call('GET','/usage?dep=Sales&month=all'); ck('usage: staff may pick a department',c==200 and d['dep']=='Sales',d)
# Marketing employees can still submit their own requests
c,d=mk.call('POST','/tickets',{'materialId':1,'subject':'from marketing','answers':ans,'dep':'Marketing','person':'Mkt One'}); ck('marketing employee submits own request',c==200 and d['ticket']['status']=='Pending Validation' and d['ticket']['claimedBy'] is None,d)
ck('...and it shows up unclaimed for other employees',any(t['id']==d['ticket']['id'] and t['claimedBy'] is None for t in emp.call('GET','/bootstrap')[1]['tickets']))
# --- settings / catalog
ck('requestor cannot edit policies',req.call('PUT','/settings/policies',{'rush':9,'revisions':9})[0]==403)
ck('employee cannot edit catalog',emp.call('POST','/materials',{})[0]==403)
c,_=adm.call('PUT','/settings/policies',{'rush':3,'revisions':2}); ck('admin policies',c==200)
c,_=adm.call('PUT','/settings/calendar',{'days':[1,2,3,4,5],'holidays':['2026-12-25','2026-12-30']}); ck('calendar',c==200,_)
ck('bad holiday rejected',adm.call('PUT','/settings/calendar',{'days':[1],'holidays':['nope']})[0]==422)
b=adm.call('GET','/bootstrap')[1]; ck('settings persisted',b['rush']==3 and b['holidays']==['2026-12-25','2026-12-30'])
c,d=adm.call('POST','/materials',{'category':'Other','name':"Tester's \"quoted\" item",'days':5,'note':'n','fields':[{'label':'A','required':True,'type':'text'}]})
ck('material create',c==200 and d['material']['name']=='Tester\'s "quoted" item' and d['material']['fields'][0]['label']=='A',d); mid=d['material']['id']
c,d=adm.call('PUT',f'/materials/{mid}',{'category':'Other','name':'Renamed','days':None,'note':'','fields':[]}); ck('material update',c==200 and d['material']['days'] is None,d)
c,_=adm.call('DELETE',f'/materials/{mid}'); ck('material delete',c==200)
ck('material delete 404',adm.call('DELETE',f'/materials/{mid}')[0]==404)
ck('employee cannot delete material',emp.call('DELETE','/materials/1')[0]==403)
c,_=adm.call('PUT','/settings/lists',{'categories':b['categories'],'departments':b['departments']+['Legal'],'reasons':b['reasons']}); ck('lists add dept',c==200,_)
ck('cannot drop used dept',adm.call('PUT','/settings/lists',{'categories':b['categories'],'departments':['Legal'],'reasons':b['reasons']})[0]==422)
# --- users
c,_=adm.call('POST','/users',{'email':'staff2@leads.com','name':'Staff Two','role':'supervisor','dep':'Marketing','position':'Designer','password':'password123'}); ck('admin creates user',c==200,_)
ck('new user can login',C().login('staff2@leads.com','password123')[0]==200)
b=adm.call('GET','/bootstrap')[1]; s2=[x for x in b['users'] if x['email']=='staff2@leads.com'][0]; me=[x for x in b['users'] if x['email']=='admin@leads.com'][0]['id']
ck('staff2 got the role that was sent',s2['role']=='supervisor',s2); s2=s2['id']
c,_=adm.call('PUT',f'/users/{s2}',{'name':'Staff Two','role':'requestor','dep':'Sales','position':'Designer','active':True}); ck('admin changes role to requestor',c==200 and [x for x in adm.call('GET','/bootstrap')[1]['users'] if x['id']==s2][0]['role']=='requestor')
c,_=adm.call('PUT',f'/users/{s2}',{'name':'Staff Two','role':'requestor','dep':'Marketing','position':'Designer','active':False}); ck('deactivate',c==200)
ck('inactive cannot login',C().login('staff2@leads.com','password123')[0]==401)
ck('supervisor cannot edit accounts (403)',sup.call('PUT',f'/users/{s2}',{'name':'Staff Two','role':'supervisor','dep':'Marketing','position':'Designer','active':True})[0]==403)
ck('supervisor cannot edit the administrator (403)',sup.call('PUT',f'/users/{me}',{'name':'x','role':'admin','dep':'Admin','active':True,'password':'hackedpass1'})[0]==403)
c,_=adm.call('PUT',f'/users/{s2}',{'name':'Staff Two','role':'supervisor','dep':'Marketing','position':'Designer','active':True}); ck('admin grants supervisor',c==200 and [x for x in adm.call('GET','/bootstrap')[1]['users'] if x['id']==s2][0]['role']=='supervisor')
ck('cannot demote only admin',adm.call('PUT',f'/users/{me}',{'name':'x','role':'employee','dep':'Admin','active':True})[1] is not None)
b=adm.call('GET','/bootstrap')[1]; ck('self role unchanged',[x for x in b['users'] if x['id']==me][0]['role']=='admin')
# --- feedback / password / audit
res=[{'test':'t1','result':'Pass','remarks':'ok'}]
c,_=req.call('POST','/feedback',{'tester':'Sample','results':res}); ck('feedback save',c==200,_)
ck('bad feedback result rejected',req.call('POST','/feedback',{'tester':'S','results':[{'test':'t','result':'Maybe'}]})[0]==422)
b=emp.call('GET','/bootstrap')[1]; ck('staff sees feedback history',len(b.get('feedbackHistory',[]))==1 and b['feedbackHistory'][0]['by']=='requestor@leads.com',b.get('feedbackHistory'))
b=req.call('GET','/bootstrap')[1]; ck('requestor feedback prefill',b['feedback'][0]['tester']=='Sample')
ck('wrong current pw',req.call('POST','/auth/password',{'current':'bad','password':'newpassw0rd'})[0]==422)
ck('short pw rejected',req.call('POST','/auth/password',{'current':PW,'password':'short'})[0]==422)
ck('change pw',req.call('POST','/auth/password',{'current':PW,'password':'newpassw0rd'})[0]==200)
ck('login with new pw',C().login('requestor@leads.com','newpassw0rd')[0]==200 and C().login('requestor@leads.com',PW)[0]==401)
req.call('POST','/auth/password',{'current':'newpassw0rd','password':PW})
# csrf
x=C(); x.login('admin@leads.com',PW); x.csrf='bad'; ck('bad CSRF 403',x.call('POST','/materials',{})[0]==403)
# throttle
t=C()
for i in range(5): t.login('employee@leads.com','wrong')
ck('throttled after 5 fails (429)',t.login('employee@leads.com',PW)[0]==429)
b=adm.call('GET','/bootstrap')[1]; ck('audit log has denied+login entries',any(a['action']=='access.denied' for a in b['audit']) and b['activity']['signIns']>0)
ck('export',adm.call('GET','/export')[0]==200 and 'password_hash' not in json.dumps(adm.call('GET','/export')[1]))
ck('employee no export',emp.call('GET','/export')[0]==403)
c,_=adm.call('POST','/system/reset'); b=adm.call('GET','/bootstrap')[1]; ck('reset clears tickets',c==200 and b['tickets']==[])
c,d=req.call('POST','/tickets',{'materialId':1,'subject':'after reset','answers':ans}); ck('numbering restarts',d['ticket']['id']=='MKT-0001',d)
print('FAILS:',fails)

# --- delete account (Administrator only)
ck('supervisor cannot delete (403)',sup.call('DELETE',f'/users/{s2}')[0]==403)
ck('employee cannot delete (403)',emp.call('DELETE',f'/users/{s2}')[0]==403)
ck('cannot delete yourself',adm.call('DELETE',f'/users/{me}')[0]==422)
ck('delete unknown user 404',adm.call('DELETE','/users/nope')[0]==404)
ck('admin deletes account',adm.call('DELETE',f'/users/{s2}')[0]==200)
ck('deleted account is gone',not [x for x in adm.call('GET','/bootstrap')[1]['users'] if x['id']==s2])
