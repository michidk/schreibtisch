import { NodeApi, type Descendant } from 'platejs';
import { z } from 'zod';

export const chatResourcesSchema = z.object({
  items: z
    .array(
      z.object({
        kind: z.enum(['link', 'embed']),
        label: z.string().max(500),
        url: z.string().min(1).max(4096),
      }),
    )
    .max(50),
  truncated: z.boolean(),
});

export function captureChatResources(nodes: Descendant[]) {
  const items: z.infer<typeof chatResourcesSchema>['items'] = [];
  let truncated = false;
  const visit = (node: Descendant) => {
    if ('text' in node) return;
    if (
      (node.type === 'a' || node.type === 'media_embed') &&
      typeof node.url === 'string' &&
      node.url
    ) {
      if (items.length >= 50 || node.url.length > 4096) {
        truncated = true;
      } else {
        items.push({
          kind: node.type === 'a' ? 'link' : 'embed',
          label: NodeApi.string(node).slice(0, 500),
          url: node.url,
        });
      }
    }
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return { items, truncated };
}
