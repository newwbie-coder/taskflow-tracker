import { ReactNode, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import OwnerNotifications from '@/components/OwnerNotifications';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  LayoutDashboard,
  Users,
  ClipboardList,
  BarChart3,
  Target,
  ListTodo,
  LogOut,
  Activity,
  CalendarClock,
  BellRing,
  Menu,
} from 'lucide-react';

const navItems = {
  employee: [
    { label: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { label: 'My Scorecard', icon: Target, path: '/scorecard' },
    { label: 'Attendance', icon: CalendarClock, path: '/shifts' },
  ],
  manager: [
    { label: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { label: 'Assign Tasks', icon: ClipboardList, path: '/assign' },
    { label: 'Activity Board', icon: Activity, path: '/activity' },
    { label: 'Templates', icon: ListTodo, path: '/templates' },
    { label: 'Shift Settings', icon: CalendarClock, path: '/shifts' },
    { label: 'Notification Logs', icon: BellRing, path: '/notification-logs' },
  ],
  owner: [
    { label: 'Dashboard', icon: LayoutDashboard, path: '/dashboard' },
    { label: 'Assign Tasks', icon: ClipboardList, path: '/assign' },
    { label: 'Activity Board', icon: Activity, path: '/activity' },
    { label: 'Templates', icon: ListTodo, path: '/templates' },
    { label: 'Shift Settings', icon: CalendarClock, path: '/shifts' },
    { label: 'Analytics', icon: BarChart3, path: '/analytics' },
    { label: 'Notification Logs', icon: BellRing, path: '/notification-logs' },
    { label: 'Manage Users', icon: Users, path: '/users' },
  ],
};

export default function AppLayout({ children }: { children: ReactNode }) {
  const { profile, highestRole, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const items = navItems[highestRole] || navItems.employee;
  const currentItem = items.find((item) => item.path === location.pathname);

  const renderNavItems = (closeAfterNavigate = false) =>
    items.map((item) => {
      const isActive = location.pathname === item.path;
      return (
        <button
          key={item.path}
          onClick={() => {
            navigate(item.path);
            if (closeAfterNavigate) setMobileNavOpen(false);
          }}
          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
            isActive
              ? 'bg-sidebar-primary text-sidebar-primary-foreground'
              : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
          }`}
        >
          <item.icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{item.label}</span>
        </button>
      );
    });

  const sidebarContent = (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="border-b border-sidebar-border p-5">
        <h1 className="font-display text-xl font-bold text-sidebar-primary-foreground tracking-tight">
          TaskFlow
        </h1>
        <p className="mt-1 text-xs text-sidebar-foreground/60">Productivity Tracker</p>
      </div>

      <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
        {renderNavItems(isMobile)}
      </nav>

      {(highestRole === 'owner' || highestRole === 'manager') && (
        <div className="px-3 pb-2">
          <OwnerNotifications />
        </div>
      )}

      <div className="border-t border-sidebar-border p-4">
        <div className="mb-3 flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">
            {profile?.full_name?.[0]?.toUpperCase() || '?'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{profile?.full_name}</p>
            <p className="text-xs capitalize text-sidebar-foreground/50">{highestRole}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent"
          onClick={async () => {
            try {
              await signOut();
            } catch (e) {
              console.error('Sign out error:', e);
            }
            setMobileNavOpen(false);
            navigate('/login');
          }}
        >
          <LogOut className="w-4 h-4 mr-2" />
          Sign Out
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-64 shrink-0 md:flex">
        {sidebarContent}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="min-w-0">
              <p className="font-display text-lg font-bold tracking-tight">TaskFlow</p>
              <p className="truncate text-xs text-muted-foreground">
                {currentItem?.label || 'Productivity Tracker'}
              </p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        </div>

        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent side="left" className="w-[85vw] max-w-sm p-0 border-r-0">
            <SheetHeader className="sr-only">
              <SheetTitle>Navigation</SheetTitle>
            </SheetHeader>
            {sidebarContent}
          </SheetContent>
        </Sheet>

        <main className="min-w-0 flex-1 overflow-auto">
          <div className="mx-auto max-w-7xl p-4 sm:p-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
