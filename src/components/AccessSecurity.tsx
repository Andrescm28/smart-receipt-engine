import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, Globe, Pencil, Plus, Shield, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { normalizeCashierIp } from '@/lib/cashier-ips';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface AllowedIp {
  id: string;
  ip_address: string;
  description: string;
}
const pageSize = 20;
const queryPrefix = 'cashier-access-security';

async function loadIpPage(page: number) {
  const rows: AllowedIp[] = [];
  let count = 0;
  const start = (page - 1) * pageSize;
  // Respect a Data API cap smaller than our requested screenful.
  while (rows.length < pageSize) {
    const { data, error, count: total } = await supabase.from('cashier_allowed_ips')
      .select('id, ip_address, description', { count: 'exact' })
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(start + rows.length, start + pageSize - 1);
    if (error) throw error;
    count = total ?? 0;
    if (!data?.length) break;
    for (const row of data) {
      if (typeof row.ip_address !== 'string') throw new Error('Formato de IP no reconocido.');
      rows.push({ ...row, ip_address: row.ip_address });
    }
    if (start + rows.length >= count) break;
  }
  return { rows, count };
}

export default function AccessSecurity() {
  const { user, roles } = useAuth();
  const isAdmin = roles.includes('admin');
  const { toast } = useToast();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const rawPage = Number(params.get('page') ?? '1');
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const [ip, setIp] = useState('');
  const [description, setDescription] = useState('');
  const [editing, setEditing] = useState<AllowedIp | null>(null);
  const [deleting, setDeleting] = useState<AllowedIp | null>(null);
  const [formError, setFormError] = useState('');

  const list = useQuery({
    queryKey: [queryPrefix, user?.id, 'ips', page],
    queryFn: () => loadIpPage(page),
    enabled: !!user && isAdmin,
  });
  const settings = useQuery({
    queryKey: [queryPrefix, user?.id, 'settings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('cashier_access_settings')
        .select('restriction_enabled').eq('id', true).single();
      if (error) throw error;
      return data;
    },
    enabled: !!user && isAdmin,
  });

  const changePage = (next: number) => setParams((previous) => {
    const updated = new URLSearchParams(previous);
    if (next === 1) updated.delete('page');
    else updated.set('page', String(next));
    return updated;
  });
  const refresh = () => {
    changePage(1);
    return client.invalidateQueries({ queryKey: [queryPrefix, user?.id] });
  };
  const clearForm = () => {
    setIp(''); setDescription(''); setEditing(null); setFormError('');
  };
  const save = useMutation({
    mutationFn: async (payload: { ip_address: string; description: string; id?: string }) => {
      const { id, ...values } = payload;
      const query = id
        ? supabase.from('cashier_allowed_ips').update(values).eq('id', id)
        : supabase.from('cashier_allowed_ips').insert(values);
      const { error } = await query.select('id').single();
      if (error) throw error;
    },
    onSuccess: async () => {
      clearForm();
      toast({ title: 'IP guardada', description: 'La lista está preparada. La restricción sigue desactivada.' });
      await refresh();
    },
    onError: (error: { code?: string }) => setFormError(error.code === '23505'
      ? 'Esta IP ya está en la lista.'
      : 'No se pudo guardar la IP. Verificá que sea pública o volvé a intentarlo.'),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('cashier_allowed_ips').delete().eq('id', id).select('id').single();
      if (error) throw error;
      return id;
    },
    onSuccess: async (id) => {
      if (editing?.id === id) clearForm();
      setDeleting(null);
      toast({ title: 'IP eliminada' });
      await refresh();
    },
    onError: () => toast({ title: 'No se pudo eliminar la IP', description: 'Volvé a intentarlo.', variant: 'destructive' }),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    try {
      const normalized = normalizeCashierIp(ip);
      save.mutate({ ip_address: normalized, description: description.trim(), id: editing?.id });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'IP no válida.');
    }
  };

  if (!isAdmin) return <p className="text-muted-foreground">Solo el administrador puede gestionar esta configuración.</p>;
  const busy = save.isPending || remove.isPending;
  const failed = list.isError || settings.isError;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold"><Shield className="h-7 w-7" />Seguridad de acceso</h1>
          <p className="mt-2 text-muted-foreground">Una lista general de IPs para todos los cajeros y supermercados.</p>
        </div>
        {!settings.isPending && !settings.isError && (
          <Badge variant="secondary">{settings.data?.restriction_enabled ? 'Revisar configuración' : 'Restricción desactivada'}</Badge>
        )}
      </div>

      <Alert>
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>La lista todavía no bloquea el acceso</AlertTitle>
        <AlertDescription>
          Podés preparar las IPs públicas fijas de los locales. La activación queda pendiente de verificar
          la IP real de cada conexión de forma segura. Los cajeros conservan su acceso actual;
          administradores, inventario y contadores no tendrán esta restricción.
        </AlertDescription>
      </Alert>

      {failed ? (
        <Alert variant="destructive">
          <AlertTitle>No se pudo cargar la configuración</AlertTitle>
          <AlertDescription>
            No se mostrarán datos incompletos.
            <Button variant="outline" className="ml-3" onClick={() => { list.refetch(); settings.refetch(); }}>Reintentar</Button>
          </AlertDescription>
        </Alert>
      ) : list.isPending || settings.isPending ? (
        <p role="status" className="py-8 text-center text-muted-foreground">Cargando configuración...</p>
      ) : (
        <>
          <Card>
            <CardHeader><CardTitle>{editing ? 'Editar IP' : 'Agregar IP pública'}</CardTitle></CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="cashier-ip">IP pública fija</Label>
                    <Input id="cashier-ip" value={ip} onChange={(e) => setIp(e.target.value)} required
                      maxLength={64} autoComplete="off" spellCheck={false} disabled={busy}
                      aria-describedby="cashier-ip-help" aria-invalid={!!formError} />
                    <p id="cashier-ip-help" className="text-xs text-muted-foreground">IPv4 o IPv6. No uses direcciones privadas ni rangos.</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="cashier-ip-description">Descripción del local (opcional)</Label>
                    <Input id="cashier-ip-description" value={description} onChange={(e) => setDescription(e.target.value)}
                      maxLength={120} disabled={busy} />
                    <p className="text-xs text-muted-foreground">Solo sirve para identificarla; la IP aplica a todos los cajeros.</p>
                  </div>
                </div>
                {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
                <div className="flex gap-3">
                  <Button type="submit" disabled={busy}><Plus className="h-4 w-4" />{save.isPending ? 'Guardando...' : editing ? 'Guardar cambios' : 'Agregar IP'}</Button>
                  {editing && <Button type="button" variant="outline" disabled={busy} onClick={clearForm}>Cancelar edición</Button>}
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Globe className="h-5 w-5" />IPs preparadas <Badge variant="outline">{list.data?.count ?? 0}</Badge></CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {!list.data?.rows.length ? (
                <p className="py-6 text-center text-muted-foreground">{page === 1 ? 'No hay IPs guardadas. Agregá las IPs públicas reales de los locales.' : 'No hay IPs en esta página.'}</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {list.data.rows.map((row) => (
                    <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="break-all font-mono text-sm font-medium">{row.ip_address}</p>
                        {row.description && <p className="mt-1 break-words text-sm text-muted-foreground">{row.description}</p>}
                      </div>
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={busy}
                          aria-label={`Editar IP ${row.ip_address}`} onClick={() => {
                            setEditing(row); setIp(row.ip_address); setDescription(row.description); setFormError('');
                          }}><Pencil className="h-4 w-4" />Editar</Button>
                        <Button type="button" variant="outline" size="sm" disabled={busy}
                          aria-label={`Eliminar IP ${row.ip_address}`} onClick={() => setDeleting(row)}><Trash2 className="h-4 w-4" />Eliminar</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {(page > 1 || (list.data?.count ?? 0) > pageSize) && (
                <div className="flex items-center justify-between gap-3">
                  <Button variant="outline" disabled={page <= 1 || busy} onClick={() => changePage(page - 1)}>Anterior</Button>
                  <span className="text-sm text-muted-foreground">Página {page}</span>
                  <Button variant="outline" disabled={page * pageSize >= (list.data?.count ?? 0) || busy} onClick={() => changePage(page + 1)}>Siguiente</Button>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-wrap items-center justify-between gap-4 pt-6">
              <div className="max-w-2xl">
                <h2 className="font-semibold">Activación de la restricción</h2>
                <p id="activation-help" className="mt-1 text-sm text-muted-foreground">Guardar una IP no activa el bloqueo. Primero debe verificarse el control seguro de las conexiones y probarse desde los locales.</p>
              </div>
              <Button disabled aria-describedby="activation-help">Activación pendiente</Button>
            </CardContent>
          </Card>
        </>
      )}

      <AlertDialog open={!!deleting} onOpenChange={(open) => { if (!open && !remove.isPending) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar esta IP?</AlertDialogTitle>
            <AlertDialogDescription>
              Se quitará {deleting?.ip_address} de la lista general.
              {list.data?.count === 1 && ' Es la última IP guardada; la lista quedará vacía.'}
              {' La restricción continúa desactivada.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" disabled={remove.isPending || !deleting} onClick={() => deleting && remove.mutate(deleting.id)}>
              {remove.isPending ? 'Eliminando...' : 'Eliminar IP'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}