import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { money, STATUS_LABEL } from '@/lib/fiscal-ui';

const CONFIRM = 'ENVIAR';
const FIX_LABEL: Record<string, string> = { '/emisor': 'Ir a Configuración GTI', '/supermarkets': 'Ir a Supermercados y cajas', '/products': 'Ir a Productos', '/electronic-documents': 'Ir a Facturación electrónica' };
interface Check { id: string; label: string; ok: boolean; blocking: boolean; detail: string; fix?: string }

export default function GtiTest() {
  const { toast } = useToast(); const qc = useQueryClient();
  const [docType, setDocType] = useState<'TE' | 'FE'>('TE');
  const [registerId, setRegisterId] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [identType, setIdentType] = useState('2'); const [ident, setIdent] = useState(''); const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(''); const [busy, setBusy] = useState(false); const [result, setResult] = useState<any>(null);
  const requestId = useRef<string | null>(null);

  const items = Object.entries(qty).filter(([, q]) => q > 0).map(([product_id, quantity]) => ({ product_id, quantity }));
  const receptorValid = /^\d+$/.test(ident) && ident.length === (identType === '1' ? 9 : 10) && name.trim().length > 0;
  const selection = { doc_type: docType, cash_register_id: registerId, items, receptor: docType === 'FE' && receptorValid ? { tipo_ident: Number(identType), identificacion: ident, nombre: name.trim() } : null };
  const pre = useQuery({
    queryKey: ['gti-test-preflight', selection],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke('gti-test', { body: { action: 'preflight', ...selection } });
      if (error || data?.error) throw new Error(data?.error ?? 'No se pudo verificar');
      return data as { checks: Check[]; ready: boolean; payload: unknown; totals: { total: number } | null; registers: { id: string; name: string; active: boolean }[]; products: { id: string; code: string; name: string; price: number; tax_rate: number; ready: boolean; is_test: boolean }[]; register_id: string | null; open_test_id: string | null; unclassified: { code: string; name: string }[] };
    },
    placeholderData: prev => prev,
  });
  const history = useQuery({ queryKey: ['gti-test-history'], queryFn: async () => {
    const { data, error } = await supabase.from('comprobantes_electronicos').select('id,numero_factura_interno,doc_type,status,consecutivo_gti,total,created_at').eq('is_integration_test', true).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
    if (error) throw error; return data ?? [];
  } });

  const send = async (resumeId?: string) => {
    if (busy || confirm !== CONFIRM) return;
    setBusy(true);
    if (!resumeId && !requestId.current) requestId.current = crypto.randomUUID();
    try {
      const body = resumeId ? { action: 'resume', comprobante_id: resumeId, confirm } : { action: 'send', request_id: requestId.current, confirm, ...selection };
      const { data, error } = await supabase.functions.invoke('gti-test', { body });
      if (error) throw new Error('No se obtuvo respuesta del servidor. Revise Facturación electrónica antes de reintentar; no se creará un duplicado con este mismo intento.');
      if (!data.ok) { requestId.current = null; throw new Error(data.error); }
      requestId.current = null; setConfirm(''); setResult(data);
      toast({ title: data.sent ? 'Prueba enviada a GTI sandbox' : 'No se envió de nuevo', description: data.reason });
    } catch (e) { toast({ title: 'No se envió la prueba', description: (e as Error).message, variant: 'destructive' }); }
    finally { setBusy(false); pre.refetch(); history.refetch(); qc.invalidateQueries({ queryKey: ['electronic-documents'] }); }
  };

  const d = pre.data; const blockers = d?.checks.filter(c => c.blocking && !c.ok) ?? [];
  return <div className="space-y-6 max-w-4xl">
    <div><h1 className="text-3xl font-bold">Prueba GTI <Badge variant="outline">TEST · sandbox</Badge></h1>
      <p className="text-muted-foreground">Envía un único comprobante de prueba aislado: no crea una venta ni mueve inventario. Nada sale hacia GTI hasta que la verificación esté completa y usted lo confirme por escrito.</p></div>

    <Card><CardHeader><CardTitle>1. Verificación previa</CardTitle></CardHeader><CardContent className="space-y-2">
      {pre.isLoading ? <p>Verificando…</p> : pre.isError ? <div role="alert">No se pudo verificar la configuración. <Button onClick={() => pre.refetch()}>Reintentar</Button></div> : <>
        <p className="font-medium">{d!.ready ? 'Todo listo para enviar.' : `Faltan ${blockers.length} requisito(s). El envío está bloqueado.`}</p>
        <ul className="divide-y">{d!.checks.map(c => <li key={c.id} className="py-2 flex gap-3 items-start">
          {c.ok ? <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" aria-label="Correcto" /> : c.blocking ? <XCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" aria-label="Falta" /> : <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" aria-label="Aviso" />}
          <div className="flex-1"><p className="font-medium">{c.label}{!c.ok && !c.blocking && <span className="font-normal text-sm text-muted-foreground"> · aviso, no bloquea</span>}</p><p className="text-sm text-muted-foreground">{c.detail}</p></div>
          {c.fix && (c.fix === 'secrets' ? <span className="text-sm">Configuración del proyecto → Secretos</span> : <Button asChild variant="outline" size="sm"><Link to={c.fix}>{FIX_LABEL[c.fix] ?? 'Corregir'}</Link></Button>)}
        </li>)}</ul></>}
    </CardContent></Card>

    <Card><CardHeader><CardTitle>2. Documento de prueba</CardTitle></CardHeader><CardContent className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label>Tipo de documento</Label><Select value={docType} onValueChange={v => setDocType(v as 'TE' | 'FE')}><SelectTrigger aria-label="Tipo de documento de prueba"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="TE">Tiquete electrónico (sin receptor)</SelectItem><SelectItem value="FE">Factura electrónica (con receptor)</SelectItem></SelectContent></Select></div>
        {(d?.registers.length ?? 0) > 1 && <div><Label>Caja</Label><Select value={registerId ?? d?.register_id ?? ''} onValueChange={setRegisterId}><SelectTrigger aria-label="Caja de la prueba"><SelectValue placeholder="Elija la caja" /></SelectTrigger><SelectContent>{d!.registers.filter(r => r.active).map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent></Select></div>}
      </div>
      {docType === 'FE' && <div className="grid gap-3 sm:grid-cols-3">
        <div><Label>Tipo de identificación</Label><Select value={identType} onValueChange={setIdentType}><SelectTrigger aria-label="Tipo de identificación del receptor"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="1">Física (9 dígitos)</SelectItem><SelectItem value="2">Jurídica (10 dígitos)</SelectItem></SelectContent></Select></div>
        <div><Label htmlFor="test-ident">Identificación del receptor</Label><Input id="test-ident" inputMode="numeric" value={ident} onChange={e => setIdent(e.target.value.replace(/\D/g, ''))} /></div>
        <div><Label htmlFor="test-name">Nombre del receptor</Label><Input id="test-name" value={name} onChange={e => setName(e.target.value)} /></div>
        <p className="text-sm text-muted-foreground sm:col-span-3">En las pruebas no se envía correo al receptor.</p>
      </div>}
      <div><p className="font-medium mb-2">Productos (solo los que tienen clasificación fiscal confirmada)</p>
        {d && d.products.filter(p => p.ready).length === 0 && <p role="status" className="text-sm">Ningún producto tiene CABYS, tarifa y unidad confirmados todavía. Clasifique al menos uno en <Link className="underline" to="/products">Productos</Link>.</p>}
        <ul className="space-y-2">{d?.products.filter(p => p.ready).map(p => <li key={p.id} className="flex items-center gap-3">
          <Checkbox id={`tp-${p.id}`} checked={(qty[p.id] ?? 0) > 0} onCheckedChange={v => setQty({ ...qty, [p.id]: v === true ? 1 : 0 })} />
          <Label htmlFor={`tp-${p.id}`} className="flex-1">{p.name} · {money(p.price)} + IVA {Number(p.tax_rate)} %{p.is_test && <Badge variant="secondary" className="ml-2">Producto de prueba · no se vende</Badge>}</Label>
          {(qty[p.id] ?? 0) > 0 && <Input aria-label={`Cantidad de ${p.name}`} className="w-24" type="number" min="0.001" max="999" step="0.001" value={qty[p.id]} onChange={e => setQty({ ...qty, [p.id]: Math.min(999, Math.max(0, Math.round((Number(e.target.value) || 0) * 1000) / 1000)) })} />}
        </li>)}</ul>
        {!!d?.unclassified.length && <details className="mt-3"><summary className="text-sm cursor-pointer">{d.unclassified.length} producto(s) sin clasificación fiscal</summary><ul className="text-sm list-disc pl-5 mt-1">{d.unclassified.map(u => <li key={u.code}>{u.code} · {u.name}</li>)}</ul></details>}
      </div>
    </CardContent></Card>

    <Card><CardHeader><CardTitle>3. Documento que se enviará</CardTitle></CardHeader><CardContent>
      {d?.payload ? <><p className="text-sm mb-2">Total {d.totals ? money(d.totals.total) : '—'}. El número interno definitivo se asigna al enviar; GTI asigna el consecutivo y la clave.</p><pre className="text-xs whitespace-pre-wrap break-all bg-muted p-3 rounded max-h-96 overflow-auto">{JSON.stringify(d.payload, null, 2)}</pre></>
        : <p className="text-sm text-muted-foreground">La vista previa aparece cuando el emisor, la sucursal, la caja y los productos están completos.</p>}
    </CardContent></Card>

    <Card><CardHeader><CardTitle>4. Enviar a GTI sandbox</CardTitle></CardHeader><CardContent className="space-y-3">
      <p className="text-sm">Se enviará un solo documento al ambiente de pruebas de GTI. Si el resultado queda indeterminado no se reenvía solo: se concilia desde Facturación electrónica.</p>
      <div className="max-w-xs"><Label htmlFor="test-confirm">Escriba {CONFIRM} para confirmar</Label><Input id="test-confirm" autoComplete="off" value={confirm} onChange={e => setConfirm(e.target.value)} /></div>
      {d?.open_test_id
        ? <Button disabled={busy || confirm !== CONFIRM} onClick={() => send(d.open_test_id!)}>{busy ? 'Enviando…' : 'Enviar la prueba pendiente'}</Button>
        : <Button disabled={busy || !d?.ready || confirm !== CONFIRM} onClick={() => send()}>{busy ? 'Enviando…' : 'Enviar comprobante de prueba'}</Button>}
      {!d?.ready && <p className="text-sm text-muted-foreground">Bloqueado hasta completar la verificación previa.</p>}
      {result && <div role="status" className="border rounded p-3 text-sm space-y-1"><p className="font-medium">{result.numero} · {STATUS_LABEL[result.status] ?? result.status}</p><p>{result.reason}</p>{result.consecutivo && <p className="font-mono break-all">Consecutivo GTI: {result.consecutivo}</p>}{result.clave && <p className="font-mono break-all">Clave: {result.clave}</p>}{result.gti && <p>Respuesta de GTI: {[result.gti.estado && `estado ${result.gti.estado}`, result.gti.codigo != null && `código ${result.gti.codigo}`, result.gti.detalle, result.gti.error].filter(Boolean).join(' · ') || 'sin detalle'}</p>}{result.saved && <p className="text-muted-foreground">La respuesta completa quedó guardada en el comprobante y en su historial.</p>}<Button asChild variant="outline" size="sm"><Link to={`/electronic-documents?detail=${result.comprobante_id}`}>Ver detalle y consultar estado</Link></Button></div>}
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Pruebas anteriores</CardTitle></CardHeader><CardContent>
      {history.isError ? <p role="alert">No se pudieron cargar las pruebas.</p> : !history.data?.length ? <p className="text-sm text-muted-foreground">Aún no se ha enviado ninguna prueba desde la app.</p>
        : <ul className="divide-y text-sm">{history.data.map(h => <li key={h.id} className="py-2 flex flex-wrap gap-x-3 items-center"><span className="font-mono">{h.numero_factura_interno}</span><span>{new Date(h.created_at).toLocaleString('es-CR')}</span><span>{money(h.total)}</span><span>{STATUS_LABEL[h.status]}</span><span className="font-mono">{h.consecutivo_gti ?? ''}</span><Link className="underline" to={`/electronic-documents?detail=${h.id}`}>Detalle</Link></li>)}</ul>}
    </CardContent></Card>
  </div>;
}
