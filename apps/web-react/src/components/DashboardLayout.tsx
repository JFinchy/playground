import { Link, Outlet } from "@tanstack/react-router";

const TABS = [
  { to: "/performance-dashboard", label: "Web Vitals" },
  { to: "/performance-dashboard/gateway", label: "MCP gateway" },
] as const;

export function DashboardLayout() {
  return (
    <div>
      <nav aria-label="Dashboard views" className="flex gap-1 border-b border-gray-200 mb-6">
        {TABS.map(({ to, label }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact: true }}
            className="px-3 py-2 text-sm font-medium border-b-2 -mb-px"
            activeProps={{ className: "border-blue-600 text-blue-700" }}
            inactiveProps={{ className: "border-transparent text-gray-600 hover:text-blue-600" }}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
