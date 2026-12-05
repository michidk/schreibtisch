import { createFileRoute } from '@tanstack/react-router';
import { GlobalSettings } from './-components/global-settings';
export const Route = createFileRoute('/settings/')({
  ssr: false,
  component: GlobalSettings,
});
