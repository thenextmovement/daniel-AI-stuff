import json,sys,hashlib
import numpy as np
from pathlib import Path
rows=json.loads(Path(sys.argv[1]).read_text())
GROUPS={'NT-1':'Messebau, Ladenbau & Raumgestaltung','NT-2':'Gastronomie, Cafés, Bars & Hotellerie','NT-4':'Agenturen & Eventdienstleister','NT-8':'Privat','NT-10':'Institutionen, Bildung & Vereine','NT-11':'Messebau, Ladenbau & Raumgestaltung','NT-13':'Gesundheit, Fitness & Beauty','NT-14':'Immobilien','NT-15':'Gesundheit, Fitness & Beauty'}
groups=sorted(set(GROUPS.values()))
names=['intercept','age_log','age_log_squared','amount_log','amount_unknown','inquiry_lag_log','lag_unknown','business','private','previous_order','previous_request','viewed','recent_view']+['group:'+g for g in groups]+['amount_group:'+g for g in groups]
def features(r,d):
 a=np.log1p(min(d,180)); price=np.log(max(1,r['amount'])/1000) if r['amount'] else 0
 lag=np.log1p(min(max(0,r['lag']),180)) if r['lag'] is not None else 0
 g=GROUPS.get(r['segment']); viewed=r['viewed'] is not None and r['viewed']<=d
 return [1,a,a*a,price,r['amount'] is None,lag,r['lag'] is None,r['buyer']=='B2B',r['buyer']=='Privat',r['repeat_buyer'],r['repeat_request'],viewed,viewed and d-r['viewed']<=3]+[g==v for v in groups]+[price if g==v else 0 for v in groups]
def matrix(data):
 X=[]; y=[]
 for r in data:
  for d in range(min(180,int(r['observed']))):
   if r['win'] is not None and r['win']<d:break
   X.append(features(r,d)); y.append(r['win'] is not None and d<=r['win']<d+1)
   if y[-1]:break
 return np.array(X,dtype=float),np.array(y,dtype=float)
def fit(X,y,penalty):
 b=np.zeros(X.shape[1]); b[0]=np.log((y.mean()+1e-6)/(1-y.mean()+1e-6))
 reg=np.eye(len(b))*penalty; reg[0,0]=0; reg[1,1]=reg[2,2]=.05
 # Stronger shrinkage for sparse segment/price interactions.
 for i in range(13+len(groups),len(b)):reg[i,i]=penalty*4
 for _ in range(40):
  p=1/(1+np.exp(-np.clip(X@b,-30,30))); w=p*(1-p)
  step=np.linalg.solve((X.T*w)@X+reg, X.T@(y-p)-reg@b)
  def loss(v):
   z=X@v
   return np.sum(np.logaddexp(0,z)-y*z)+.5*v@reg@v
  rate=1.; old=loss(b)
  while rate>1e-6 and loss(b+rate*step)>old:rate*=.5
  b+=rate*step
  if np.max(np.abs(rate*step))<1e-7:break
 return b
def prob(r,d,b,h):
 # Forecasts may only use views already known at prediction time.
 r={**r,'viewed':r['viewed'] if r['viewed'] is not None and r['viewed']<=d else None}
 survival=1
 for j in range(h):survival*=1-1/(1+np.exp(-np.clip(np.dot(features(r,d+j),b),-30,30)))
 return 1-survival
# Out-of-time holdout; remove all test customers from training.
cut='2026-10-01'; test=[r for r in rows if r['sent_day']>=cut]
testkeys={r['split_key'] for r in test}; train=[r for r in rows if r['sent_day']<cut and r['split_key'] not in testkeys]
X,y=matrix(train); candidates=[]
for penalty in [2,10,40]:
 b=fit(X,y,penalty); metrics={}
 for h in [1,3,5]:
  vals=[(prob(r,d,b,h),float(r['win'] is not None and d<=r['win']<d+h)) for r in test for d in [0,1,3,7,14,30,60] if r['observed']>=d+h and (r['win'] is None or r['win']>=d)]
  ps=np.array([v[0] for v in vals]); ys=np.array([v[1] for v in vals])
  top=ys[np.argsort(-ps)[:max(1,len(vals)//5)]]
  metrics[str(h)]={'n':len(vals),'brier':float(np.mean((ps-ys)**2)),'observed':float(ys.mean()),'predicted':float(ps.mean()),'topQuintileRate':float(top.mean())}
 candidates.append((metrics['5']['brier'],penalty,metrics))
_,penalty,metrics=min(candidates)
X,y=matrix(rows); b=fit(X,y,penalty)
out={'version':'2026-12-05-v1','cutoff':'2026-12-05T00:00:00Z','method':'ridge discrete-time logistic hazard; 24-hour days from first evidenced send; administrative censoring; one case per request','cases':len(rows),'wins':sum(r['win'] is not None for r in rows),'personDays':len(y),'amountCases':sum(r['amount'] is not None for r in rows),'segmentCases':sum(GROUPS.get(r['segment']) is not None for r in rows),'groups':groups,'features':names,'coefficients':[round(float(x),9) for x in b],'penalty':penalty,'sourceSha256':hashlib.sha256(Path(sys.argv[1]).read_bytes()).hexdigest(),'validation':{'type':'out-of-time holdout from 2026-10-01; customer-disjoint; hyperparameter selection, not independent final validation','trainCases':len(train),'testCases':len(test),'horizons':metrics},'limitations':['Archive observed only until archive date 2026-07-29.','Amounts available only in archived offers; modern missing amounts are not zero.','Sparse industry/amount effects strongly shrunk; no reliable per-cell calibration.','Communication interpretation and current view counts are separate ranking signals, not fitted probabilities.','Historical classifications may postdate inquiries; prospective calibration pending.','No causal claim about calling; probabilities conditional on still-open offer.']}
Path('src/lib/ops/voice-opportunity-model.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps({k:out[k] for k in ['cases','wins','amountCases','segmentCases','personDays','penalty','validation']},indent=2))

