import { createRootRoute, Outlet } from '@tanstack/react-router';
import { ApplicationProviders } from '../src/components/application-providers';
function Root() {
  return (
    <ApplicationProviders>
      <Outlet />
    </ApplicationProviders>
  );
}
export const Route = createRootRoute({ component: Root });
