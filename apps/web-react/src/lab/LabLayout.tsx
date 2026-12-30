import { Outlet, Link } from '@tanstack/react-router'


export function LabLayout() {
  return (
    <div className="flex flex-col md:flex-row gap-6">
      <aside className="w-full md:w-64 flex-shrink-0">
        <nav aria-label="Experiments" className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 sticky top-24">
          <h2 className="font-bold text-gray-900 mb-4 px-2">Experiments</h2>
          <ul className="space-y-1">
            <li>
              <Link
                to="/lab/concurrent"
                className="block px-3 py-2 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 hover:text-blue-600 [&.active]:bg-blue-50 [&.active]:text-blue-700"
              >
                Concurrent Rendering
              </Link>
            </li>
            <li>
              <Link
                to="/lab/external-store"
                className="block px-3 py-2 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 hover:text-blue-600 [&.active]:bg-blue-50 [&.active]:text-blue-700"
              >
                External Store (Tearing)
              </Link>
            </li>
            <li>
              <Link
                to="/lab/paint"
                className="block px-3 py-2 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 hover:text-blue-600 [&.active]:bg-blue-50 [&.active]:text-blue-700"
              >
                Paint Breakdown
              </Link>
            </li>
            <li>
              <Link
                to="/lab/streaming"
                className="block px-3 py-2 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 hover:text-blue-600 [&.active]:bg-blue-50 [&.active]:text-blue-700"
              >
                Streaming vs. Buffered
              </Link>
            </li>
            <li>
              <Link
                to="/lab/loading"
                className="block px-3 py-2 rounded-md text-sm font-medium text-gray-700 hover:bg-gray-50 hover:text-blue-600 [&.active]:bg-blue-50 [&.active]:text-blue-700"
              >
                Loading &amp; Memory
              </Link>
            </li>
          </ul>
        </nav>
      </aside>
      
      <div className="flex-1">
        <Outlet />
      </div>
    </div>
  )
}
