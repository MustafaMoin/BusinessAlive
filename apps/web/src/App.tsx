import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { useSandboxEnded } from './hooks/useSandboxEnded'
import SandboxEnded from './components/SandboxEnded'
import Layout from './components/Layout'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Docs from './pages/Docs'
import Overview from './pages/Overview'
import Integrations from './pages/Integrations'
import Requests from './pages/Requests'
import Incidents from './pages/Incidents'
import Audit from './pages/Audit'
import Demo from './pages/Demo'
import Settings from './pages/Settings'
import PublicIntake from './pages/PublicIntake'
import Receipt from './pages/Receipt'
import Proof from './pages/Proof'
import Verify from './pages/Verify'
import IncidentDetail from './pages/IncidentDetail'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const sandboxEnded = useSandboxEnded()
  if (sandboxEnded) return <SandboxEnded />
  
  if (isLoading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '50vh' }}>
        <div className="spinner" />
      </div>
    )
  }
  
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />
  }
  
  return <>{children}</>
}

export default function App() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/docs" element={<Docs />} />
      <Route path="/b/:slug" element={<PublicIntake />} />
      <Route path="/receipt" element={<Receipt />} />
      <Route path="/verify" element={<Verify />} />
      <Route path="/verify/:reportId" element={<Verify />} />
      
      {/* Protected app routes */}
      <Route path="/app" element={
        <ProtectedRoute>
          <Layout />
        </ProtectedRoute>
      }>
        <Route index element={<Navigate to="/app/overview" replace />} />
        <Route path="overview" element={<Overview />} />
        <Route path="integrations" element={<Integrations />} />
        <Route path="requests" element={<Requests />} />
        <Route path="incidents" element={<Incidents />} />
        <Route path="incidents/:incidentId" element={<IncidentDetail />} />
        <Route path="proof" element={<Proof />} />
        <Route path="audit" element={<Audit />} />
        <Route path="demo" element={<Demo />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      
      {/* Catch all */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}