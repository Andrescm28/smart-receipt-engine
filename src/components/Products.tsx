import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Search, Plus, Edit, Trash2 } from 'lucide-react';
import CabysPicker from '@/components/CabysPicker';
import { taxLabel } from '@/lib/fiscal-ui';
import { Checkbox } from '@/components/ui/checkbox';
import { supabase } from '@/integrations/supabase/client';

export interface ProductRow {
  id: string;
  code: string;
  name: string;
  price: number;
  cost_price: number;
  category: string | null;
  unit: string;
  stock: number;
  min_stock: number;
  active: boolean;
  cabys_code: string | null; tax_rate_code: number | null; tax_rate: number; gti_unit_code: number | null; is_service: boolean; fiscal_confirmed_at: string | null; is_test?: boolean;
  cabys?: { description: string; active: boolean } | null;
}
interface CabysInfo { code: string; description: string; tax_rate: number | null; tax_rate_code: number | null; }
// Suggested fiscal unit for the product's sales unit; the user can change it. Libra has no validated GTI unit.
const UNIT_HINT: Record<string, number> = { Unidad: 1, Paquete: 1, Kilogramo: 2, Litro: 5 };

interface ProductsProps {
  userRole: 'admin' | 'cashier' | 'inventory' | 'accountant';
}

const emptyForm = { code: '', name: '', price: 0, cost_price: 0, category: '', unit: 'Unidad', stock: 0, min_stock: 0, cabys_code: '', gti_unit_code: 0, is_service: false, is_test: false };

