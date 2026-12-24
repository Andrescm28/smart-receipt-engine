import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { authenticate, json } from '../_shared/gti/server.ts';
const Body=z.object({email:z.string().email().max(254),password:z.string().min(6).max(128),full_name:z.string().trim().min(1).max(100),role:z.enum(['admin','cashier','inventory','accountant']),supermarket_id:z.string().uuid().nullable().optional()});
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response('ok',{headers:corsHeaders});
 if(req.method!=='POST')return json({error:'Método no permitido'},405);
 try{
  const caller=await authenticate(req);if(caller instanceof Response)return caller;
  if(!caller.isAdmin)return json({error:'Solo el administrador puede crear usuarios'},403);
  const parsed=Body.safeParse(await req.json().catch(()=>null));if(!parsed.success)return json({error:'Datos de usuario inválidos',fields:parsed.error.flatten().fieldErrors},400);
  const {email,password,full_name,role,supermarket_id}=parsed.data;
  if(supermarket_id){const {data:s}=await caller.admin.from('supermarkets').select('id').eq('id',supermarket_id).eq('active',true).maybeSingle();if(!s)return json({error:'Supermercado no válido'},400);}
  const {data,error}=await caller.admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name,role,supermarket_id:supermarket_id??''}});
  if(error)return json({error:'No se pudo crear el usuario. Revise que el correo no esté registrado y la contraseña cumpla los requisitos.'},400);
  return json({ok:true,user_id:data.user?.id});
 }catch{return json({error:'No se pudo crear el usuario'},500);}
});
