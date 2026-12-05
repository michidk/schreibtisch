import { useEffect, useMemo } from 'react';
import { useEditorSelector } from 'platejs/react';
import {
  documentResources,
  type DocumentResourceIndex,
} from '../../modules/documents/resources';

export function ResourceObserver({
  documentId,
  generation,
  onChange,
}: {
  documentId: string;
  generation: number;
  onChange: (value: DocumentResourceIndex) => void;
}) {
  const resources = useEditorSelector(
    (editor) => documentResources(editor.children),
    [],
    {
      equalityFn: (previous, next) =>
        JSON.stringify(previous) === JSON.stringify(next),
    },
  );
  const value = useMemo(
    () => ({ ...resources, documentId, generation }),
    [resources, documentId, generation],
  );
  useEffect(() => onChange(value), [onChange, value]);
  return null;
}
