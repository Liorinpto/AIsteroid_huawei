import { HashRouter, Navigate, Routes, Route } from 'react-router-dom'
import AppShell from './mobile/AppShell.jsx'
import ServerSettings from './mobile/ServerSettings.jsx'
import RequireRole from './app/RequireRole.jsx'
import Home from './pages/Home.jsx'
import Doctor from './pages/Doctor.jsx'
import DoctorDifficulty from './pages/DoctorDifficulty.jsx'
import DoctorUsers from './pages/DoctorUsers.jsx'
import DoctorTraining from './pages/DoctorTraining.jsx'
import DoctorConversations from './pages/DoctorConversations.jsx'

export default function App() {
  return <HashRouter><AppShell><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/settings" element={<ServerSettings />} />
    <Route element={<RequireRole />}>
      <Route path="/doctor" element={<Doctor />} />
      <Route path="/doctor/difficulty" element={<DoctorDifficulty />} />
      <Route path="/doctor/users" element={<DoctorUsers />} />
      <Route path="/doctor/training" element={<DoctorTraining />} />
      <Route path="/doctor/conversations" element={<DoctorConversations />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></AppShell></HashRouter>
}
