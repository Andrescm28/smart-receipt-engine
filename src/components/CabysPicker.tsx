import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { taxLabel } from '@/lib/fiscal-ui';

export interface CabysHit { code: string; description: string; tax_rate: number | null; tax_rate_code: number | null; }
export default function CabysPicker({ value, onSelect }: { value: string; onSelect: (r: CabysHit) => void }) {
  const [search, setSearch] = useState(value);
  const q = useQuery({
    queryKey: ['cabys-search-fiscal', search], enabled: search.trim().length >= 2,
    queryFn: async () => { const { data, error } = await supabase.rpc('cabys_search_fiscal', { p_query: search, p_limit: 15 }); if (error) throw error; return data ?? []; },
  });
  return <div className="space-y-2"><Label htmlFor="product-cabys">Buscar CABYS por código o descripción</Label><Input id="product-cabys" value={search} onChange={e => setSearch(e.target.value)} />
    {q.isError ? <p role="alert">No se pudo buscar. <Button type="button" onClick={() => q.refetch()}>Reintentar</Button></p> : search.trim().length >= 2 && search !== value && <div className="max-h-48 overflow-auto rounded-md border">
      {q.data?.map(r => <Button key={r.code} type="button" variant="ghost" className="h-auto w-full text-left justify-start whitespace-normal" onClick={() => { onSelect(r); setSearch(r.code); }}>
        <span><span className="font-mono">{r.code}</span> — {r.description} <span className="text-xs font-semibold">· IVA {taxLabel(r.tax_rate, r.tax_rate_code)}</span></span></Button>)}
      {!q.isLoading && !q.data?.length && <p className="p-2 text-sm">Sin resultados. El administrador debe importar el catálogo o agregar el código oficial.</p>}</div>}
  </div>;
}
