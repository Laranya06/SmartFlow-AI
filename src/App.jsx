import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import Analytics from './pages/Analytics.jsx'
import AutomationLogs from './pages/AutomationLogs.jsx'
import CitizenReporting from './pages/CitizenReporting.jsx'
import Dashboard from './pages/Dashboard.jsx'
import EmergencyManagement from './pages/EmergencyManagement.jsx'
import Leaderboard from './pages/Leaderboard.jsx'
import RoadAlerts from './pages/RoadAlerts.jsx'
import RoutePlanner from './pages/RoutePlanner.jsx'
import Settings from './pages/Settings.jsx'
import TrafficMap from './pages/TrafficMap.jsx'
import TrafficSimulator from './pages/TrafficSimulator.jsx'
import AiCameraMonitoring from './pages/AiCameraMonitoring.jsx'
import { AuthProvider } from './contexts/AuthContext.jsx'
import './App.css'

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Dashboard />} />
            <Route path="traffic-map" element={<TrafficMap />} />
            <Route path="traffic-simulator" element={<TrafficSimulator />} />
            <Route path="ai-cameras" element={<AiCameraMonitoring />} />
            <Route path="emergency" element={<EmergencyManagement />} />
            <Route path="routes" element={<RoutePlanner />} />
            <Route path="alerts" element={<RoadAlerts />} />
            <Route path="citizen-reporting" element={<CitizenReporting />} />
            <Route path="leaderboard" element={<Leaderboard />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="automation-logs" element={<AutomationLogs />} />
            <Route path="settings" element={<Settings />} />
            <Route path="emergency-management" element={<Navigate to="/emergency" replace />} />
            <Route path="route-planner" element={<Navigate to="/routes" replace />} />
            <Route path="road-alerts" element={<Navigate to="/alerts" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
