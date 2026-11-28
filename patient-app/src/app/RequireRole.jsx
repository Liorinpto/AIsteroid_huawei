import { useEffect, useState } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { fetchCurrentUser } from '../api/auth.js'

export default function RequireRole() {
  const [state, setState] = useState({ loading: true, user: null })
  useEffect(() => {
    let alive = true
    fetchCurrentUser().then(user => { if (alive) setState({ loading: false, user }) })
    return () => { alive = false }
  }, [])
  if (state.loading) return <p role="status" className="p-8 text-center text-slate-500">正在恢复登录…</p>
  return state.user ? <Outlet /> : <Navigate to="/" replace />
}
