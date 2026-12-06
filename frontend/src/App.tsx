import { useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import { useUserStore } from './store/userStore';
import { Layout } from './components/layout/Layout';
// We will create these pages next
import { Home } from './pages/Home';
import { Shop } from './pages/Shop';
import { Cart } from './pages/Cart';
import { Recipes } from './pages/Recipes';
import { AdminLogin } from './pages/admin/AdminLogin';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminRoute } from './components/auth/AdminRoute';
import { Profile } from './pages/Profile';
import { Contact } from './pages/Contact';
import { DeliveryDashboard } from './pages/DeliveryDashboard';
import { DeliveryLogin } from './pages/DeliveryLogin';
import { PhonePeStatus } from './pages/PhonePeStatus';

function App() {
  const initializeAuth = useUserStore(state => state.initializeAuth);

  useEffect(() => {
    initializeAuth();
  }, [initializeAuth]);

  return (
    <Routes>
      {/* Admin Routes */}
      <Route path="/admin" element={<AdminLogin />} />
      <Route 
        path="/admin/dashboard" 
        element={
          <AdminRoute>
            <AdminDashboard />
          </AdminRoute>
        } 
      />

      {/* Delivery Routes */}
      <Route path="/delivery" element={<DeliveryDashboard />} />
      <Route path="/delivery/login" element={<DeliveryLogin />} />

      {/* Public Routes */}
      <Route path="/" element={<Layout><Home /></Layout>} />
      <Route path="/shop" element={<Layout><Shop /></Layout>} />
      <Route path="/recipes" element={<Layout><Recipes /></Layout>} />
      <Route path="/cart" element={<Layout><Cart /></Layout>} />
      <Route path="/payment/phonepe/status" element={<Layout><PhonePeStatus /></Layout>} />
      <Route path="/profile" element={<Layout><Profile /></Layout>} />
      <Route path="/contact" element={<Layout><Contact /></Layout>} />
    </Routes>
  )
}

export default App
