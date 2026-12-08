"""Network-isolated SQL contract test; dependent entity tables are ID-only fixtures."""
from pathlib import Path
import subprocess, time
root=Path(__file__).resolve().parents[1]
name="voice-pilot-recording-test-20261208"
def run(args, text=None):
 return subprocess.run(args,input=text,text=True,capture_output=True,check=True).stdout
def sql(text):
 return run(["docker","exec","-i",name,"psql","-h","127.0.0.1","-U","postgres","-v","ON_ERROR_STOP=1"],text)
try:
 run(["docker","run","-d","--name",name,"--network","none","--tmpfs","/var/lib/postgresql/data","-e","POSTGRES_HOST_AUTH_METHOD=trust","postgres:17-alpine"])
 for _ in range(50):
  if subprocess.run(["docker","exec",name,"pg_isready","-h","127.0.0.1","-U","postgres"],capture_output=True).returncode==0:break
  time.sleep(.1)
 a=(root/"supabase/migrations/20260713105150_create_voice_copilot_knowledge.sql").read_text()
 a=a[a.index("create table if not exists public.voice_call_sessions"):];a=a[:a.index("create index")]
 b=(root/"supabase/migrations/20260916140000_voice_transcript_history.sql").read_text().replace("uuid references public.voice_call_attempts(id)","uuid")
 c=(root/"supabase/migrations/20261129170000_ops_pilot_rahim.sql").read_text()
 sql("create role anon;create role authenticated;create role service_role;create table voice_staff(id uuid primary key);create table voice_staff_devices(id uuid primary key);create table master_customers(id uuid primary key);"+a+b+c+"alter table voice_transcript_segments drop constraint voice_transcript_segments_speaker_check;alter table voice_transcript_segments add check(speaker in ('customer','operator','assistant','speaker_1','speaker_2'));")
 sql((root/"supabase/migrations/20261208143000_browser_call_recording.sql").read_text())
 print(sql((root/"tests/sql/voice-pilot-recording.integration.sql").read_text()))
 print("PASS: binding, durable retry, lease, idempotency, transcript validation and ACL")
finally:
 subprocess.run(["docker","rm","-f",name],capture_output=True)
