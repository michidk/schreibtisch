import { ClientOnly, createFileRoute } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { WritingSkeleton } from '../components/writing-skeleton';

const WritingApp = lazy(() =>
  import('./-components/writing-app').then((module) => ({
    default: module.WritingApp,
  })),
);

export const Route = createFileRoute('/')({
  component: WritingPage,
  pendingComponent: WritingSkeleton,
});

function WritingPage() {
  return (
    <ClientOnly fallback={<WritingSkeleton />}>
      <Suspense fallback={<WritingSkeleton />}>
        <WritingApp />
      </Suspense>
    </ClientOnly>
  );
}
