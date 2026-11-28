import { HashRouter, Navigate, Routes, Route } from 'react-router-dom'
import AppShell from './mobile/AppShell.jsx'
import ServerSettings from './mobile/ServerSettings.jsx'
import RequireRole from './app/RequireRole.jsx'
import Home from './pages/Home.jsx'
import PatientSelect from './pages/PatientSelect.jsx'
import Patient from './pages/Patient.jsx'
import AIChat from './pages/AIChat.jsx'
import Companion from './pages/Companion.jsx'
import Watch from './pages/Watch.jsx'
import EmojiGame from './pages/EmojiGame.jsx'
import ColorLineGame from './pages/ColorLineGame.jsx'
import ClassificationGame from './pages/ClassificationGame.jsx'
import ObjectNamingGame from './pages/ObjectNamingGame.jsx'

export default function App() {
  return <HashRouter><AppShell><Routes>
    <Route path="/" element={<Home />} />
    <Route path="/settings" element={<ServerSettings />} />
    <Route element={<RequireRole />}>
      <Route path="/patient" element={<PatientSelect />} />
      <Route path="/patient/games" element={<Patient />} />
      <Route path="/patient/ai-chat" element={<AIChat />} />
      <Route path="/patient/companion" element={<Companion />} />
      <Route path="/patient/watch" element={<Watch />} />
      <Route path="/object-game" element={<ObjectNamingGame />} />
      <Route path="/emoji-game" element={<EmojiGame />} />
      <Route path="/color-game" element={<ColorLineGame />} />
      <Route path="/classification-game" element={<ClassificationGame />} />
    </Route>
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes></AppShell></HashRouter>
}
