import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { money, STATUS_LABEL, downloadText } from '@/lib/fiscal-ui';

const PAGE_SIZE=20;
export default function ElectronicDocuments(){
 const {role}=useAuth();const admin=role==='admin';const {toast}=useToast();const qc=useQueryClient();const [params,setParams]=useSearchParams();const [busy,setBusy]=useState(false);const [reason,setReason]=useState('');const [decision,setDecision]=useState('mark_not_issued');
 const page=Math.max(1,Number(params.get('page'))||1), selected=params.get('detail');
 const change=(key:string,value:string)=>setParams(prev=>{const next=new URLSearchParams(prev);if(value)next.set(key,value);else next.delete(key);if(key!=='page'&&key!=='detail')next.set('page','1');return next;});
 const filters=['from','to','type','branch','register','cashier','internal','consecutive','key','receiver','state'].map(k=>params.get(k)||'');
 const options=useQuery({queryKey:['fiscal-filter-options'],queryFn:async()=>{const [s,c,p]=await Promise.all([supabase.from('supermarkets').select('id,name'),supabase.from('cash_registers').select('id,name'),supabase.from('profiles').select('id,full_name')]);return {branches:s.data??[],registers:c.data??[],cashiers:p.data??[]};}});
 const q=useQuery({queryKey:['electronic-documents',...filters,page],queryFn:async()=>{
  let req=supabase.from('comprobantes_electronicos').select('id,doc_type,status,numero_factura_interno,consecutivo_gti,clave_numerica,receptor_nombre,total,created_at,invoice_id,needs_admin_review,is_integration_test',{count:'exact'});
  const get=(k:string)=>params.get(k);
  if(get('from'))req=req.gte('created_at',get('from')+'T00:00:00-06:00');
  if(get('to'))req=req.lte('created_at',get('to')+'T23:59:59.999-06:00');
  if(get('type'))req=req.eq('doc_type',get('type')!);
  if(get('branch'))req=req.eq('supermarket_id',get('branch')!);
  if(get('register'))req=req.eq('cash_register_id',get('register')!);
  if(get('cashier'))req=req.eq('cashier_id',get('cashier')!);
  if(get('state'))req=req.eq('status',get('state')!);
  if(get('internal'))req=req.ilike('numero_factura_interno','%'+get('internal')!.replace(/[%_]/g,'')+'%');
  if(get('consecutive'))req=req.ilike('consecutivo_gti','%'+get('consecutive')!.replace(/[%_]/g,'')+'%');
  if(get('key'))req=req.ilike('clave_numerica','%'+get('key')!.replace(/[%_]/g,'')+'%');
  if(get('receiver'))req=req.ilike('receptor_nombre','%'+get('receiver')!.replace(/[%_]/g,'')+'%');
  const {data,error,count}=await req.order('created_at',{ascending:false}).order('id',{ascending:false}).range((page-1)*PAGE_SIZE,page*PAGE_SIZE-1);if(error)throw error;return {rows:data??[],count:count??0};
 }});
 const detail=useQuery({queryKey:['fiscal-document',selected],enabled:!!selected,queryFn:async()=>{
   const {data:doc,error}=await supabase.from('comprobantes_electronicos').select('*').eq('id',selected!).single();if(error)throw error;
   const logsOnly=()=>supabase.from('comprobantes_logs').select('*').eq('comprobante_id',doc.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(200);
   if(!doc.invoice_id){const logs=await logsOnly();if(logs.error)throw logs.error;return {doc,items:[],pays:[],logs:logs.data??[],sale:null};}
   const [items,pays,logs,sale]=await Promise.all([supabase.from('invoice_items').select('*').eq('invoice_id',doc.invoice_id).order('line_number'),supabase.from('payment_details').select('*').eq('invoice_id',doc.invoice_id),supabase.from('comprobantes_logs').select('*').eq('comprobante_id',doc.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(200),supabase.from('invoices').select('invoice_number,status').eq('id',doc.invoice_id).maybeSingle()]);
   if(items.error||pays.error||logs.error||sale.error)throw items.error||pays.error||logs.error||sale.error;
   return {doc,items:items.data??[],pays:pays.data??[],logs:logs.data??[],sale:sale.data};
 }});
 const refresh=()=>{qc.invalidateQueries({queryKey:['electronic-documents']});qc.invalidateQueries({queryKey:['fiscal-document',selected]});};
 const action=async(kind:string)=>{
   if(!selected)return;setBusy(true);
   try{
    if(kind==='nc'){
     const {error}=await supabase.rpc('pos_create_credit_note',{p_original_id:selected,p_reason:reason});if(error)throw error;toast({title:'Nota de crédito TEST creada (pendiente)'});
    }else{
     const fn=kind==='emit'?'gti-emit':kind==='reconcile'?'gti-reconcile':'gti-status';
     const body=kind==='emit'?{comprobante_id:selected}:kind==='reconcile'?{comprobante_id:selected,decision,reason}:{comprobante_id:selected,action:kind};
     const {data,error}=await supabase.functions.invoke(fn,{body});
     if(error||data?.error)throw new Error(data?.error??error?.message);
     if(kind==='pdf'&&data.pdf_base64){const bytes=Uint8Array.from(atob(data.pdf_base64),c=>c.charCodeAt(0));const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=`${detail.data?.doc.numero_factura_interno}.pdf`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
     toast({title:kind==='pdf'&&!data.available?'PDF no disponible (no afecta la emisión)':kind==='xml'&&!data.available?'XML aún no disponible':'Operación registrada',description:data.reason??data.outcome??data.status});
    }
   }catch(e){toast({title:'No se pudo completar',description:(e as Error).message,variant:'destructive'});}finally{setBusy(false);refresh();}
 };
 const d=detail.data?.doc;
 const selectFilter=(key:string,title:string,rows:{id:string;name:string}[]) => <div><Label>{title}</Label><Select value={params.get(key)||'all'} onValueChange={v=>change(key,v==='all'?'':v)}><SelectTrigger aria-label={title}><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem>{rows.map(r=><SelectItem value={r.id} key={r.id}>{r.name}</SelectItem>)}</SelectContent></Select></div>;
 return <div className="space-y-6"><div><h1 className="text-3xl font-bold">Facturación electrónica <Badge variant="outline">TEST</Badge></h1><p className="text-muted-foreground">Venta local ≠ emisión GTI ≠ aceptación Hacienda. Las pruebas de Postman no se importan aquí.</p></div>
 <Card><CardContent className="p-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
  {(['from','to'] as const).map((k,i)=><div key={k}><Label htmlFor={'filter-'+k}>{i===0?'Desde':'Hasta'}</Label><Input id={'filter-'+k} type="date" value={params.get(k)||''} onChange={e=>change(k,e.target.value)}/></div>)}
  {selectFilter('type','Tipo de documento',[{id:'TE',name:'TE (Tiquete)'},{id:'FE',name:'FE (Factura)'},{id:'NC',name:'NC (Nota de crédito)'}])}
  {selectFilter('state','Estado',Object.entries(STATUS_LABEL).map(([id,name])=>({id,name})))}
  {selectFilter('branch','Sucursal',options.data?.branches??[])}{selectFilter('register','Caja',options.data?.registers??[])}{selectFilter('cashier','Cajero',(options.data?.cashiers??[]).map(p=>({id:p.id,name:p.full_name??p.id})))}
  {[['internal','Número interno'],['consecutive','Consecutivo'],['key','Clave numérica'],['receiver','Receptor']].map(([k,title])=><div key={k}><Label htmlFor={'filter-'+k}>{title}</Label><Input id={'filter-'+k} value={params.get(k)||''} onChange={e=>change(k,e.target.value)}/></div>)}
 </CardContent></Card>
 <Card><CardContent className="p-4">{q.isLoading?<p>Cargando comprobantes…</p>:q.isError?<div role="alert">No se pudieron cargar los comprobantes. <Button onClick={()=>q.refetch()}>Reintentar</Button></div>:<>
  <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left">{['Fecha','Tipo','Número interno','Consecutivo','Receptor','Total','Estado','Detalle'].map(h=><th className="p-3" key={h}>{h}</th>)}</tr></thead><tbody>{q.data?.rows.map(r=><tr className="border-b" key={r.id}><td className="p-3">{new Date(r.created_at).toLocaleString('es-CR')}</td><td className="p-3">{r.doc_type}</td><td className="p-3 font-mono">{r.numero_factura_interno}{r.is_integration_test&&<Badge variant="outline" className="ml-2 font-sans">Prueba de integración</Badge>}</td><td className="p-3 font-mono">{r.consecutivo_gti||'—'}</td><td className="p-3">{r.receptor_nombre||'Sin receptor'}</td><td className="p-3">{money(r.total)}</td><td className="p-3">{STATUS_LABEL[r.status]}{r.needs_admin_review&&' · Revisión admin'}</td><td className="p-3"><Button variant="outline" onClick={()=>{setReason('');change('detail',r.id);}}>Ver detalle</Button></td></tr>)}</tbody></table></div>
  {!q.data?.rows.length&&<p className="text-center py-8">No hay comprobantes que coincidan. Solo aparecen emisiones preparadas desde la app.</p>}
  <div className="flex gap-3 items-center justify-end mt-4"><span>{q.data?.count} comprobantes · Página {page}</span><Button variant="outline" disabled={page===1} onClick={()=>change('page',String(page-1))}>Anterior</Button><Button variant="outline" disabled={page*PAGE_SIZE>=(q.data?.count??0)} onClick={()=>change('page',String(page+1))}>Siguiente</Button></div></>}
 </CardContent></Card>
 <Dialog open={!!selected} onOpenChange={open=>{if(!open)change('detail','');}}><DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>Detalle del comprobante <Badge variant="outline">TEST</Badge></DialogTitle><DialogDescription>Documento fiscal y cronología de intentos. No representa aceptación de Hacienda sin confirmación.</DialogDescription></DialogHeader>
 {detail.isLoading?<p>Cargando detalle…</p>:detail.isError?<p role="alert">No se pudo cargar el detalle. <Button onClick={()=>detail.refetch()}>Reintentar</Button></p>:d&&<div className="space-y-5">
 <div className="grid gap-3 sm:grid-cols-3"><Card><CardContent className="p-3"><p>Venta local</p><strong>{d.is_integration_test?'Prueba de integración: sin venta ni inventario':`${detail.data?.sale?.invoice_number} · ${detail.data?.sale?.status}`}</strong></CardContent></Card><Card><CardContent className="p-3"><p>Emisión GTI</p><strong>{STATUS_LABEL[d.status]}</strong></CardContent></Card><Card><CardContent className="p-3"><p>Hacienda</p><strong>{d.status==='ACCEPTED'?'Aceptado':d.status==='REJECTED'?'Rechazado':d.hacienda_estado||'Sin confirmación'}</strong></CardContent></Card></div>
 <dl className="grid gap-2 sm:grid-cols-2 text-sm"><div>Número interno: <span className="font-mono">{d.numero_factura_interno}</span></div><div>Sucursal / terminal: {d.gti_sucursal} / {d.gti_terminal}</div><div className="break-all">Consecutivo: {d.consecutivo_gti||'No asignado'}</div><div className="break-all">Clave: {d.clave_numerica||'No asignada'}</div><div>NumCarga: {d.gti_num_carga??'—'} · IdDocumento: {d.gti_id_documento??'—'}</div><div>Código: {d.gti_codigo??'—'} · Estado GTI: {d.gti_estado??'—'}</div></dl>
 {(d.gti_error||d.gti_detalle)&&<div role="alert" className="border rounded p-3"><p>{d.gti_error}</p><p>{d.gti_detalle}</p></div>}
 {d.status==='UNKNOWN'&&<p className="font-medium">Resultado indeterminado. No reenviar a ciegas: consulte GTI y revise duplicados. Una consulta negativa no garantiza que no se emitió.</p>}
 <div className="overflow-auto"><table className="w-full text-sm"><thead><tr>{['Producto / CABYS','Cantidad','Precio neto','Descuento','IVA','Total'].map(h=><th className="p-2 text-left" key={h}>{h}</th>)}</tr></thead><tbody>{detail.data?.items.map(i=><tr key={i.id} className="border-b"><td className="p-2">{i.product_name}<p className="font-mono text-xs">{i.cabys_code}</p></td><td>{i.quantity}</td><td>{money(i.unit_price)}</td><td>{money(i.discount_amount)}</td><td>{i.tax_rate}% · {money(i.tax_amount)}</td><td>{money(i.line_total)}</td></tr>)}{d.is_integration_test&&((d.fiscal_input as any)?.lines??[]).map((l:any,n:number)=><tr key={n} className="border-b"><td className="p-2">{l.description}<p className="font-mono text-xs">{l.cabys}</p></td><td>{l.quantity}</td><td>{money(l.unitPrice)}</td><td>{money(l.discountAmount)}</td><td>{l.taxPercent}%</td><td>—</td></tr>)}</tbody></table></div>
 <p>Subtotal {money(d.subtotal)} · Descuento {money(d.descuento_total)} · Impuestos {money(d.impuesto_total)} · <strong>Total {money(d.total)}</strong></p>
 <p>Pagos: {d.is_integration_test?`Efectivo: ${money(d.total)}`:detail.data?.pays.map(p=>`${p.method}: ${money(p.amount)}`).join(' · ')}</p>
 <div className="flex gap-2 flex-wrap">{admin&&<>{d.is_integration_test?<Button asChild variant="outline"><Link to="/gti-test">Enviar desde Prueba GTI</Link></Button>:<Button disabled={busy||d.status!=='PENDING'} onClick={()=>action('emit')}>Emitir en sandbox</Button>}<Button variant="outline" disabled={busy} onClick={()=>action('documento')}>Consultar documento GTI</Button><Button variant="outline" disabled={busy||!d.consecutivo_gti} onClick={()=>action('hacienda')}>Consultar Hacienda</Button><Button variant="outline" disabled={busy||!d.consecutivo_gti} onClick={()=>action('xml')}>Obtener XML</Button><Button variant="outline" disabled={busy||!d.consecutivo_gti} onClick={()=>action('pdf')}>Obtener PDF (opcional)</Button></>}
 {d.xml_firmado&&<Button variant="outline" onClick={()=>downloadText(d.xml_firmado!,`${d.numero_factura_interno}-firmado.xml`,'application/xml')}>Descargar XML firmado</Button>}{d.xml_respuesta&&<Button variant="outline" onClick={()=>downloadText(d.xml_respuesta!,`${d.numero_factura_interno}-respuesta.xml`,'application/xml')}>Descargar XML respuesta</Button>}</div>
 {admin&&(d.status==='UNKNOWN'||d.status==='ERROR')&&<Card><CardHeader><CardTitle>Conciliación controlada</CardTitle></CardHeader><CardContent className="space-y-3"><p>Decisión manual auditada. Antes de reenviar UNKNOWN consulte GTI; el mismo número interno puede duplicarse.</p><Select value={decision} onValueChange={setDecision}><SelectTrigger aria-label="Decisión de conciliación"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="mark_not_issued">Cerrar como no emitido (asumiendo el riesgo)</SelectItem><SelectItem value="requeue_same">Reencolar la misma solicitud (riesgo de duplicado)</SelectItem><SelectItem value="requeue_rebuild">Rearmar solicitud (solo ERROR)</SelectItem></SelectContent></Select><Label htmlFor="reconcile-reason">Motivo y evidencia (mínimo 10 caracteres)</Label><Textarea id="reconcile-reason" value={reason} onChange={e=>setReason(e.target.value)}/><Button disabled={busy||reason.trim().length<10} onClick={()=>action('reconcile')}>Confirmar decisión auditada</Button></CardContent></Card>}
 {admin&&d.doc_type==='FE'&&!d.is_integration_test&&['ISSUED','ACCEPTED'].includes(d.status)&&<Card><CardContent className="p-4 space-y-3"><p>Nota de crédito total (FE) · Devuelve existencias y registra la devolución local. Requiere fecha real del XML firmado original. NC parcial / sobre TE aún no validadas.</p><Label htmlFor="credit-reason">Motivo de anulación</Label><Textarea id="credit-reason" value={reason} onChange={e=>setReason(e.target.value)}/><Button disabled={busy||reason.trim().length<5||!d.original_emission_at} onClick={()=>action('nc')}>Crear nota de crédito TEST pendiente</Button></CardContent></Card>}
 <details><summary>Solicitud fiscal inmutable / respuesta GTI</summary><pre className="text-xs whitespace-pre-wrap break-all mt-2">{JSON.stringify(d.request_fiscal,null,2)}</pre><pre className="text-xs whitespace-pre-wrap break-all">{JSON.stringify(d.gti_respuesta,null,2)}</pre></details>
 <h2 className="font-semibold text-lg">Cronología de intentos</h2>{detail.data?.logs.map(l=><div key={l.id} className="border-l-2 pl-4 py-2"><p className="text-sm font-medium">{new Date(l.created_at).toLocaleString('es-CR')} · {l.accion} · {l.estado_resultado} {l.http_status&&`HTTP ${l.http_status}`}</p><p className="text-sm">{l.mensaje}</p>{l.response_payload&&<details><summary className="text-sm">Respuesta registrada</summary><pre className="text-xs whitespace-pre-wrap break-all">{JSON.stringify(l.response_payload,null,2)}</pre></details>}</div>)}
 </div>}
 </DialogContent></Dialog></div>;
}
