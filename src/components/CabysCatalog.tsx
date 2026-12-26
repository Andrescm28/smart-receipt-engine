import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CABYS_RULES, CABYS_EXCLUDED_PREFIXES, parseCsv, previewCabys } from '@/lib/cabys-import';
import readXlsxFile, { readSheetNames } from 'read-excel-file';

// The official workbook has several sheets (changes, school supplies); only the catalog sheet is imported.
const readCatalogSheet = async (f: File) => {
  const names = await readSheetNames(f);
  const sheet = names.find(n => /^cat[aá]logo/i.test(n.trim())) ?? names.find(n => /cabys/i.test(n)) ?? names[0];
  return readXlsxFile(f, { sheet });
};
const CabysCatalog = () => {
  const { toast }=useToast(); const qc=useQueryClient(); const [busy,setBusy]=useState(false); const [file,setFile]=useState<File|null>(null);
  const [preview,setPreview]=useState<ReturnType<typeof previewCabys>|null>(null); const [version,setVersion]=useState(''); const [date,setDate]=useState(''); const [manual,setManual]=useState('');
  const q=useQuery({queryKey:['cabys-stats'],queryFn:async()=>{
    const [codes,runs] = await Promise.all([supabase.from('cabys_codes').select('code',{head:true,count:'exact'}),supabase.from('cabys_import_runs').select('*').order('created_at',{ascending:false}).limit(10)]);
    const changes = await supabase.from('product_tax_changes').select('*').order('created_at',{ascending:false}).limit(30);
    if(codes.error||runs.error||changes.error)throw codes.error||runs.error||changes.error; return {count:codes.count??0,runs:runs.data??[],changes:changes.data??[]};
  }});
  const loadFile=async(f:File|undefined)=>{
    setPreview(null);setFile(f??null);if(!f)return;
    if(f.size>30*1024*1024)return toast({title:'Archivo demasiado grande (máximo 30 MB)',variant:'destructive'});
    setBusy(true);
    try{const matrix=f.name.toLowerCase().endsWith('.csv')?parseCsv(await f.text()):await readCatalogSheet(f);setPreview(previewCabys(matrix));}
    catch(e){toast({title:'No se pudo leer el catálogo',description:(e as Error).message,variant:'destructive'});}finally{setBusy(false);}
  };
  const importRows=async()=>{
    if(!preview||!file||!version.trim())return;setBusy(true);let run:string|null=null;
    try{
      const {data,error}=await supabase.rpc('cabys_import_start',{p_label:version,p_valid_from:date||null,p_source_url:'https://sdd.bccr.fi.cr/es/IndicadoresEconomicos/Inicio/Submenu/1946',p_file_name:file.name,p_rules:{rules:CABYS_RULES.map(r=>({name:r.name,prefixes:r.prefixes})),excluded_prefixes:CABYS_EXCLUDED_PREFIXES}});
      if(error)throw error;run=data;
      for(let i=0;i<preview.rows.length;i+=500){const {error:e}=await supabase.rpc('cabys_import_batch',{p_run_id:run,p_rows:preview.rows.slice(i,i+500) as any});if(e)throw e;}
      const {error:e}=await supabase.rpc('cabys_import_finish',{p_run_id:run,p_total_rows:preview.total,p_matched_rows:preview.rows.length,p_errors:preview.errors.slice(0,200),p_failed:false});if(e)throw e;
      setPreview(null);qc.invalidateQueries({queryKey:['cabys-stats']});toast({title:'Importación terminada',description:`${preview.rows.length} códigos procesados; ${preview.excluded} fuera del surtido.`});
    }catch(e){if(run)await supabase.rpc('cabys_import_finish',{p_run_id:run,p_total_rows:preview.total,p_matched_rows:preview.rows.length,p_errors:[(e as Error).message],p_failed:true});toast({title:'Importación interrumpida',description:'Los lotes ya guardados se conservan. Puede volver a importar sin duplicar.',variant:'destructive'});qc.invalidateQueries({queryKey:['cabys-stats']});}finally{setBusy(false);}
  };
  const add=async()=>{setBusy(true);const {data,error}=await supabase.functions.invoke('cabys-add-code',{body:{code:manual}});setBusy(false);if(error||data?.error)return toast({title:'No se pudo agregar',description:data?.error??error?.message,variant:'destructive'});setManual('');qc.invalidateQueries({queryKey:['cabys-stats']});toast({title:'Código oficial guardado',description:data.description});};
  return <div className="space-y-6"><h1 className="text-3xl font-bold">Catálogo CABYS</h1>
    <p className="text-muted-foreground">Solo el surtido del supermercado. El IVA de cada producto se toma de su código CABYS; si el catálogo cambia una tarifa, los productos que usan ese código se actualizan y queda registrado abajo. Las ventas ya hechas no cambian.</p>
    {q.isError?<div role="alert">No se pudo cargar el catálogo. <Button onClick={()=>q.refetch()}>Reintentar</Button></div>:<p className="font-semibold">{q.isLoading?'Cargando…':`${q.data?.count} códigos guardados`}</p>}
    <Card><CardHeader><CardTitle>Importar archivo oficial XLSX / CSV</CardTitle></CardHeader><CardContent className="space-y-4">
      <p>Suba el archivo oficial del BCCR. Volver a importar actualiza los códigos existentes sin duplicarlos ni borrar los demás.</p>
      <a className="underline" href="https://sdd.bccr.fi.cr/es/IndicadoresEconomicos/Inicio/Submenu/1946" target="_blank" rel="noreferrer">Página oficial del BCCR</a>
      <details className="text-sm"><summary className="cursor-pointer font-medium">Reglas del subconjunto: grupos oficiales que se importan</summary>
        <ul className="mt-2 space-y-2">{CABYS_RULES.map(r=><li key={r.name}><span className="font-medium">{r.name}:</span> {r.detail}. <span className="font-mono text-xs text-muted-foreground">Códigos que empiezan con {r.prefixes.join(', ')}</span></li>)}</ul>
        <p className="mt-2">Quedan fuera las semillas para siembra, tabaco, industria, construcción, maquinaria, vehículos, servicios y medicamentos; un código puntual del surtido se agrega abajo.</p></details>
      <div><Label htmlFor="cabys-file">Archivo oficial (máximo 30 MB)</Label><Input id="cabys-file" type="file" accept=".xlsx,.csv" disabled={busy} onChange={e=>loadFile(e.target.files?.[0])}/></div>
      <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="cabys-version">Versión / nombre del catálogo</Label><Input id="cabys-version" value={version} onChange={e=>setVersion(e.target.value)} placeholder="Versión indicada en el archivo"/></div><div><Label htmlFor="cabys-date">Vigente desde (según archivo oficial)</Label><Input id="cabys-date" type="date" value={date} onChange={e=>setDate(e.target.value)}/></div></div>
      {preview&&<><p>Vista previa: {preview.total} filas · {preview.rows.length} relevantes · {preview.excluded} excluidas · {preview.duplicates} duplicadas · {preview.errors.length} errores</p>
        <div className="max-h-72 overflow-auto border rounded"><table className="w-full text-sm"><thead><tr><th>Código</th><th>Descripción</th><th>IVA</th><th>Regla</th></tr></thead><tbody>{preview.rows.slice(0,50).map(r=><tr key={r.code}><td className="p-2 font-mono">{r.code}</td><td className="p-2">{r.description}</td><td className="p-2">{r.tax_rate==null?'Sin tarifa':`${r.tax_rate}%`}</td><td className="p-2">{r.rule}</td></tr>)}</tbody></table></div>
        {preview.errors.slice(0,5).map(e=><p key={e} className="text-destructive text-sm">{e}</p>)}
        <Button disabled={busy||!version.trim()||!preview.rows.length} onClick={importRows}>{busy?'Importando…':'Confirmar importación del subconjunto'}</Button></>}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Agregar un código puntual del surtido</CardTitle></CardHeader><CardContent className="space-y-3"><p>Se verifica en el servicio oficial de Hacienda. No reemplaza la importación del catálogo.</p><Label htmlFor="cabys-manual">Código CABYS (13 dígitos)</Label><Input id="cabys-manual" value={manual} maxLength={13} onChange={e=>setManual(e.target.value.replace(/\D/g,''))}/><Button disabled={busy||manual.length!==13} onClick={add}>Verificar y agregar código</Button></CardContent></Card>
    <Card><CardHeader><CardTitle>Historial de importaciones</CardTitle></CardHeader><CardContent>{!q.data?.runs.length?<p>Sin importaciones.</p>:q.data.runs.map(r=><div key={r.id} className="border-b py-3"><p>{r.file_name} · {r.status} · {new Date(r.created_at).toLocaleString('es-CR')}</p><p className="text-sm">Nuevos: {r.inserted_rows} · Actualizados: {r.updated_rows} · Sin cambios: {r.unchanged_rows} · Rechazados: {r.rejected_rows}</p></div>)}</CardContent></Card>
    <Card><CardHeader><CardTitle>Cambios de CABYS e IVA en productos</CardTitle></CardHeader><CardContent>{!q.data?.changes.length?<p>Sin cambios registrados.</p>:<div className="overflow-auto"><table className="w-full text-sm"><thead><tr>{['Fecha','Producto','CABYS','IVA antes','IVA ahora','Motivo'].map(h=><th key={h} className="p-2 text-left">{h}</th>)}</tr></thead><tbody>{q.data.changes.map(c=><tr key={c.id} className="border-t"><td className="p-2 whitespace-nowrap">{new Date(c.created_at).toLocaleString('es-CR')}</td><td className="p-2">{c.product_name} <span className="text-muted-foreground">({c.product_code})</span></td><td className="p-2 font-mono">{c.cabys_after??'—'}</td><td className="p-2">{c.tax_rate_before==null?'—':`${Number(c.tax_rate_before)} %`}</td><td className="p-2">{`${Number(c.tax_rate_after)} %`}{c.tax_rate_code_after?` · tarifa ${c.tax_rate_code_after}`:' · sin tarifa GTI'}</td><td className="p-2">{c.reason}</td></tr>)}</tbody></table></div>}</CardContent></Card>
  </div>;
};
export default CabysCatalog;
