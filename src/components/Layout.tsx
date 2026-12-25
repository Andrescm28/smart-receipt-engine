import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { LogOut, Home, Package, FileText, BarChart3, Users, Receipt, Store, ClipboardList, CheckSquare, Calculator, Shield } from 'lucide-react';
import type { AppRole } from '@/hooks/useAuth';

interface LayoutProps {
  children: React.ReactNode;
  userRole: AppRole;
  onLogout: () => void;
}

const ROLE_LABEL: Record<AppRole, string> = {
  admin: 'Administrador',
  inventory: 'Inventario',
  accountant: 'Contador',
  cashier: 'Cajero',
};

const ROLE_BADGE: Record<AppRole, string> = {
  admin: 'bg-blue-100 text-blue-800',
  inventory: 'bg-purple-100 text-purple-800',
  accountant: 'bg-amber-100 text-amber-800',
  cashier: 'bg-green-100 text-green-800',
};

const Layout = ({ children, userRole, onLogout }: LayoutProps) => {
  const location = useLocation();

  const menuItems: { path: string; label: string; icon: any; roles: AppRole[] }[] = [
    { path: '/', label: 'Dashboard', icon: Home, roles: ['admin'] },
    { path: '/accounting', label: 'Contaduría', icon: Calculator, roles: ['accountant'] },
    { path: '/products', label: 'Productos', icon: Package, roles: ['admin', 'inventory'] },
    { path: '/inventory-requests', label: 'Mis solicitudes', icon: ClipboardList, roles: ['inventory'] },
    { path: '/inventory-approvals', label: 'Aprobaciones', icon: CheckSquare, roles: ['admin'] },
    { path: '/billing', label: 'Facturación', icon: FileText, roles: ['admin'] },
    { path: '/reports', label: 'Reportes', icon: BarChart3, roles: ['admin'] },
    { path: '/supermarkets', label: 'Supermercados y cajas', icon: Store, roles: ['admin'] },
    { path: '/users', label: 'Usuarios', icon: Users, roles: ['admin'] },
    { path: '/access-security', label: 'Seguridad de acceso', icon: Shield, roles: ['admin'] },
    { path: '/cabys', label: 'Catálogo CABYS', icon: Package, roles: ['admin'] },
    { path: '/electronic-documents', label: 'Facturación electrónica', icon: Receipt, roles: ['admin', 'accountant'] },
    { path: '/emisor', label: 'Configuración GTI', icon: Receipt, roles: ['admin', 'accountant'] },
    { path: '/gti-test', label: 'Prueba GTI', icon: CheckSquare, roles: ['admin'] },
  ];

  const filteredMenuItems = menuItems.filter((item) => item.roles.includes(userRole));

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Top Bar — shared across all views */}
      <Card className="w-full rounded-none border-b shadow-sm">
        <div className="flex justify-between items-center p-4">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <FileText className="h-6 w-6 text-blue-600" />
              <h1 className="text-xl font-bold text-gray-800">🛒 SuperMarket POS</h1>
            </div>
            <div className={`${ROLE_BADGE[userRole]} px-3 py-1 rounded-full text-sm font-medium`}>
              {ROLE_LABEL[userRole]}
            </div>
          </div>

          <Button
            variant="outline"
            onClick={onLogout}
            className="text-red-600 border-red-200 hover:bg-red-50"
          >
            <LogOut className="h-4 w-4 mr-2" />
            Cerrar Sesión
          </Button>
        </div>
      </Card>

      <div className="flex flex-1 overflow-hidden">
        <Card className="w-48 md:w-64 shrink-0 rounded-none border-r shadow-sm">
          <nav className="p-4 space-y-2">
            {filteredMenuItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path;

              return (
                <Link key={item.path} to={item.path}>
                  <Button
                    variant={isActive ? 'default' : 'ghost'}
                    className={`w-full justify-start gap-3 ${
                      isActive ? 'bg-blue-600 text-white' : 'hover:bg-gray-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Button>
                </Link>
              );
            })}
          </nav>
        </Card>

        <div className="flex-1 min-w-0 p-4 md:p-6 overflow-auto">{children}</div>
      </div>
    </div>
  );
};

export default Layout;
