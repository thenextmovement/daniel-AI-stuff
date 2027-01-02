from pathlib import Path
src=Path("agent.next").read_text()
BASE=Path(".")
state={}
def read(f): return state.copy()
def save(f,s): state.clear(); state.update(s)
def content(x,a): return sorted(a)
def mail(mode,subject,body): return result
exec(src[src.index("def notify("):src.index("def main(")])
def check(t,alarms,want,**values):
    x=dict(ts=200000+t,age=0,disk=26711,docker=190000,available=1200,pressure=0,swap_free=4000)
    x.update(values)
    got=notify(x,alarms.split())
    assert got==want,(t,got,want)
result="accepted"
check(0,"disk",result)
for i in range(1,48): check(i*1800,"disk","suppressed")
check(86400,"disk",result)
check(86410,"disk",result,disk=20000)
check(86420,"disk queue","suppressed",age=119)
check(86430,"disk queue",result,age=120)
check(86610,"disk queue",result,age=300)
check(86620,"disk queue","suppressed",age=310)
for a in "oom restart ready offers db container failed relay missed".split():
    state.update(alarm=["disk"])
    check(86630,"disk "+a,result)
check(93829,"disk missed","suppressed")
check(93830,"disk missed",result)
check(94009,"","recovering")
check(94010,"",result)
check(94020,"memory","quiet")
check(94030,"","quiet")
check(94200,"memory","quiet")
check(94259,"memory","quiet")
check(94260,"memory",result)
check(94261,"memory",result,available=500)
result="offline"
check(94300,"restart",result)
check(94419,"restart","pending")
result="accepted"
check(94420,"restart",result)
print("PASS disk queue critical recovery RAM retry")
