import { Routes, Route, Navigate } from "react-router-dom";
import { useState } from "react";
import Layout from "@/components/Layout";
import Dashboard from "@/components/Dashboard";
import Products from "@/components/Products";
import Billing from "@/components/Billing";
import Reports from "@/components/Reports";
import Users from "@/components/Users";
import Login from "@/components/Login";
import CashierLayout from "@/components/CashierLayout";
import CashCut from "@/components/CashCut";
import EmisorConfig from "@/components/EmisorConfig";
import Supermarkets from "@/components/Supermarkets";
import InventoryRequests from "@/components/InventoryRequests";
import InventoryApprovals from "@/components/InventoryApprovals";
import AccountantDashboard from "@/components/AccountantDashboard";
import ElectronicDocuments from '@/components/ElectronicDocuments';
import CabysCatalog from '@/components/CabysCatalog';
import GtiTest from '@/components/GtiTest';
import AccessSecurity from "@/components/AccessSecurity";
import { useAuth } from "@/hooks/useAuth";

export interface Product {
  id: string;
  code: string;
  name: string;
  price: number;
  category: string;
  unit: string;
  stock: number;
}

const Index = () => {
  const { user, role, loading, signOut } = useAuth();
  const [showCashCut, setShowCashCut] = useState(false);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <p className="text-gray-600">Cargando...</p>
      </div>
    );
  }

  if (!user) return <Login />;
  if (!role) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div><p className="text-gray-600">No tiene un rol asignado. Contacte al administrador.</p><button onClick={signOut}>Cerrar Sesión</button></div>
      </div>
    );
  }

  if (role === 'cashier') {
    return (
      <>
        <CashierLayout onLogout={signOut} onCashCut={() => setShowCashCut(true)}>
          <Routes><Route path="/" element={<Billing/>}/><Route path="/billing" element={<Billing/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes>
        </CashierLayout>
        {showCashCut && <CashCut onClose={() => setShowCashCut(false)} />}
      </>
    );
  }

  if (role === 'inventory') {
    return (
      <Layout userRole={role} onLogout={signOut}>
        <Routes>
          <Route path="/" element={<Navigate to="/products" replace />} />
          <Route path="/products" element={<Products userRole={role} />} />
          <Route path="/inventory-requests" element={<InventoryRequests />} />
          <Route path="*" element={<Navigate to="/products" replace />} />
        </Routes>
      </Layout>
    );
  }

  if (role === 'accountant') {
    return (
      <Layout userRole={role} onLogout={signOut}>
        <Routes>
          <Route path="/" element={<Navigate to="/accounting" replace />} />
          <Route path="/accounting" element={<AccountantDashboard />} />
          <Route path="/emisor" element={<EmisorConfig />} />
          <Route path="/electronic-documents" element={<ElectronicDocuments/>}/>
          <Route path="*" element={<Navigate to="/accounting" replace />} />
        </Routes>
      </Layout>
    );
  }

  return (
    <Layout userRole={role} onLogout={signOut}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/products" element={<Products userRole={role} />} />
        <Route path="/cabys" element={<CabysCatalog/>}/>
        <Route path="/billing" element={<Billing />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/users" element={<Users />} />
        <Route path="/access-security" element={<AccessSecurity />} />
        <Route path="/supermarkets" element={<Supermarkets />} />
        <Route path="/emisor" element={<EmisorConfig />} />
        <Route path="/gti-test" element={<GtiTest />} />
        <Route path="/electronic-documents" element={<ElectronicDocuments/>}/>
        <Route path="/inventory-approvals" element={<InventoryApprovals />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
};

export default Index;
