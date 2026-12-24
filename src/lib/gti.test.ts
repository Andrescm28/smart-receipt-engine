import { describe, it, expect, vi } from 'vitest';
import { buildGtiDocument, toScaled, type FiscalDocumentInput } from '../../supabase/functions/_shared/gti/payload';
import { extractFiscalEmissionDate, interpretCargarDocumento, interpretEstadoHacienda, interpretConsultaDocumento, parseJsonPreservingDigits } from '../../supabase/functions/_shared/gti/response';
import { runEmission, type EmitDeps } from '../../supabase/functions/_shared/gti/emit-core';
import { gtiCargarDocumento, gtiConsultaDocumento, GTI_SANDBOX_BASE } from '../../supabase/functions/_shared/gti/client';
import { redactDeep } from '../../supabase/functions/_shared/gti/sanitize';

const input = ():FiscalDocumentInput=>({docType:'TE',numCuenta:'4423',sucursal:3,terminal:1,codigoActividad:'4711.1',numeroFactura:'FIXTURE-INTERNO',expectedTotal:7901,
 lines:[
 {cabys:'2316100000100',description:'Arroz blanco fortificado',quantity:2,unitPrice:1000,discountAmount:0,taxCode:1,taxRateCode:2,taxPercent:1,unitCode:1,isService:false},
 {cabys:'2211001030000',description:'Leche entera',quantity:3,unitPrice:700,discountAmount:0,taxCode:1,taxRateCode:2,taxPercent:1,unitCode:1,isService:false},
 {cabys:'3532201060000',description:'Detergente en polvo',quantity:1,unitPrice:2500,discountAmount:500,discountCode:'06',discountDetail:'Promocion supermercado',taxCode:1,taxRateCode:8,taxPercent:13,unitCode:1,isService:false},
 {cabys:'3229200000000',description:'Libro infantil impreso',quantity:1,unitPrice:1500,discountAmount:0,taxCode:1,taxRateCode:10,taxPercent:0,unitCode:1,isService:false}],
 payments:[{gtiCode:'1',amount:3000},{gtiCode:'2',amount:4901}]
});
const success=()=>({httpStatus:202,bodyText:JSON.stringify({NumCarga:123,Estado:1,Fecha:'2026-01-01',Respuestas:[{Codigo:0,NumDoc:'FIXTURE-INTERNO',IdDocumento:48911,Consecutivo:'00300001040000003249',ClaveNumerica:'1'.repeat(50)}]}),timedOut:false,networkError:null});

