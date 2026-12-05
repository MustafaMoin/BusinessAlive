import { useEffect } from 'react'
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from './hooks/useAuth'
import { useSandboxEnded } from './hooks/useSandboxEnded'
import { SESSION_ENDED_EVENT } from './api/client'
import SandboxEnded from './components/SandboxEnded'
import Layout from './components/Layout'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Signup from './pages/Signup'
import Join from './pages/Join'
import Pricing from './pages/Pricing'
import Legal from './pages/Legal'
import NotFound from './pages/NotFound'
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

/** A signed-in call answered 401: the session expired or was revoked. Clear it and say so on the sign-in page. */
function SessionWatcher() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  useEffect(() => {
    const onEnded = () => {
      if (!qc.getQueryData(['session'])) return
      qc.setQueryData(['session'], null)
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      navigate('/login?expired=1', { replace: true })
    }
    window.addEventListener(SESSION_ENDED_EVENT, onEnded)
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded)
  }, [qc, navigate])
  return null
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth()
  const sandboxEnded = useSandboxEnded()
  if (sandboxEnded) return <SandboxEnded />
  if (isLoading) {
    return (
      <div className="flex items-center justify-center" style={{ minHeight: '50vh' }}>
        <div className="spinner" aria-label="Loading" />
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
    <>
      <SessionWatcher />
      <Routes>
        {/* Public routes */}
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/join" element={<Join />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/privacy" element={<Legal />} />
        <Route path="/terms" element={<Legal />} />
        <Route path="/security" element={<Legal />} />
        <Route path="/contact" element={<Legal />} />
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
          <Route path="*" element={<Navigate to="/app/overview" replace />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  )
}
