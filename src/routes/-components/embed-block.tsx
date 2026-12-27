import { Trash2 } from 'lucide-react';
import { PlateElement, type PlateElementProps } from 'platejs/react';
import { DocumentEmbed } from '../../components/document-embed';
import { IconButton } from '../../components/icon-button';

export function EmbedBlock(props: PlateElementProps) {
  return (
    <PlateElement {...props}>
      <div contentEditable={false}>
        <DocumentEmbed
          url={String(props.element.url ?? '')}
          actions={
            <IconButton
              aria-label="Remove embed"
              description="Remove this embed from the document, not from YouTube or GitHub."
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                const path = props.editor.api.findPath(props.element);
                if (path)
                  props.editor.tf.withNewBatch(() =>
                    props.editor.tf.removeNodes({ at: path }),
                  );
                props.editor.tf.focus();
              }}
            >
              <Trash2 />
            </IconButton>
          }
        />
      </div>
      {props.children}
    </PlateElement>
  );
}
