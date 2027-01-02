from pathlib import Path
import hashlib

source=Path("agent.py").read_bytes()
assert hashlib.sha256(source).hexdigest()=="9ce97d2f39d76fd30aac56fddd0f66f5585197fa34ecce5919738e1e767a6e8d"
lines=source.decode().splitlines(True)
lines[133:136]='''        important=bool(alarm-prior or set(urgent)-set(s.get("urgent",[])))
        interval=86400 if alarm=={"disk"} and not urgent else 7200
        if s.get("result")=="uncertain": interval=1800
        if prior and not important and now-s.get("attempt",0)<interval and s.get("result")!="offline":
'''
lines.insert(next(i for i,v in enumerate(lines) if v.startswith("    status=") and i>130),'    s["urgent"]=urgent'+chr(10))
lines.insert(lines.index("    alarm=set(alarms)"+chr(10))+1,'''    urgent=[]
    if "queue" in alarm:
        if 0<=x["age"]<120: alarm.remove("queue")
        elif x["age"]>=300: urgent.append("queue")
    if "disk" in alarm and min(x["disk"],x["docker"])<20480:
        urgent.append("disk")
    severe=x["available"]<768 or x["pressure"]>=200 or x["swap_free"]<2048
    if "memory" in alarm and severe: urgent.append("memory")
    if "memory" in alarm and not severe:
        if now-s.setdefault("ram_since",now)<60:
            alarm.remove("memory")
            save(f,s)
    elif "ram_since" in s:
        del s["ram_since"]
        save(f,s)
''')
candidate="".join(lines)
compile(candidate,"agent.py","exec")
with open("agent.next","x") as out:
    out.write(candidate)
