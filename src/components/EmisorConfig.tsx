import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';

const empty = { cedula_tipo: '02', cedula_numero: '', razon_social: '', nombre_comercial: '', correo_electronico: '', provincia: '', canton: '', distrito: '', otras_senas: '', telefono: '', gti_num_cuenta: '', gti_usuario: '', emision_habilitada: false };
const EmisorConfig = () => {
  const { role } = useAuth(); const { toast } = useToast(); const qc = useQueryClient();
  const [draft, setDraft] = useState<typeof empty | null>(null); const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ['emisor'], queryFn: async () => {
    const { data, error } = await supabase.from('emisor_config').select('id,cedula_tipo,cedula_numero,razon_social,nombre_comercial,correo_electronico,provincia,canton,distrito,otras_senas,telefono,gti_num_cuenta,gti_usuario,emision_habilitada').limit(1).maybeSingle();
    if (error) throw error; return data;
  }});
  const form = draft ?? (q.data ? { ...empty, ...q.data } : empty); const admin = role === 'admin';
  const change = (key: string, value: string | boolean) => setDraft({ ...form, [key]: value });
  const save = async () => {
    if (!form.cedula_numero || !form.razon_social || !form.correo_electronico) {
      toast({ title: 'Complete identificación, razón social y correo', variant: 'destructive' }); return;
    }
    setBusy(true);
    const payload = { ...form, gti_num_cuenta: form.gti_num_cuenta?.trim() || null, gti_usuario: form.gti_usuario?.trim() || null, ambiente: 'sandbox', activo: true };
    const { error } = q.data ? await supabase.from('emisor_config').update(payload).eq('id', q.data.id) : await supabase.from('emisor_config').insert({ ...payload, actividad_economica: '' });
    setBusy(false);
    if (error) return toast({ title: 'No se pudo guardar', description: error.message, variant: 'destructive' });
    setDraft(null); qc.invalidateQueries({ queryKey: ['emisor'] }); qc.invalidateQueries({ queryKey: ['pos-context'] });
    toast({ title: 'Configuración guardada en Lovable Cloud' });
  };
  return <div className="space-y-6 max-w-3xl"><div><h1 className="text-3xl font-bold">Configuración GTI <Badge variant="outline">TEST</Badge></h1><p className="text-muted-foreground">Una empresa emisora · solo sandbox. GTI asigna el consecutivo y firma los documentos.</p></div>
    {q.isLoading ? <p>Cargando configuración…</p> : q.isError ? <div role="alert">No se pudo cargar la configuración. <Button onClick={() => q.refetch()}>Reintentar</Button></div> : <>
    <Card><CardHeader><CardTitle>Datos del emisor</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2">
      {([
        ['cedula_tipo', 'Tipo de cédula (01 física / 02 jurídica)'], ['cedula_numero', 'Identificación del emisor'], ['razon_social', 'Razón social'], ['nombre_comercial', 'Nombre comercial'],
        ['correo_electronico', 'Correo del emisor'], ['telefono', 'Teléfono'], ['provincia', 'Provincia'], ['canton', 'Cantón'], ['distrito', 'Distrito'], ['otras_senas', 'Otras señas'], ['gti_num_cuenta', 'Cuenta GTI'], ['gti_usuario', 'Usuario GTI de pruebas'],
      ] as const).map(([key, title]) => <div key={key}><Label htmlFor={`em-${key}`}>{title}</Label><Input id={`em-${key}`} value={form[key] ?? ''} readOnly={!admin} onChange={e => change(key, e.target.value)} /></div>)}
    </CardContent></Card>
    <Card><CardHeader><CardTitle>Control de emisión</CardTitle></CardHeader><CardContent className="space-y-4">
      <p>La clave se guarda únicamente en Configuración del proyecto → Secretos, con el nombre <code>GTI_SANDBOX_CLAVE</code>. No la escriba aquí.</p>
      <p className="text-sm text-muted-foreground">El número de sucursal, la actividad económica y la terminal se configuran en Supermercados y cajas. Los productos deben tener CABYS, tarifa y unidad confirmados. No se puede habilitar la emisión mientras falte alguno de esos datos.</p>
      {admin && <p className="text-sm">Para la primera prueba use <Link className="underline" to="/gti-test">Prueba GTI</Link>: revisa todo y envía un único comprobante aislado sin encender este interruptor.</p>}
      <div className="flex items-center gap-2"><Checkbox id="em-enable" checked={form.emision_habilitada} disabled={!admin} onCheckedChange={v => change('emision_habilitada', v === true)} /><Label htmlFor="em-enable">Habilitar emisiones a GTI sandbox</Label></div>
      <p className="text-sm font-medium">Durante el desarrollo déjelo apagado. Encenderlo autoriza envíos de nuevas ventas a GTI de pruebas.</p>
      {admin && <Button disabled={busy} onClick={save}>{busy ? 'Guardando…' : 'Guardar configuración'}</Button>}
    </CardContent></Card></>}
  </div>;
};
export default EmisorConfig;
