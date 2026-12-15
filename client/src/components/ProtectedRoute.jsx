import { Navigate, useLocation } from 'react-router-dom';

/**
 * Gate for routes that need an account, and optionally a role.
 *
 * Signed-out visitors go to /login, carrying the page they asked for so
 * they land back on it after signing in. A signed-in user without the
 * role is sent to the app's home rather than shown an empty admin page.
 *
 * This only decides what the browser SHOWS. The server checks the same
 * things on every request (requireUser / requireAdmin), which is what
 * actually protects the data.
 */
export default function ProtectedRoute({ user, roles, children }) {
  const location = useLocation();

  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/create" replace />;
  return children;
}
