import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const app=express();
app.use(cors());
app.use(express.json({limit:'100kb'}));
const PORT=process.env.PORT||10000;
const URL=process.env.SUPABASE_URL;
const KEY=process.env.SUPABASE_ANON_KEY;
if(!URL||!KEY) console.warn('Missing SUPABASE_URL or SUPABASE_ANON_KEY environment variables.');
function supabaseFor(req){
 const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
 if(!token) return null;
 return createClient(URL,KEY,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{persistSession:false,autoRefreshToken:false}});
}
async function auth(req,res,next){
 try{
  const sb=supabaseFor(req);if(!sb)return res.status(401).json({error:'Sign in required'});
  const {data:{user},error}=await sb.auth.getUser();
  if(error||!user)return res.status(401).json({error:'Invalid or expired session'});
  req.sb=sb;req.user=user;next();
 }catch(e){res.status(500).json({error:'Authentication error'});}
}
app.get('/api/health',(_req,res)=>res.json({ok:true,service:'ZawadiPay API'}));
app.get('/api/profile',auth,async(req,res)=>{
 const {data,error}=await req.sb.from('profiles').select('full_name,phone,address,referral_code').eq('id',req.user.id).maybeSingle();
 if(error)return res.status(500).json({error:error.message});
 if(!data){
  const code='ZP'+req.user.id.replace(/-/g,'').slice(0,8).toUpperCase();
  const {data:created,error:insertError}=await req.sb.from('profiles').insert({id:req.user.id,email:req.user.email,referral_code:code}).select('full_name,phone,address,referral_code').single();
  if(insertError)return res.status(500).json({error:insertError.message});
  return res.json({profile:created});
 }
 res.json({profile:data});
});
app.put('/api/profile',auth,async(req,res)=>{
 const full_name=String(req.body.full_name||'').trim();
 const phone=String(req.body.phone||'').trim();
 const address=String(req.body.address||'').trim();
 if(full_name.length<2)return res.status(400).json({error:'Enter your full legal name'});
 if(full_name.length>120||phone.length>30||address.length>300)return res.status(400).json({error:'Profile field too long'});
 const {data,error}=await req.sb.from('profiles').upsert({id:req.user.id,email:req.user.email,full_name,phone,address},{onConflict:'id'}).select('full_name,phone,address,referral_code').single();
 if(error)return res.status(500).json({error:error.message});
 res.json({profile:data});
});
app.get('/api/wallet',auth,async(req,res)=>{
 const {data,error}=await req.sb.from('wallet_ledger').select('amount_kes').eq('user_id',req.user.id);
 if(error)return res.status(500).json({error:error.message});
 const balance=(data||[]).reduce((sum,row)=>sum+Number(row.amount_kes||0),0);
 res.json({balance:Number(balance.toFixed(2))});
});
app.get('/api/transactions',auth,async(req,res)=>{
 const {data,error}=await req.sb.from('wallet_ledger').select('id,entry_type,amount_kes,status,created_at').eq('user_id',req.user.id).order('created_at',{ascending:false}).limit(100);
 if(error)return res.status(500).json({error:error.message});
 res.json({transactions:data||[]});
});
app.get('/api/referrals',auth,async(req,res)=>{
 const {data:profile,error}=await req.sb.from('profiles').select('referral_code').eq('id',req.user.id).maybeSingle();
 if(error)return res.status(500).json({error:error.message});
 const {data:rows,error:refError}=await req.sb.from('referrals').select('status,reward_kes').eq('referrer_id',req.user.id);
 if(refError)return res.status(500).json({error:refError.message});
 const qualified=(rows||[]).filter(x=>x.status==='qualified');
 res.json({code:profile?.referral_code||'',count:qualified.length,earned:qualified.reduce((s,x)=>s+Number(x.reward_kes||100),0)});
});
// Do not add client-facing ledger insertion. Deposits must be created by a verified payment webhook.
app.use('/api/*',(_req,res)=>res.status(404).json({error:'API route not found'}));
const __dirname=path.dirname(fileURLToPath(import.meta.url));
const dist=path.join(__dirname,'..','dist');
app.use(express.static(dist));
app.get('*',(req,res)=>res.sendFile(path.join(dist,'index.html')));
app.listen(PORT,'0.0.0.0',()=>console.log(`ZawadiPay running on ${PORT}`));
