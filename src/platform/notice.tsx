import { Link } from '@tanstack/react-router';
export function ApplicationNotice() {
  return null;
}

export function ChatAvailability() {
  return (
    <p className="chat-availability">
      Connect an AI model in <Link to="/settings">Global settings</Link> to
      start chatting.
    </p>
  );
}
