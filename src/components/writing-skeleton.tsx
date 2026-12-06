import { Feather } from 'lucide-react';
import { Skeleton } from './ui/skeleton';
import { panelSizes } from '../modules/documents/panel-width';

function SkeletonLine({ width = '100%' }: { width?: string }) {
  return <Skeleton className="skeleton-line" style={{ width }} />;
}

function SkeletonIcon() {
  return <Skeleton className="skeleton-icon" />;
}

export function DocumentListSkeleton() {
  return (
    <div
      className="document-list-skeleton"
      role="status"
      aria-label="Loading documents"
    >
      <div aria-hidden="true">
        <div className="project-heading">
          <div className="project-name">
            <SkeletonLine width="85px" />
          </div>
          <SkeletonIcon />
        </div>
        {[80, 65, 92, 75, 58].map((width, index) => (
          <div className="document-item" key={index}>
            <SkeletonLine width={`${width}%`} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ContextSkeleton() {
  return (
    <div
      className="context-skeleton chat-pane"
      role="status"
      aria-label="Loading document context"
    >
      <div className="chat-top" aria-hidden="true">
        <SkeletonLine width="55%" />
        <SkeletonIcon />
      </div>
      <div className="skeleton-chat-body" aria-hidden="true" />
      <div className="chat-composer-wrap" aria-hidden="true">
        <div className="chat-composer skeleton-chat-composer">
          <Skeleton className="skeleton-composer-input" />
          <div className="composer-actions">
            <SkeletonIcon />
            <SkeletonIcon />
          </div>
        </div>
      </div>
    </div>
  );
}

export function EditorSkeleton({ title = false }: { title?: boolean }) {
  return (
    <div
      className="editor-skeleton"
      role="status"
      aria-label="Loading document"
      aria-busy="true"
    >
      {title && (
        <div className="document-title" aria-hidden="true">
          <div className="title-heading-row">
            <Skeleton className="skeleton-title" />
            <SkeletonIcon />
          </div>
          <div className="skeleton-title-tags">
            <SkeletonIcon />
          </div>
        </div>
      )}
      <div className="editor-area" aria-hidden="true">
        <div className="editor-toolbar skeleton-toolbar">
          <div className="editor-toolbar-items">
            {Array.from({ length: 18 }, (_, index) => (
              <SkeletonIcon key={index} />
            ))}
          </div>
        </div>
        <div className="document-content skeleton-paragraphs">
          {[
            [100, 94, 98, 68],
            [96, 100, 83],
          ].map((lines, index) => (
            <p key={index}>
              {lines.map((width, line) => (
                <span className="skeleton-text-row" key={line}>
                  <SkeletonLine width={`${width}%`} />
                </span>
              ))}
            </p>
          ))}
        </div>
      </div>
      <div
        className="document-statistics skeleton-statistics"
        aria-hidden="true"
      >
        <span className="document-wpm">
          <SkeletonLine width="50px" />
        </span>
        {[64, 80, 84, 48].map((width, index) => (
          <SkeletonLine key={index} width={`${width}px`} />
        ))}
      </div>
    </div>
  );
}

export function WritingSkeleton() {
  return (
    <main className="writing-app writing-loading" aria-busy="true">
      <aside
        className="document-sidebar"
        style={{ width: panelSizes.left.initial }}
        aria-hidden="true"
      >
        <div className="brand">
          <Feather size={19} />
          <span>Schreibtisch</span>
          <SkeletonIcon />
        </div>
        <div className="search-button">
          <SkeletonLine width="75%" />
        </div>
        <div className="sidebar-label">
          <span>Projects</span>
          <SkeletonIcon />
        </div>
        <div className="document-list">
          <DocumentListSkeleton />
        </div>
        <div className="document-sidebar-footer">
          <SkeletonLine width="85px" />
          <SkeletonIcon />
        </div>
      </aside>
      <section className="writing-area">
        <header className="topbar" aria-hidden="true">
          <div className="topbar-left">
            <SkeletonLine width="140px" />
          </div>
          <div className="topbar-actions">
            {[0, 1, 2].map((item) => (
              <SkeletonIcon key={item} />
            ))}
          </div>
        </header>
        <EditorSkeleton title />
      </section>
      <aside
        className="context-sidebar"
        style={{ width: panelSizes.right.initial }}
        aria-hidden="true"
      >
        <div className="context-tabs compact-context-tabs skeleton-context-tabs">
          {['Chat', 'Notes', 'References'].map((tab) => (
            <span key={tab}>{tab}</span>
          ))}
          <SkeletonIcon />
          <SkeletonIcon />
        </div>
        <ContextSkeleton />
      </aside>
    </main>
  );
}
