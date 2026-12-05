import json,pathlib
root=pathlib.Path(__file__).parent
p=json.loads((root/'baseline.json').read_text())
anchor="let overpaymentAccepted = false;"
assert p['node']['parameters']['jsCode'].count(anchor)==1
p['node']['parameters']['jsCode']=p['node']['parameters']['jsCode'].replace(anchor,(root/'principal-proof.js').read_text()+'\n'+anchor)
p['terminalNode']={'id':'manual-paid-principal-terminal','name':'Already Booked Principal Terminal?','type':'n8n-nodes-base.if','typeVersion':2.3,'position':[1100,-400],'parameters':{'options':{},'conditions':{'options':{'version':2,'leftValue':'','caseSensitive':True,'typeValidation':'strict'},'combinator':'and','conditions':[{'id':'principal-terminal-check','operator':{'type':'boolean','operation':'true','singleValue':True},'leftValue':'={{ $json._manualPaidOutcome === "EXACT_INVOICE_PAID" && $json.action === "PRINCIPAL_ALREADY_PAID" }}','rightValue':''}]}}}
p['connections']={'Select Unique Qonto Payment':{'main':[[{'node':'Already Booked Principal Terminal?','type':'main','index':0}]]},'Already Booked Principal Terminal?':{'main':[[{'node':'Prepare Manual Paid Reconciliation Completion','type':'main','index':0}],[{'node':'Qonto Match Unique?','type':'main','index':0}]]}}
(root/'candidate.json').write_text(json.dumps(p,ensure_ascii=False,indent=2)+'\n')
