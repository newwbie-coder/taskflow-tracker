import { ReactNode } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import OwnerNotifications from '@/components/OwnerNotifications';
import {
  LayoutDashboard,
  Users,
  ClipboardList,
  BarChart3,
  ListTodo,
  LogOut,
  Activity,
  Settings,
} from 'lucide-react';

const navItems = {
  employee: [
    { label: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
  ],
  manager: [
    { label: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { label: 'Assign Tasks', icon: ClipboardList, path: '/assign' },
    { label: 'Activity Board', icon: Activity, path: '/activity' },
    { label: 'Templates', icon: ListTodo, path: '/templates' },
  ],
  owner: [
    { label: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { label: 'Assign Tasks', icon: ClipboardList, path: '/assign' },
    { label: 'Activity Board', icon: Activity, path: '/activity' },
    { label: 'Templates', icon: ListTodo, path: '/templates' },
    { label: 'Analytics', icon: BarChart3, path: '/analytics' },
    { label: 'Manage Users', icon: Users, path: '/users' },
  ],
};

export default function AppLayout({ children }: { children: ReactNode }) {
  const { profile, highestRole, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const items = navItems[highestRole] || navItems.employee;

  return (
    <div className="flex h-screen">
      {/* Sidebar */}
      <aside className="w-64 bg-sidebar text-sidebar-foreground flex flex-col shrink-0">
        <div className="p-5 border-b border-sidebar-border">
          <h1 className="font-display text-xl font-bold text-sidebar-primary-foreground tracking-tight">
            TaskFlow
          </h1>
          <p className="text-xs text-sidebar-foreground/60 mt-1">Productivity Tracker</p>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {items.map((item) => {
            const isActive = location.pathname === item.path;
            return (
              <button
                key={item.path}
                onClick={() => navigate(item.path)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-sidebar-primary text-sidebar-primary-foreground'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
                }`}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        {highestRole === 'owner' && (
          <div className="px-3 pb-2">
            <OwnerNotifications />
          </div>
        )}

        <div className="p-4 border-t border-sidebar-border">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-8 h-8 rounded-full bg-sidebar-primary flex items-center justify-center text-sidebar-primary-foreground text-sm font-bold">
              {profile?.full_name?.[0]?.toUpperCase() || '?'}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{profile?.full_name}</p>
              <p className="text-xs text-sidebar-foreground/50 capitalize">{highestRole}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent"
            onClick={async () => {
              try { await signOut(); } catch (e) { console.error('Sign out error:', e); }
              navigate('/login');
            }}
          >
            <LogOut className="w-4 h-4 mr-2" />
            Sign Out
          </Button>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-auto">
        <div className="p-6 max-w-7xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
