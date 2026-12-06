import { Info } from 'lucide-react';
export function ApplicationNotice() {
  return (
    <div className="offline-banner demo-notice" role="status">
      <Info size={20} aria-hidden="true" />
      <div>
        <strong>Demo mode — nothing is saved</strong>
        <p>
          Try the editor freely. Reloading resets everything. AI features are
          unavailable in this demo.
        </p>
      </div>
    </div>
  );
}

export function ChatAvailability() {
  return (
    <p className="chat-availability">AI chat is unavailable in this demo.</p>
  );
}
