export async function register(){
 if(process.env.NEXT_RUNTIME==='nodejs'&&process.env.NODE_ENV==='production'&&process.env.NEXT_PHASE!=='phase-production-build'&&process.env.SUPABASE_SERVICE_ROLE_KEY){
  const {startDailyReviewWorker}=await import('./lib/ops/voice-daily-review');
  startDailyReviewWorker();
 }
}
