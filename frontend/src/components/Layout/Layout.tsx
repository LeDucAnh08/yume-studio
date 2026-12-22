import { useCallback, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Breadcrumbs from './Breadcrumbs';
import { AdminNotificationsBell } from './AdminNotificationsBell';
import { Logo } from '../atoms';

const Layout = () => {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menuRef = useRef<HTMLButtonElement>(null);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  return (
    <div className="staff-shell">
      <a className="staff-skip-link" href="#staff-main-content">
        Bỏ qua menu, đến nội dung
      </a>
      <Sidebar isOpen={sidebarOpen} onClose={closeSidebar} triggerRef={menuRef} />

      {/* Mobile top bar */}
      <div className="staff-topbar">
        <button
          ref={menuRef}
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="staff-icon-button"
          aria-label="Mở menu"
          aria-expanded={sidebarOpen}
          aria-haspopup="dialog"
          aria-controls={sidebarOpen ? 'staff-mobile-navigation' : undefined}
        >
          <Menu size={22} aria-hidden="true" />
        </button>
        <Logo size={26} />
        <span>Yume Studio</span>
      </div>

      <main id="staff-main-content" className="staff-main" tabIndex={-1}>
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <Breadcrumbs />
          </div>
          <AdminNotificationsBell />
        </div>
        <Outlet />
      </main>
    </div>
  );
};

export default Layout;
