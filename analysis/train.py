import zipfile,xml.etree.ElementTree as E,json,math,statistics,collections,datetime,re,sys
from pathlib import Path
if len(sys.argv) != 2:
 raise SystemExit('Usage: python3 analysis/train.py /path/to/tasks.xlsx')
src=Path(sys.argv[1])
z=zipfile.ZipFile(src);n={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
ss=[''.join(x.itertext()) for x in E.fromstring(z.read('xl/sharedStrings.xml'))]
root=E.fromstring(z.read('xl/worksheets/sheet1.xml'))
rows=[]
for row in root.findall('.//m:sheetData/m:row',n):
 d={}
 for c in row.findall('m:c',n):
  ref=c.get('r');col=re.match('[A-Z]+',ref).group();v=c.find('m:v',n);inline=c.find('m:is',n);value=v.text if v is not None else ''.join(inline.itertext()) if inline is not None else ''
  if c.get('t')=='s' and value:value=ss[int(value)]
  d[col]=value
 rows.append(d)
head=rows[0];items=[]
for row in rows[1:]:
 r={head[k]:v for k,v in row.items() if k in head and head[k]}
 try:
  created=float(r['Task Creation Date']);due=float(r['Due Date']);done=float(r['Date Completed']);final=float(r['Deadline']);y=int(float(r['is_delayed']));lead=int(float(r['allocated_lead_days']))
  if not (0<=lead<=365 and y in (0,1)):continue
  items.append(dict(created=created,due=due,done=done,final=final,y=y,lead=lead,category=r.get('Category','Other'),priority=r.get('Priority','Medium'),repeat=r.get('is_repeated','No'),name=r.get('Task Name',''),shift=int(float(r.get('is_shifted',0) or 0))))
 except (KeyError,ValueError):pass
items.sort(key=lambda x:(x['created'],x['due'],x['name']))
split=int(len(items)*.8);train,test=items[:split],items[split:]
# Empirical shrinkage model. Inputs are available at task creation; completion/shift columns never enter predictions.
rate=sum(x['y'] for x in train)/len(train)
def groupkey(x):return (x['category'],x['priority'],x['repeat'])
def leadbin(lead):
 return '0-3' if lead<=3 else '4-7' if lead<=7 else '8-14' if lead<=14 else '15-30' if lead<=30 else '31+'
def counts(rows):
 d=collections.defaultdict(lambda:[0,0,[]])
 for x in rows:
  for k in [('all',),('category',x['category']),('category_priority',x['category'],x['priority']),('full',*groupkey(x)),('lead',leadbin(x['lead'])),('category_lead',x['category'],leadbin(x['lead'])),('priority_lead',x['priority'],leadbin(x['lead']))]:
   d[k][0]+=x['y'];d[k][1]+=1;d[k][2].append(x['done']-x['created'])
 return d
c=counts(train)
def pred(x):
 p=rate
 for k,alpha in [(('category',x['category']),60),(('category_priority',x['category'],x['priority']),35),(('full',*groupkey(x)),25)]:
  a,n,_=c[k];p=(a+alpha*p)/(n+alpha)
 for k,alpha in [(('lead',leadbin(x['lead'])),90),(('category_lead',x['category'],leadbin(x['lead'])),60),(('priority_lead',x['priority'],leadbin(x['lead'])),45)]:
  a,n,_=c[k];p=(a+alpha*p)/(n+alpha)
 return p
# A group risk alone is insufficient for a requested deadline: estimate completion duration from comparable history.
def duration(x):
 for k in [('full',*groupkey(x)),('category_priority',x['category'],x['priority']),('category',x['category']),('all',)]:
  _,n,ds=c[k]
  if n>=25:return max(1,math.ceil(sorted(ds)[min(n-1,math.ceil(.8*n)-1)]))
 return 7
scores=[pred(x) for x in test];ys=[x['y'] for x in test]
brier=sum((p-y)**2 for p,y in zip(scores,ys))/len(test);baseline=sum((rate-y)**2 for y in ys)/len(test)
acc=sum((p>=.5)==bool(y) for p,y in zip(scores,ys))/len(test)
pos=[p for p,y in zip(scores,ys) if y];neg=[p for p,y in zip(scores,ys) if not y]
auc=sum((a>b)+.5*(a==b) for a in pos for b in neg)/(len(pos)*len(neg)) if pos and neg else None
# Deadline-specific check: predict completion after the ORIGINAL due date, which is observable at creation.
def completion_risk(x):
 for k in [('full',*groupkey(x)),('category_priority',x['category'],x['priority']),('category',x['category']),('all',)]:
  _,n,ds=c[k]
  if n>=25:return (sum(d>x['lead'] for d in ds)+2)/(n+4)
 return .5
completion_scores=[completion_risk(x) for x in test]
completion_labels=[int(x['done']>x['due']) for x in test]
completion_brier=sum((p-y)**2 for p,y in zip(completion_scores,completion_labels))/len(test)
completion_base=sum(completion_labels)/len(test)
completion_baseline_brier=sum((completion_base-y)**2 for y in completion_labels)/len(test)
completion_accuracy=sum((p>=.5)==bool(y) for p,y in zip(completion_scores,completion_labels))/len(test)
completion_pos=[p for p,y in zip(completion_scores,completion_labels) if y]
completion_neg=[p for p,y in zip(completion_scores,completion_labels) if not y]
completion_auc=sum((a>b)+.5*(a==b) for a in completion_pos for b in completion_neg)/(len(completion_pos)*len(completion_neg))
cats=collections.defaultdict(lambda:[0,0])
for x in items:cats[x['category']][0]+=x['y'];cats[x['category']][1]+=1
model={'sourceRows':len(items),'trainingRows':len(train),'testRows':len(test),'trainingDelayRate':rate,'testDelayRate':sum(ys)/len(ys),'brier':brier,'baselineBrier':baseline,'accuracyAt50':acc,'auc':auc,'candidateDeadlineBrier':completion_brier,'candidateDeadlineBaselineBrier':completion_baseline_brier,'candidateDeadlineAccuracy':completion_accuracy,'candidateDeadlineAuc':completion_auc,'categories':{k:{'delayed':a,'total':b,'rate':a/b} for k,(a,b) in sorted(cats.items())},'groups':[{'key':list(k),'delayed':a,'total':n,'durationP80':max(1,math.ceil(sorted(ds)[min(n-1,math.ceil(.8*n)-1)])),'durations':sorted(ds)} for k,(a,n,ds) in c.items() if k[0]!='all']}
Path('server/delay-model.json').write_text(json.dumps(model,separators=(',',':')))
Path('analysis/results.json').write_text(json.dumps({k:v for k,v in model.items() if k!='groups'},indent=2))
print(json.dumps({k:v for k,v in model.items() if k not in ('groups','categories')},indent=2))
print('category count',len(cats))