describe('GTI document fixture supplied by the owner',()=>{
 it('reproduces the exact tested TE payload and totals, with MedioPagos',()=>{
  const body=buildGtiDocument(input());
  expect(body).toEqual({NumCuenta:4423,Documentos:[{
   Encabezado:{TipoDoc:4,SituacionEnvio:1,CantDeci:2,Sucursal:3,CodigoActividad:'4711.1',Terminal:1,Moneda:1,CondicionVenta:'01',NumeroFactura:'FIXTURE-INTERNO',MedioPagos:[{TipoMedioPago:'1',TotalMedioPago:3000},{TipoMedioPago:'2',TotalMedioPago:4901}]},
   Lineas:[
    {Codigo:'2316100000100',Cantidad:2,UnidadMedida:1,Descripcion:'Arroz blanco fortificado',PrecioUnitario:1000,Impuestos:[{CodigoImp:1,CodigoTarifa:2,MontoImp:20,PorcentajeImp:1}]},
    {Codigo:'2211001030000',Cantidad:3,UnidadMedida:1,Descripcion:'Leche entera',PrecioUnitario:700,Impuestos:[{CodigoImp:1,CodigoTarifa:2,MontoImp:21,PorcentajeImp:1}]},
    {Codigo:'3532201060000',Cantidad:1,UnidadMedida:1,Descripcion:'Detergente en polvo',PrecioUnitario:2500,MontoDescuento:500,CodigoDescuento:'06',DetalleDescuento:'Promocion supermercado',Impuestos:[{CodigoImp:1,CodigoTarifa:8,MontoImp:260,PorcentajeImp:13}]},
    {Codigo:'3229200000000',Cantidad:1,UnidadMedida:1,Descripcion:'Libro infantil impreso',PrecioUnitario:1500,Impuestos:[{CodigoImp:1,CodigoTarifa:10,MontoImp:0,PorcentajeImp:0}]}],
   Totales:{TotalMercaGravada:6600,TotalMercaExenta:1500,TotalGravado:6600,TotalExento:1500,TotalVenta:8100,TotalDescuento:500,TotalVentaNeta:7600,TotalImpuesto:301,TotalImpVenta:301,TotalImpOtros:0,TotalComprobante:7901},Extra:{EsVersion4_4:true}}]});
 });
 it('puts a FE juridical receptor inside Encabezado',()=>{const i=input();i.docType='FE';i.receptor={tipoIdent:2,identificacion:'3101000000',nombre:'Empresa de prueba'};const b=buildGtiDocument(i);expect(b.Documentos[0].Encabezado).toMatchObject({TipoDoc:1,Receptor:{TipoIdent:2,Identificacion:'3101000000',Nombre:'Empresa de prueba'}});});
 it('requires a FE receptor',()=>{const i=input();i.docType='FE';expect(()=>buildGtiDocument(i)).toThrow('Falta el receptor');});
 it('does not allow a receiver on TE',()=>{const i=input();i.receptor={tipoIdent:1,identificacion:'123456789',nombre:'Prueba'};expect(()=>buildGtiDocument(i)).toThrow('no lleva receptor');});
 it('keeps a full NC as an independent positive document with an original reference',()=>{const i=input();i.docType='NC';i.receptor={tipoIdent:2,identificacion:'3101000000',nombre:'Prueba'};i.referencia={TipoDocRef:1,NumeroRef:'00300001010000003249',AccionRef:1,RazonNota:'Anulación total',FechaRef:'2026-01-01T10:20:30'};const b=buildGtiDocument(i);expect(b.Documentos[0].Referencia).toEqual(i.referencia);expect(b.Documentos[0].Totales).toMatchObject({TotalComprobante:7901});});
 it('blocks partial NC and NC referencing TE',()=>{const i=input();i.docType='NC';i.receptor={tipoIdent:2,identificacion:'3101000000',nombre:'Prueba'};i.referencia={TipoDocRef:4,NumeroRef:'00300001040000003249',AccionRef:1,RazonNota:'Anulación',FechaRef:'2026-01-01T10:20:30'};expect(()=>buildGtiDocument(i)).toThrow('sobre factura');i.referencia.TipoDocRef=1;i.referencia.AccionRef=2;expect(()=>buildGtiDocument(i)).toThrow('anulación total');});
 it('rejects an unclassified zero-rate line rather than calling it exempt',()=>{const i=input();i.lines[3].taxRateCode=null;expect(()=>buildGtiDocument(i)).toThrow('sin clasificar');});
 it('rejects prices or totals that do not reconcile',()=>{const i=input();i.expectedTotal=7900;expect(()=>buildGtiDocument(i)).toThrow('no coincide');});
 it('rejects payment sums that do not cover the total',()=>{const i=input();i.payments[0].amount=2999;expect(()=>buildGtiDocument(i)).toThrow('no suman');});
 it('rounds monetary decimals exactly half away from zero',()=>{expect(toScaled('1.005',2,'money')).toBe(101);expect(toScaled('0.145',2,'money')).toBe(15);});
});

describe('GTI result states',()=>{
 it('202 alone is never a document success',()=>{expect(interpretCargarDocumento({...success(),bodyText:'{"Estado":1}'},'FIXTURE-INTERNO').outcome).toBe('UNKNOWN');});
 it('code 0 is ISSUED, not accepted by Hacienda',()=>{expect(interpretCargarDocumento(success(),'FIXTURE-INTERNO').outcome).toBe('ISSUED');});
 it('timeout is UNKNOWN',()=>{expect(interpretCargarDocumento({...success(),timedOut:true},'FIXTURE-INTERNO').outcome).toBe('UNKNOWN');});
 it('a 500 without a document result is UNKNOWN',()=>{expect(interpretCargarDocumento({...success(),httpStatus:500,bodyText:'server error'},'FIXTURE-INTERNO').outcome).toBe('UNKNOWN');});
 it('unrecognized codes retain their code and stay unknown',()=>{const r=interpretCargarDocumento({...success(),bodyText:'{"Respuestas":[{"Codigo":999,"Detalle":"x"}]}'},'FIXTURE-INTERNO');expect(r.outcome).toBe('UNKNOWN');expect(r.codigo).toBe('999');});
 it('keeps 20 and 50 digit identifiers without JSON precision loss',()=>{const c='00300001040000003249',k='506'.padEnd(50,'9');const r=parseJsonPreservingDigits(`{"Consecutivo":"${c}","ClaveNumerica":${k}}`) as any;expect(r.Consecutivo).toBe(c);expect(r.ClaveNumerica).toBe(k);});
 it('101 is pending, never accepted even if another field says accepted',()=>{expect(interpretEstadoHacienda('{"Codigo":"101","Estado":"aceptado"}').outcome).toBe('PENDING');});
 it('does not infer acceptance from arbitrary descriptions',()=>{expect(interpretEstadoHacienda('{"Codigo":"0","Detalle":"aceptado"}').outcome).toBe('UNRECOGNIZED');});
 it('reads only confirmed Hacienda state fields',()=>{expect(interpretEstadoHacienda('{"EstadoHacienda":"aceptado"}').outcome).toBe('ACCEPTED');expect(interpretEstadoHacienda('{"EstadoHacienda":"rechazado"}').outcome).toBe('REJECTED');});
 it('reads a ConsultaDocumento match but preserves leading zeros',()=>{expect(interpretConsultaDocumento('[{"Estado":1,"NumeroConsecutivo":"00300001040000003249","CantConsultas":1}]')).toMatchObject({found:true,consecutivo:'00300001040000003249'});});
});

