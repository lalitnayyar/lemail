import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { get } from './api';
import Toasts from './components/Toasts';
import Board from './pages/Board';
import Login from './pages/Login';
import Settings from './pages/Settings';

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    get('/auth/me').then(() => setAuthed(true)).catch(() => setAuthed(false));
  }, []);

  if (authed === null) {
    return <div className="min-h-screen board-glow scanlines" />;
  }

  return (
    <>
      <Routes>
        <Route path="/login" element={authed ? <Navigate to="/" /> : <Login onLogin={() => setAuthed(true)} />} />
        <Route path="/settings/*" element={authed ? <Settings /> : <Navigate to="/login" />} />
        <Route path="*" element={authed ? <Board /> : <Navigate to="/login" />} />
      </Routes>
      <Toasts />
    </>
  );
}