const Products = ({ userRole }: ProductsProps) => {
  const { toast } = useToast();
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [onlyPending, setOnlyPending] = useState(false);
  const [cabysInfo, setCabysInfo] = useState<CabysInfo | null>(null);

  const units = ['Unidad', 'Kilogramo', 'Libra', 'Litro', 'Paquete'];

  const load = async () => {
    setLoading(true);
    const [{ data: prods, error: pErr }, { data: cats }] = await Promise.all([
      supabase.from('products').select('*, cabys:cabys_codes(description, active)').order('name'),
      supabase.from('categories').select('name').order('name'),
    ]);
    if (pErr) toast({ title: 'Error', description: pErr.message, variant: 'destructive' });
    setProducts((prods as ProductRow[]) ?? []);
    setCategories((cats ?? []).map((c: any) => c.name));
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const pending = products.filter((p) => !p.fiscal_confirmed_at);
  const filtered = products.filter(
    (p) => (!onlyPending || !p.fiscal_confirmed_at) && (
      p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.code.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const handleSave = async () => {
    if (!form.code || !form.name || !form.category || !form.unit) {
      toast({ title: 'Error', description: 'Completa todos los campos', variant: 'destructive' });
      return;
    }
    const { is_test, ...fields } = form;
    // Only the admin may send the test-only mark; the database rejects it from any other role.
    // No tax field is sent: the server derives rate, tax code and GTI rate code from the CABYS code.
    const payload = { ...fields, ...(userRole === 'admin' ? { is_test } : {}), cabys_code: form.cabys_code || null, gti_unit_code: form.gti_unit_code || null };
    const pendingUnit = !!form.cabys_code && !form.gti_unit_code;
    if (editingId) {
      const { error } = await supabase.from('products').update(payload).eq('id', editingId);
      if (error) return toast({ title: 'Error', description: error.message, variant: 'destructive' });
      toast({ title: 'Producto actualizado', description: pendingUnit ? 'Falta la unidad fiscal: el producto aún no puede ir en un comprobante electrónico.' : undefined });
    } else {
      const { error } = await supabase.from('products').insert(payload);
      if (error) return toast({ title: 'Error', description: error.message, variant: 'destructive' });
      toast({ title: 'Producto creado', description: pendingUnit ? 'Falta la unidad fiscal: el producto aún no puede ir en un comprobante electrónico.' : undefined });
    }
    setIsDialogOpen(false);
    setEditingId(null);
    setForm(emptyForm);
    load();
  };

  const handleEdit = (p: ProductRow) => {
    setEditingId(p.id);
    setForm({
      code: p.code,
      name: p.name,
      price: Number(p.price),
      cost_price: Number(p.cost_price ?? 0),
      category: p.category ?? '',
      unit: p.unit,
      stock: Number(p.stock),
      min_stock: Number(p.min_stock),
      cabys_code: p.cabys_code ?? '', gti_unit_code: p.gti_unit_code ?? 0, is_service: p.is_service, is_test: !!p.is_test,
    });
    setCabysInfo(p.cabys_code ? { code: p.cabys_code, description: p.cabys?.description ?? '', tax_rate: p.cabys?.active === false ? null : Number(p.tax_rate), tax_rate_code: p.tax_rate_code } : null);
    setIsDialogOpen(true);
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) return toast({ title: 'Error', description: error.message, variant: 'destructive' });
    toast({ title: 'Producto eliminado' });
    load();
  };

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm);
    setCabysInfo(null);
    setIsDialogOpen(true);
  };

  const stockBadge = (s: number, min: number) => {
    if (s <= min) return 'bg-red-100 text-red-800';
    if (s <= min * 2) return 'bg-yellow-100 text-yellow-800';
    return 'bg-green-100 text-green-800';
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Gestión de Productos</h1>
          <p className="text-gray-600">Administra el inventario del supermercado</p>
        </div>
        {(userRole === 'admin' || userRole === 'inventory') && (
          <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
            <DialogTrigger asChild>
              <Button onClick={openNew} className="flex items-center gap-2">
                <Plus className="h-4 w-4" /> Nuevo Producto
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingId ? 'Editar Producto' : 'Nuevo Producto'}</DialogTitle>
              </DialogHeader>
              <div className="space-y-4">
                <div><Label>Código</Label><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></div>
                <div><Label>Nombre</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
                <div><Label>Precio de costo (₡)</Label><Input type="number" step="0.01" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: parseFloat(e.target.value) || 0 })} /></div>
                <div><Label>Precio de venta (₡)</Label><Input type="number" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: parseFloat(e.target.value) || 0 })} /></div>
                <div>
                  <Label>Categoría</Label>
                  <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                    <SelectTrigger><SelectValue placeholder="Selecciona" /></SelectTrigger>
                    <SelectContent>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Unidad</Label>
                  <Select value={form.unit} onValueChange={(v) => setForm({ ...form, unit: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{units.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <p className="text-xs text-muted-foreground">El precio de venta es neto antes de IVA. El impuesto se agrega al cobrar.</p>
                <CabysPicker key={editingId ?? 'new'} value={form.cabys_code} onSelect={r => { setCabysInfo(r); setForm(f => ({ ...f, cabys_code: r.code, gti_unit_code: f.gti_unit_code || UNIT_HINT[f.unit] || 0 })); }} />
                <div className="rounded-md border bg-muted/40 p-3 text-sm space-y-1" role="group" aria-label="Impuesto según CABYS">
                  <p className="font-medium">Impuesto según el catálogo CABYS (no se digita)</p>
                  {cabysInfo ? <>
                    <p><span className="font-mono">{cabysInfo.code}</span> — {cabysInfo.description}</p>
                    <dl className="grid grid-cols-3 gap-2">
                      <div><dt className="text-xs text-muted-foreground">IVA</dt><dd className="font-semibold">{taxLabel(cabysInfo.tax_rate, cabysInfo.tax_rate_code)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Código de impuesto</dt><dd className="font-semibold">{cabysInfo.tax_rate_code ? '01 (IVA)' : '—'}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Código de tarifa GTI</dt><dd className="font-semibold">{cabysInfo.tax_rate_code ?? '—'}</dd></div>
                    </dl>
                    {cabysInfo.tax_rate_code == null && <p role="alert" className="text-destructive">El catálogo no permite identificar la tarifa de este código (no figura como exento ni con un porcentaje admitido, o el código ya no está vigente). El producto no podrá ir en un comprobante electrónico hasta que el catálogo oficial lo aclare.</p>}
                    <Button type="button" variant="link" className="h-auto p-0" onClick={() => { setCabysInfo(null); setForm(f => ({ ...f, cabys_code: '' })); }}>Quitar código CABYS</Button>
                  </> : <p>Sin código CABYS. Mientras tanto se cobra con la tarifa general del 13 % y el producto no puede ir en un comprobante electrónico.</p>}
                </div>
                <div><Label>Unidad fiscal GTI</Label><Select value={String(form.gti_unit_code)} onValueChange={v=>setForm({...form,gti_unit_code:Number(v)})}><SelectTrigger aria-label="Unidad fiscal GTI"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="0">Sin definir</SelectItem><SelectItem value="1">Unidad (1)</SelectItem><SelectItem value="2">Kilogramo (2)</SelectItem><SelectItem value="5">Litro (5)</SelectItem><SelectItem value="100">Otros servicios (100, no validado)</SelectItem></SelectContent></Select><p className="text-xs">Libra: no se convierte automáticamente; defina la unidad fiscal con el administrador.</p></div>
                <div className="flex gap-2 items-center"><Checkbox id="product-service" checked={form.is_service} onCheckedChange={v=>setForm({...form,is_service:v===true})}/><Label htmlFor="product-service">Servicio (emisión no validada)</Label></div>
                {userRole === 'admin' && <div className="flex gap-2 items-center"><Checkbox id="product-test" checked={form.is_test} onCheckedChange={v=>setForm({...form,is_test:v===true})}/><Label htmlFor="product-test">Producto de prueba (no aparece en caja ni se vende)</Label></div>}
                <div><Label>Stock</Label><Input type="number" value={form.stock} onChange={(e) => setForm({ ...form, stock: parseFloat(e.target.value) || 0 })} /></div>
                <div><Label>Stock mínimo</Label><Input type="number" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: parseFloat(e.target.value) || 0 })} /></div>
                <Button onClick={handleSave} className="w-full">{editingId ? 'Actualizar' : 'Crear'}</Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 h-4 w-4" />
            <Input placeholder="Buscar por nombre o código..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-10" />
          </div>
        </CardContent>
      </Card>

      {!loading && pending.length > 0 && (
        <Card className="border-amber-300 bg-amber-50"><CardContent className="p-4 space-y-2">
          <p className="font-semibold">{pending.length} de {products.length} productos sin clasificación fiscal</p>
          <p className="text-sm">No se pueden incluir en un comprobante electrónico hasta completarla. En cada producto pulse Editar y:</p>
          <ol className="text-sm list-decimal pl-5"><li>Busque el código CABYS por descripción y elija el que corresponde exactamente al producto.</li><li>El IVA y el código de tarifa se toman solos del catálogo oficial; no se digitan. Puede ser distinto del 13 % general, lo que cambia el impuesto al cobrar.</li><li>Elija la unidad fiscal (unidad, kilogramo o litro). Los productos por libra requieren decidir la unidad con el contador.</li></ol>
          <Button variant="outline" size="sm" onClick={() => setOnlyPending(!onlyPending)}>{onlyPending ? 'Ver todos los productos' : 'Ver solo los pendientes'}</Button>
        </CardContent></Card>
      )}

      {loading ? (
        <p className="text-center text-gray-500">Cargando...</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((p) => (
            <Card key={p.id} className="hover:shadow-lg transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex justify-between items-start">
                  <div>
                    <CardTitle className="text-lg">{p.name}</CardTitle>
                    <p className="text-sm text-gray-600">Código: {p.code}</p>
                  </div>
                  {(userRole === 'admin' || userRole === 'inventory') && (
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" aria-label={`Editar ${p.name}`} onClick={() => handleEdit(p)}><Edit className="h-4 w-4" /></Button>
                      {userRole === 'admin' && (
                        <Button variant="ghost" size="sm" aria-label={`Eliminar ${p.name}`} onClick={() => handleDelete(p.id)} className="text-red-600"><Trash2 className="h-4 w-4" /></Button>
                      )}
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <Badge variant="outline">{p.fiscal_confirmed_at ? `CABYS ${p.cabys_code}` : !p.cabys_code ? 'Sin clasificación fiscal' : p.tax_rate_code == null ? `CABYS ${p.cabys_code} · tarifa sin identificar` : `CABYS ${p.cabys_code} · falta unidad fiscal`}</Badge>
                  {p.cabys?.description && <p className="text-xs text-muted-foreground">{p.cabys.description}</p>}
                  <div className="flex justify-between"><span className="text-sm text-gray-600">IVA:</span><span className="text-sm">{p.cabys_code ? `${taxLabel(p.tax_rate, p.tax_rate_code)}${p.tax_rate_code ? ` · tarifa GTI ${p.tax_rate_code}` : ''}` : '13 % general (sin CABYS)'}</span></div>
                  {p.is_test && <Badge variant="secondary" className="ml-2">Producto de prueba · no aparece en caja ni se vende</Badge>}
                  <div className="flex justify-between"><span className="text-sm text-gray-600">Costo:</span><span className="font-medium text-gray-700">₡{Number(p.cost_price ?? 0).toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-sm text-gray-600">Precio venta:</span><span className="font-semibold text-green-600">₡{Number(p.price).toFixed(2)}</span></div>
                  <div className="flex justify-between"><span className="text-sm text-gray-600">Categoría:</span><Badge variant="secondary">{p.category}</Badge></div>
                  <div className="flex justify-between"><span className="text-sm text-gray-600">Unidad:</span><span className="text-sm">{p.unit}</span></div>
                  <div className="flex justify-between items-center"><span className="text-sm text-gray-600">Stock:</span><Badge className={stockBadge(Number(p.stock), Number(p.min_stock))}>{Number(p.stock)}</Badge></div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <Card><CardContent className="text-center py-8 text-gray-500">No se encontraron productos</CardContent></Card>
      )}
    </div>
  );
};

export default Products;