describe('exclusive claim and durable attempts (no real network)',()=>{
 function deps(raw=success()){
  let state='PENDING';let sends=0;const events:string[]=[];
  const d:EmitDeps={
   claim:async()=>{if(state!=='PENDING')return null;state='PROCESSING';return {id:'fixture-id',numero_factura_interno:'FIXTURE-INTERNO',lock_token:'fixture-lock',request_fiscal:null};},
   loadFiscalInput:async()=>input(),saveRequest:async()=>{events.push('saved');},log:async e=>{events.push(e.accion);},
   finish:async(_c,p)=>{state=String(p.status);events.push('finish:'+state);},send:async()=>{sends++;events.push('sent');return raw;},now:()=> '2026-01-01T00:00:00Z'
  };return {d,state:()=>state,sends:()=>sends,events};
 }
 it('parallel emit calls send only once',async()=>{const x=deps();const r=await Promise.all([runEmission(x.d,'fixture-id','fixture-actor'),runEmission(x.d,'fixture-id','fixture-actor')]);expect(x.sends()).toBe(1);expect(r.filter(v=>v.sent)).toHaveLength(1);expect(x.state()).toBe('ISSUED');});
 it('writes snapshot and attempt before sending',async()=>{const x=deps();await runEmission(x.d,'fixture-id','fixture-actor');expect(x.events.slice(0,3)).toEqual(['saved','EMIT_REQUEST','sent']);});
 it('a timeout cannot be sent a second time',async()=>{const x=deps({...success(),timedOut:true});await runEmission(x.d,'fixture-id','fixture-actor');await runEmission(x.d,'fixture-id','fixture-actor');expect(x.sends()).toBe(1);expect(x.state()).toBe('UNKNOWN');});
 it('never sends if the attempt cannot be saved',async()=>{const x=deps();x.d.log=async e=>{if(e.accion==='EMIT_REQUEST')throw new Error('fixture failure');};const r=await runEmission(x.d,'fixture-id','fixture-actor');expect(r.sent).toBe(false);expect(x.sends()).toBe(0);expect(x.state()).toBe('PENDING');});
 it('never sends an invalid fiscal document',async()=>{const x=deps();x.d.loadFiscalInput=async()=>({...input(),expectedTotal:1});expect((await runEmission(x.d,'fixture-id','fixture-actor')).status).toBe('ERROR');expect(x.sends()).toBe(0);});
});

describe('sandbox client contract',()=>{
 it('uses only the fixed sandbox URL, JSON content type and no extra auth',async()=>{
  const fetchMock=vi.fn(async()=>({status:202,text:async()=>'{"Estado":1}'}));
  // No credential fixture is ever written or printed; empty key suffices for a transport contract mock.
  const result=await gtiCargarDocumento(fetchMock,{numCuenta:'4423',usuario:'fixture-user',clave:''},{Documentos:[]});
  const [url,init]=fetchMock.mock.calls[0] as unknown as [string,any];expect(url.startsWith(GTI_SANDBOX_BASE+'/CargarDocumento?')).toBe(true);expect(init.method).toBe('POST');expect(init.headers).toEqual({'Content-Type':'application/json'});expect(result.httpStatus).toBe(202);
 });
 it('uses the tested GET headers for ConsultaDocumento',async()=>{const fn=vi.fn(async()=>({status:200,text:async()=>'[]'}));await gtiConsultaDocumento(fn,{numCuenta:'4423',usuario:'fixture-user',clave:''},4,'FIXTURE-INTERNO');const [url,init]=fn.mock.calls[0] as unknown as [string,any];expect(url).toBe(GTI_SANDBOX_BASE+'/ConsultaDocumento');expect(init.headers.pTipoDoc).toBe('4');expect(init.headers.pNumFactura).toBe('FIXTURE-INTERNO');});
 it('redacts secret field names but never ClaveNumerica',()=>{expect(redactDeep({pClave:'',Token:'',ClaveNumerica:'1'.repeat(50)})).toEqual({pClave:'***',Token:'***',ClaveNumerica:'1'.repeat(50)});});
});

it('takes the true original emission date from signed XML, with timezone',()=>{expect(extractFiscalEmissionDate('<FacturaElectronica><FechaEmision>2026-12-24T09:30:00-06:00</FechaEmision></FacturaElectronica>')).toBe('2026-12-24T15:30:00.000Z');expect(extractFiscalEmissionDate('<FacturaElectronica/>')).toBeNull();});
